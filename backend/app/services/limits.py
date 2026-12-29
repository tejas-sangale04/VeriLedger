"""Request bursts stay in memory. Cost-sensitive limits are shared across instances."""

import logging
from collections import OrderedDict
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from time import monotonic

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from google.api_core.exceptions import Conflict, FailedPrecondition
from google.cloud import firestore

from app.services import platform_usage
from app.services.platform_usage import IST


def client_ip(request: Request) -> str:
    # Use the ASGI client resolved by the trusted proxy configuration only.
    return request.client.host if request.client else "unknown"


class BurstLimit:
    def __init__(self, app):
        self.app = app
        self.buckets = OrderedDict()

    async def __call__(self, scope, receive, send):
        if (
            scope["type"] == "http"
            and scope["method"] != "OPTIONS"
            and scope["path"] not in ("/tasks/process-invoice", "/health")
        ):
            ip = client_ip(Request(scope))
            now = monotonic()
            start, count = self.buckets.pop(ip, (now, 0))
            if now - start >= 60:
                start, count = now, 0
            self.buckets[ip] = start, count + 1
            if len(self.buckets) > 10000:
                self.buckets.popitem(last=False)
            if count >= 180:
                response = JSONResponse(
                    {
                        "error": {
                            "code": "too_many_requests",
                            "message": "Too many requests. Try again in a minute.",
                        }
                    },
                    status_code=429,
                    headers={"Retry-After": str(max(1, int(61 - (now - start))))},
                )
                return await response(scope, receive, send)
        return await self.app(scope, receive, send)


def consume(db, category, identity, limit, message, *, daily=False):
    """Conditional writes ensure parallel requests cannot take the same slot."""
    key = sha256(identity.encode()).hexdigest()
    ref = db.collection("usage_limits").document(f"{category}_{key}")
    for _ in range(8):
        snap = ref.get()
        data = snap.to_dict() or {}
        now = datetime.now(UTC)
        end = data.get("expires_at")
        if not end or end <= now:
            end = (
                now.astimezone(IST).replace(hour=0, minute=0, second=0, microsecond=0)
                + timedelta(days=1)
                if daily
                else now + timedelta(hours=1)
            )
            data = {"used": 0, "expires_at": end}
        if data["used"] >= limit:
            raise HTTPException(429, message)
        data["used"] += 1
        try:
            if snap.exists:
                ref.update(data, option=db.write_option(last_update_time=snap.update_time))
            else:
                ref.create(data)
            return ref, end
        except (Conflict, FailedPrecondition):
            continue
    raise HTTPException(429, "Too many simultaneous requests. Please try again.")


def supplier_send(db, uid):
    personal = consume(
        db,
        "supplier_mail",
        uid,
        5,
        "Daily limit of 5 supplier email attempts reached. Try again after midnight IST.",
        daily=True,
    )

    try:
        daily = platform_usage.reserve(db, "emails")
    except Exception:
        _refund(db, personal)
        raise
    return personal, daily


def mark_sent(reservation):
    # SMTP already accepted the mail. A metrics failure must never trigger a resend.
    try:
        reservation[1].update({"sent": firestore.Increment(1)})
    except Exception:
        logging.getLogger(__name__).exception("Could not record supplier email metric")


def cancel_unused_send(db, reservation):
    personal, daily = reservation
    platform_usage.release(daily, "emails")
    _refund(db, personal)


def _refund(db, reservation):
    """Only return a slot when rejection failed before any SMTP attempt."""
    ref, end = reservation
    for _ in range(8):
        snap = ref.get()
        data = snap.to_dict() or {}
        if data.get("expires_at") != end or not data.get("used"):
            return
        try:
            ref.update(
                {"used": data["used"] - 1},
                option=db.write_option(last_update_time=snap.update_time),
            )
            return
        except FailedPrecondition:
            continue
