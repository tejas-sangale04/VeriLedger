"""Email-bound invitations. Only a digest of the emailed code is stored."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from google.cloud import firestore

from app.services.company import get_company
from app.services.otp_email import send_team_invite


def pending(db, workspace):
    query = db.collection("team_invitations").where(
        filter=firestore.FieldFilter("company_id", "==", workspace)
    )
    now = datetime.now(UTC)
    return [
        {
            "id": doc.id,
            "email": data["email"],
            "role": data["role"],
            "expires_at": data["expires_at"],
        }
        for doc in query.stream()
        if (data := doc.to_dict())["expires_at"] > now and not data.get("claimed_by")
    ]


def _ref(db, code):
    return db.collection("team_invitations").document(hashlib.sha256(code.encode()).hexdigest())


def invite(db, admin, email, role):
    workspace = admin["company_id"]
    profile = get_company(db, workspace)
    if not profile or not db.collection("user_preferences").document(workspace).get().exists:
        raise HTTPException(
            409, "Save company details and select an industry before inviting staff."
        )
    code = secrets.token_urlsafe(24)
    ref = _ref(db, code)
    now = datetime.now(UTC)
    # A single daily counter also serializes invitations to the same email.
    quota = db.collection("companies", workspace, "invitation_limits").document(
        now.date().isoformat()
    )
    address = hashlib.sha256(email.encode()).hexdigest()
    lock = db.collection("companies", workspace, "pending_addresses").document(address)

    @firestore.transactional
    def create(tx):
        usage = quota.get(transaction=tx).to_dict() or {}
        prior = lock.get(transaction=tx).to_dict()
        if prior:
            old = ref.parent.document(prior["id"]).get(transaction=tx).to_dict()
            if old and old["expires_at"] > now and not old.get("claimed_by"):
                raise HTTPException(409, "An invitation is already pending for this email.")
        if usage.get("count", 0) >= 25:
            raise HTTPException(429, "Daily invitation limit reached.")
        tx.set(quota, {"count": usage.get("count", 0) + 1})
        tx.set(lock, {"id": ref.id})
        tx.create(
            ref,
            {
                "company_id": workspace,
                "invited_by": admin["uid"],
                "email": email,
                "role": role,
                "expires_at": now + timedelta(hours=48),
            },
        )

    create(db.transaction())
    try:
        send_team_invite(email, profile.name, role, code)
    except Exception as exc:
        ref.delete()
        raise HTTPException(
            502, "Invitation email could not be sent. Check mail settings."
        ) from exc


def revoke(db, workspace, invitation_id):
    ref = db.collection("team_invitations").document(invitation_id)

    @firestore.transactional
    def cancel(tx):
        data = ref.get(transaction=tx).to_dict()
        if not data or data["company_id"] != workspace or data.get("claimed_by"):
            raise HTTPException(404, "Pending invitation not found.")
        tx.delete(ref)

    cancel(db.transaction())


def check_invitation(data, user):
    if (
        not data
        or data["email"] != user.email.strip().lower()
        or data["expires_at"] <= datetime.now(UTC)
        or data.get("claimed_by") not in (None, user.uid)
        or data["role"] not in ("staff", "manager")
    ):
        raise HTTPException(400, "This invitation is invalid or expired for your email.")
    if (user.custom_claims or {}).get("company_id", data["company_id"]) != data["company_id"]:
        raise HTTPException(409, "Account already belongs to a company.")


def validate_code(db, user, code):
    # Reject typos before consuming a valid OTP. Recheck on the transactional claim.
    check_invitation(_ref(db, code).get().to_dict(), user)


def accept(db, user, code):
    ref = _ref(db, code)

    @firestore.transactional
    def claim(tx):
        data = ref.get(transaction=tx).to_dict()
        check_invitation(data, user)
        tx.update(ref, {"claimed_by": user.uid})
        return {"role": data["role"], "company_id": data["company_id"]}

    return claim(db.transaction())
