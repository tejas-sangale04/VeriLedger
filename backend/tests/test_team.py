import os
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from firebase_admin import auth

from app.api import admin, otp
from app.services import invitations, otp_email
from app.services.firestore import get_db
from tests.conftest import FAKE_TOKENS, bearer
from tests.pipeline_env import ADMIN, supplier

PATH = "/admin/invitations"
ADDRESS = "member@example.com"
SIGNUP = "/otp/verify-signup"


def test_invitation_email(monkeypatch):
    monkeypatch.setenv("SMTP_FROM_EMAIL", "no-reply@example.org")
    send = Mock()
    monkeypatch.setattr(otp_email, "deliver_message", send)
    otp_email.send_team_invite(ADDRESS, "Test Company", "manager", "a" * 32)
    message = send.call_args.args[0]
    assert message["To"] == ADDRESS
    assert "Test Company" in message["Subject"]
    assert "manager" in message.get_content()
    assert "a" * 32 in message.get_content()


def test_only_admin_can_invite(client, monkeypatch):
    assert client.post(PATH, json={"email": ADDRESS, "role": "staff"}).status_code == 401
    monkeypatch.setattr(auth, "verify_id_token", lambda *a, **kw: {"uid": "u", "role": "manager"})
    monkeypatch.setattr(
        auth,
        "get_user",
        lambda uid: SimpleNamespace(
            uid=uid, custom_claims={"role": "manager"}, disabled=False, email_verified=True
        ),
    )
    assert client.get(PATH, headers=bearer("manager-token")).status_code == 403
    client.app.dependency_overrides[admin.require_admin] = lambda: {"uid": "u", "company_id": "u"}
    assert client.post(PATH, json={"email": ADDRESS, "role": "admin"}).status_code == 422


@pytest.mark.emulator
@pytest.mark.skipif(not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="requires emulator")
@pytest.mark.parametrize("role", ["staff", "manager"])
def test_invitation_lifecycle(api, monkeypatch, role):
    owner = {"uid": "u-admin", "company_id": "u-staff"}
    api.app.dependency_overrides[admin.require_admin] = lambda: owner
    monkeypatch.setattr(auth, "get_user_by_email", Mock(side_effect=auth.UserNotFoundError("new")))
    send = Mock()
    monkeypatch.setattr(invitations, "send_team_invite", send)
    profile = {"name": "Gear Works", "address": "Pune", "gstin": None}
    industry = {"industry": "manufacturing"}
    assert api.put("/me/company", headers=ADMIN, json=profile).is_success
    assert api.put("/me/industry", headers=ADMIN, json=industry).is_success
    supplier(api)
    data = {"email": ADDRESS, "role": role}

    def issue():
        assert api.post(PATH, json=data).status_code == 204
        (entry,) = api.get(PATH).json()
        assert send.call_args.args[:3] == (ADDRESS, "Gear Works", role)
        return entry["id"], send.call_args.args[3]

    key, code = issue()
    assert api.post(PATH, json=data).status_code == 409
    owner["company_id"] = "other"
    assert api.get(PATH).json() == []
    assert api.delete(f"{PATH}/{key}").status_code == 404
    owner["company_id"] = "u-staff"
    assert api.delete(f"{PATH}/{key}").status_code == 204
    member = SimpleNamespace(
        email=ADDRESS, uid="employee", disabled=False, email_verified=False, custom_claims={}
    )
    monkeypatch.setattr(otp, "get_firebase_user", lambda _: member)
    monkeypatch.setattr(otp, "verify_otp", lambda *a: a[2] == "123456")
    claims = Mock()
    monkeypatch.setattr(auth, "set_custom_user_claims", claims)
    monkeypatch.setattr(auth, "update_user", Mock())

    def join(code, otp_value="123456"):
        return api.post(
            SIGNUP,
            json={
                "accepted_policy": "beta-v1",
                "invitation_code": code,
                "challenge_id": "a" * 32,
                "otp": otp_value,
                "company_name": "Other",
                "industry": "groceries",
                "role": "admin",
                "company_id": "other",
            },
        )

    assert join(code).status_code == 400
    key, code = issue()
    get_db().collection("team_invitations").document(key).update(
        {"expires_at": datetime.now(UTC) - timedelta(hours=1)}
    )
    assert join(code).status_code == 400
    key, code = issue()
    member.email = "wrong@example.com"
    assert join(code).status_code == 400
    member.email = ADDRESS
    assert join(code, "999999").status_code == 400
    claims.assert_not_called()
    assert join(code).is_success
    claims.assert_called_once_with("employee", {"company_id": "u-staff", "role": role})
    assert api.get(PATH).json() == []
    member.uid = "different"
    assert join(code).status_code == 400
    monkeypatch.setitem(FAKE_TOKENS, "joined", {"uid": "employee", **claims.call_args.args[1]})
    headers = bearer("joined")
    assert api.get("/me/company", headers=headers).json() == profile
    assert api.get("/me/industry", headers=headers).json() == industry
    assert api.put("/me/company", headers=headers, json=profile).status_code == 403
    assert len(api.get("/suppliers", headers=headers).json()["items"]) == 1
    assert api.get("/ledger", headers=headers).status_code == (200 if role == "manager" else 403)
