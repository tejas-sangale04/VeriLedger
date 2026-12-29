import os
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import otp
from app.services import captcha, limits


def test_burst():
    app = FastAPI()
    app.add_middleware(limits.BurstLimit)
    client = TestClient(app)
    for _ in range(180):
        assert client.get("/unknown").status_code == 404
    assert client.get("/unknown", headers={"X-Forwarded-For": "192.0.2.2"}).status_code == 429


@pytest.mark.parametrize("purpose", ["signup", "forgot-password"])
def test_captcha_before_lookup(client, monkeypatch, purpose):
    cfg = SimpleNamespace(
        turnstile_site_key="public",
        turnstile_secret_key="private",
        turnstile_hostname="app.example.com",
    )
    monkeypatch.setattr(captcha, "get_settings", lambda: cfg)
    monkeypatch.setattr(otp.platform_usage, "preflight", Mock())
    monkeypatch.setattr(limits, "consume", Mock())
    lookup = Mock(side_effect=otp.auth.UserNotFoundError("unknown"))
    monkeypatch.setattr(otp.auth, "get_user_by_email", lookup)
    verify = Mock()
    monkeypatch.setattr(captcha.httpx, "post", verify)
    assert client.get("/otp/captcha").json() == {"site_key": "public"}
    body = {"email": "user@example.com", "purpose": purpose}
    assert client.post("/otp/send", json=body).status_code == 400
    verify.assert_not_called()
    body["captcha_token"] = "token"
    valid = {"success": True, "action": purpose, "hostname": "app.example.com"}
    for invalid in ({"success": False}, {"action": "other"}, {"hostname": "other"}):
        verify.return_value.json.return_value = {**valid, **invalid}
        assert client.post("/otp/send", json=body).status_code == 403
    lookup.assert_not_called()
    verify.return_value.json.return_value = valid
    assert client.post("/otp/send", json=body).status_code == (401 if purpose == "signup" else 400)


def test_cloud_requires_config(client, monkeypatch):
    monkeypatch.setenv("K_SERVICE", "api")
    monkeypatch.setattr(
        captcha,
        "get_settings",
        lambda: SimpleNamespace(turnstile_site_key="", turnstile_local_test=True),
    )
    assert client.get("/otp/captcha").status_code == 503


@pytest.mark.emulator
@pytest.mark.skipif(not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="requires emulator")
def test_otp_network_limit_across_emails(api, monkeypatch):
    verify = Mock()
    monkeypatch.setattr(captcha, "verify", verify)
    lookup = Mock(side_effect=otp.auth.UserNotFoundError("unknown"))
    monkeypatch.setattr(otp.auth, "get_user_by_email", lookup)
    for i in range(11):
        body = {
            "email": f"account{i}@example.com",
            "purpose": "forgot-password",
            "captcha_token": "test",
        }
        result = api.post("/otp/send", json=body)
        assert result.status_code == (400 if i < 10 else 429)
    assert verify.call_count == lookup.call_count == 10
