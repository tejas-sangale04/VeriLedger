"""Account-wide invoice allowance. Deleting invoices never removes usage."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi import HTTPException
from google.api_core.exceptions import Conflict, FailedPrecondition
from google.cloud import firestore

from app.core.config import get_settings
from app.models.user import CurrentUser

DEFAULT_LIMIT = 2


def is_upload_admin(user: CurrentUser) -> bool:
    cfg = get_settings()
    return bool(
        cfg.upload_admin_uid
        and cfg.upload_admin_email
        and user.email_verified
        and user.uid == cfg.upload_admin_uid
        and (user.email or "").casefold() == cfg.upload_admin_email.casefold()
    )


def usage(doc):
    return {"used": doc.get("used", 0), "limit": doc.get("limit", DEFAULT_LIMIT)}


def read(db, uid):
    return usage(db.collection("upload_quotas").document(uid).get().to_dict() or {})


def increase(db, uid, limit, actor):
    ref = db.collection("upload_quotas").document(uid)

    @firestore.transactional
    def apply(tx):
        current = usage(ref.get(transaction=tx).to_dict() or {})
        if limit <= current["limit"]:
            raise HTTPException(409, "Enter a higher total upload limit.")
        tx.set(
            ref,
            {"limit": limit, "updated_by": actor, "updated_at": firestore.SERVER_TIMESTAMP},
            merge=True,
        )
        tx.create(
            ref.collection("changes").document(),
            {
                "previous": current["limit"],
                "limit": limit,
                "actor": actor,
                "at": firestore.SERVER_TIMESTAMP,
            },
        )
        return {**current, "limit": limit}

    return apply(db.transaction())


def reserve(db, uid):
    """Claim a slot before storing bytes. Abandoned reservations expire after ten minutes."""
    ref = db.collection("upload_quotas").document(uid)
    slot = "s" + uuid4().hex

    # Conditional writes avoid holding a read lock while competing for the final slot.
    for _ in range(5):
        snapshot = ref.get()
        doc = snapshot.to_dict() or {}
        now = datetime.now(UTC)
        pending = {k: end for k, end in doc.get("pending", {}).items() if end > now}
        quota = usage(doc)
        if quota["used"] + len(pending) >= quota["limit"]:
            raise HTTPException(
                429, "Invoice upload limit reached. Request a higher limit from VeriLedger."
            )
        pending[slot] = now + timedelta(minutes=10)
        try:
            if snapshot.exists:
                ref.update(
                    {"pending": pending},
                    option=db.write_option(last_update_time=snapshot.update_time),
                )
            else:
                ref.create({"pending": pending})
        except (Conflict, FailedPrecondition):
            continue  # Another request changed usage. Recheck the allowance.
        return ref, slot
    raise HTTPException(409, "Another upload is in progress. Please try again.")


def commit(tx, ref, slot):
    doc = ref.get(transaction=tx).to_dict() or {}
    if slot not in doc.get("pending", {}):
        raise HTTPException(409, "Upload expired. Please try again.")
    return {"used": firestore.Increment(1), f"pending.{slot}": firestore.DELETE_FIELD}
