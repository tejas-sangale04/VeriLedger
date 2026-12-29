from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import otp
from app.core.errors import register_error_handlers


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(otp.limits, "consume", Mock())
    monkeypatch.setattr(otp.captcha, "verify", Mock())
    app = FastAPI()
    register_error_handlers(app)
    from app.services.firestore import get_db

    app.dependency_overrides[get_db] = lambda: Mock()
    app.include_router(otp.router)
    return TestClient(app)


@pytest.mark.parametrize(
    "state", ["missing", "disabled", "unverified", "active", "limited", "failed"]
)
def test_forgot_password(client, monkeypatch, state):
    lookup = Mock(
        return_value=SimpleNamespace(
            disabled=state == "disabled", email_verified=state != "unverified"
        )
    )
    if state == "missing":
        lookup.side_effect = otp.auth.UserNotFoundError("Unknown user")
    create = Mock(return_value="real-challenge")
    if state == "limited":
        create.side_effect = otp.OTPRateLimitError()
    if state == "failed":
        create.side_effect = otp.OTPError()
    monkeypatch.setattr(otp.auth, "get_user_by_email", lookup)
    monkeypatch.setattr(otp, "create_otp", create)
    response = client.post(
        "/otp/send", json={"email": "User@example.com", "purpose": "forgot-password"}
    )
    lookup.assert_called_once_with("user@example.com")
    if state in ("missing", "disabled", "unverified"):
        create.assert_not_called()
        assert response.status_code == 400
        assert "active, verified account" in response.json()["error"]["message"]
    else:
        create.assert_called_once_with("user@example.com", "forgot-password")
        assert response.status_code == {"active": 200, "limited": 429, "failed": 503}[state]
    if state == "active":
        assert response.json()["challenge_id"] == "real-challenge"
    else:
        assert "challenge_id" not in response.json()


def test_reset_verification_and_consumption(client, monkeypatch):
    from datetime import UTC, datetime, timedelta

    from app.services import otp_service as service

    monkeypatch.setenv("OTP_SECRET", "test-only")
    db = Mock()
    monkeypatch.setattr(service, "get_db", lambda: db)
    monkeypatch.setattr(service.firestore, "transactional", lambda fn: fn)
    doc = db.collection.return_value.document.return_value
    challenge = "a" * 32
    payload = {"email": "user@example.com", "challenge_id": challenge, "otp": "123456"}
    data = {
        "email": payload["email"],
        "challenge_id": challenge,
        "purpose": "forgot-password",
        "otp_hash": service.hash_otp(challenge, payload["otp"]),
        "delivery_status": "sent",
        "expires_at": datetime.now(UTC) - timedelta(minutes=1),
        "used": False,
    }
    doc.get.return_value.to_dict.return_value = data
    db.transaction.return_value.update.side_effect = lambda ref, changes: data.update(changes)
    path = "/otp/verify-reset"
    assert client.post(path, json=payload).status_code == 400
    data["expires_at"] = datetime.now(UTC) + timedelta(minutes=5)
    assert client.post(path, json={**payload, "otp": "654321"}).status_code == 400
    assert data["attempts"] == 1
    assert client.post(path, json=payload).json() == {"verified": True}
    assert not data["used"]

    user = SimpleNamespace(uid="test", disabled=False, email_verified=True)
    monkeypatch.setattr(otp.auth, "get_user_by_email", Mock(return_value=user))
    update = Mock()
    monkeypatch.setattr(otp.auth, "update_user", update)
    monkeypatch.setattr(otp.auth, "revoke_refresh_tokens", Mock())
    reset = {**payload, "new_password": "test-password"}
    assert client.post("/otp/reset-password", json=reset).status_code == 200
    assert data["used"]
    assert client.post(path, json=payload).status_code == 400
    assert client.post("/otp/reset-password", json=reset).status_code == 400
    update.assert_called_once_with("test", password="test-password")
