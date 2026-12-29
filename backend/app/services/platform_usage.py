"""Global beta controls. Only the server can read or change these Firestore documents."""

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from google.cloud import firestore
from pydantic import BaseModel, ConfigDict, Field

from app.core.config import get_settings
from app.services.firestore import run_transaction

IST = timezone(timedelta(hours=5, minutes=30))


class Rule(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    enabled: bool
    limit: int = Field(ge=1, le=1000000)


class Controls(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    uploads: Rule
    registrations: Rule
    emails: Rule
    reprocessing: Rule
    ai: Rule
    budget_inr: int = Field(ge=1, le=1000000)
    revision: int = Field(ge=0)


DEFAULTS = Controls(
    uploads=Rule(enabled=True, limit=100),
    registrations=Rule(enabled=True, limit=50),
    emails=Rule(enabled=True, limit=50),
    reprocessing=Rule(enabled=True, limit=50),
    ai=Rule(enabled=True, limit=100),
    budget_inr=20,
    revision=0,
)
LABELS = {
    "uploads": "Invoice uploads",
    "registrations": "New registrations",
    "emails": "Supplier emails",
    "reprocessing": "Manual retries",
    "ai": "AI requests",
}


def today():
    return datetime.now(IST).date().isoformat()


def settings_ref(db):
    return db.collection("platform").document("controls")


def day_ref(db, day):
    return db.collection("platform_days").document(day)


def read_controls(db, tx=None):
    data = settings_ref(db).get(transaction=tx).to_dict()
    return Controls.model_validate(data) if data else DEFAULTS


def save(db, controls, actor):
    ref = settings_ref(db)

    @firestore.transactional
    def change(tx):
        current = read_controls(db, tx)
        if controls.revision != current.revision:
            raise HTTPException(409, "Controls changed in another session. Refresh and try again.")
        updated = controls.model_copy(update={"revision": current.revision + 1}).model_dump()
        tx.set(ref, updated)
        tx.create(
            ref.collection("changes").document(),
            {
                "actor": actor,
                "at": firestore.SERVER_TIMESTAMP,
                "before": current.model_dump(),
                "after": updated,
            },
        )

    change(db.transaction())


def snapshot(db):
    day = today()
    usage = day_ref(db, day).get().to_dict() or {}
    return {"date": day, "controls": read_controls(db), "usage": usage}


def check(controls, usage, name):
    rule = getattr(controls, name)
    if not rule.enabled:
        raise HTTPException(503, f"{LABELS[name]} are temporarily paused.")
    if usage.get(name, 0) >= rule.limit:
        raise HTTPException(
            429, f"{LABELS[name]} reached the daily platform limit. Try again after midnight IST."
        )
    if name == "ai" and usage.get("cost_inr", 0) >= controls.budget_inr:
        raise HTTPException(429, "Daily estimated AI budget reached.")


def preflight(db, name):
    check(read_controls(db), day_ref(db, today()).get().to_dict() or {}, name)


def checked_ref(tx, db, name):
    """Read before the caller stages writes. Commit usage together with the business action."""
    ref = day_ref(db, today())
    controls = read_controls(db, tx)
    check(controls, ref.get(transaction=tx).to_dict() or {}, name)
    return ref


def charge(tx, db, name):
    ref = checked_ref(tx, db, name)
    tx.set(ref, {name: firestore.Increment(1)}, merge=True)
    return ref


def reserve(db, name):
    @firestore.transactional
    def take(tx):
        return charge(tx, db, name)

    return run_transaction(db, take)


def release(ref, name):
    ref.update({name: firestore.Increment(-1)})


def record_tokens(ref, incoming, outgoing):
    cfg = get_settings()
    cost = (
        (incoming * cfg.gemini_input_usd_per_mtok + outgoing * cfg.gemini_output_usd_per_mtok)
        * cfg.usd_to_inr
        / 1000000
    )
    ref.set(
        {
            "input_tokens": firestore.Increment(incoming),
            "output_tokens": firestore.Increment(outgoing),
            "cost_inr": firestore.Increment(cost),
            "metered": firestore.Increment(1),
        },
        merge=True,
    )


def pipeline_metrics(tx, db, action, updates):
    counts = {}
    if action == "processing_failed":
        counts["failed"] = 1
    if action in {"extracted", "extraction_failed", "processing_failed"}:
        report = (updates or {}).get("extraction_report") or []
        if report and report[0]["provider"] != "Gemini":
            counts["local"] = 1
            if report[0]["provider"] == "Docling":
                counts["docling"] = 1
                if report[0]["outcome"] == "passed":
                    counts["docling_passed"] = 1
            if any(a["provider"] == "Gemini" for a in report):
                counts["fallback"] = 1
    if counts:
        tx.set(
            day_ref(db.client, today()),
            {k: firestore.Increment(v) for k, v in counts.items()},
            merge=True,
        )
