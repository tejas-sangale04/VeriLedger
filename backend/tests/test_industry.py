from types import SimpleNamespace
from unittest.mock import MagicMock

from google.api_core.exceptions import AlreadyExists

from app.api import otp
from app.services.firestore import get_db
from tests.conftest import bearer


def test_verified_industry_and_account_isolation(client, monkeypatch):
    monkeypatch.setattr(otp.platform_usage, "reserve", MagicMock())
    db = MagicMock()
    client.app.dependency_overrides[get_db] = lambda: db
    docs = {}

    def document(uid):
        doc = MagicMock()
        doc.set.side_effect = lambda data, merge: docs.update({uid: data})
        doc.get.return_value.to_dict.side_effect = lambda: docs.get(uid)
        doc.create.side_effect = AlreadyExists("Already configured")
        return doc

    def collection(name):
        ref = MagicMock()
        ref.document.side_effect = lambda uid: document((name, uid))
        return ref

    db.collection.side_effect = collection
    db.batch.return_value.set.side_effect = lambda ref, data, merge: ref.set(data, merge=merge)
    user = SimpleNamespace(
        uid="u-staff",
        email="staff@example.com",
        disabled=False,
        email_verified=False,
        custom_claims={},
    )
    monkeypatch.setattr(otp, "get_firebase_user", lambda _: user)
    monkeypatch.setattr(otp.auth, "update_user", MagicMock())
    monkeypatch.setattr(otp.auth, "set_custom_user_claims", MagicMock())
    monkeypatch.setattr(otp, "verify_otp", lambda *args: args[2] == "123456")
    body = {
        "company_name": "  Pioneer Tools  ",
        "challenge_id": "a" * 30,
        "otp": "111111",
        "industry": "manufacturing",
    }
    assert client.post("/otp/verify-signup", json=body).status_code == 422
    body["accepted_policy"] = "old"
    assert client.post("/otp/verify-signup", json=body).status_code == 422
    body["accepted_policy"] = "beta-v1"
    assert client.post("/otp/verify-signup", json=body).status_code == 400
    assert not docs
    body["otp"] = "123456"
    assert client.post("/otp/verify-signup", json=body).status_code == 200
    assert docs[("policy_acceptances", "u-staff")]["version"] == "beta-v1"
    staff = bearer("staff-token")
    assert client.get("/me/policy-acceptance", headers=staff).json() == {"version": "beta-v1"}
    other = bearer("manager-token")
    assert client.get("/me/policy-acceptance", headers=other).json() == {"version": None}
    assert client.get("/me/company", headers=staff).json()["name"] == "Pioneer Tools"
    db.batch.return_value.commit.assert_called_once()
    del docs[("company_profiles", "u-staff")]
    assert (
        client.get("/me/company", headers=bearer("manager-token")).json()["name"] == "Pioneer Tools"
    )
    profile = {"name": "Pioneer Tools Ltd", "gstin": "27ABCDE1234F1Z5", "address": "Pune"}
    assert client.put("/me/company", json=profile, headers=staff).json() == profile
    for invalid in [dict(name=" "), dict(name="X\nBcc: x"), dict(gstin="bad")]:
        assert client.put("/me/company", json=profile | invalid, headers=staff).status_code == 422
    assert client.get("/me/company", headers=staff).json() == profile
    assert client.get("/me/company", headers=bearer("manager-token")).json() == profile
    assert client.get("/me/industry", headers=staff).json() == {"industry": "manufacturing"}
    assert client.get("/me/industry", headers=bearer("manager-token")).json() == {
        "industry": "manufacturing"
    }
    assert client.put("/me/industry", headers=staff, json={"industry": "admin"}).status_code == 422
    assert (
        client.put("/me/industry", headers=staff, json={"industry": "groceries"}).status_code == 409
    )
    assert client.get("/me/industry", headers=staff).json() == {"industry": "manufacturing"}
    otp.auth.set_custom_user_claims.assert_called_once_with(
        "u-staff", {"role": "admin", "company_id": "u-staff"}
    )
