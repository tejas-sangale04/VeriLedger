from types import SimpleNamespace
from unittest.mock import Mock

from firebase_admin import auth

from app.services import upload_quota
from tests.conftest import FAKE_TOKENS, bearer


def test_private_registration_count(client, monkeypatch):
    path = "/analytics/registrations"
    config = SimpleNamespace(upload_admin_uid="u-manager", upload_admin_email="manager@example.com")
    monkeypatch.setattr(upload_quota, "get_settings", lambda: config)
    accounts = Mock()
    monkeypatch.setattr(auth, "list_users", accounts)
    for token in ("staff-token", "admin-token", "manager-token"):
        assert client.get(path, headers=bearer(token)).status_code == 403
    accounts.assert_not_called()
    monkeypatch.setitem(FAKE_TOKENS["manager-token"], "email_verified", True)
    accounts.return_value.iterate_all.return_value = iter(
        [
            SimpleNamespace(
                email="staff@example.com",
                email_verified=True,
                uid="test",
                custom_claims={"company_id": "one"},
            ),
            SimpleNamespace(
                email="STAFF@example.com",
                email_verified=True,
                uid="test",
                custom_claims={"company_id": "one"},
            ),
            SimpleNamespace(
                email="manager@example.com",
                email_verified=True,
                uid="test",
                custom_claims={"company_id": "one"},
            ),
            SimpleNamespace(email="pending@example.com", email_verified=False),
            SimpleNamespace(
                email=None, email_verified=True, uid="test", custom_claims={"company_id": "one"}
            ),
        ]
    )
    response = client.get(path, headers=bearer("manager-token"))
    assert "no-store" in response.headers["Cache-Control"]
    assert response.json() == {
        "registered_emails": 2,
        "companies": 1,
        "emails": ["manager@example.com", "staff@example.com"],
    }
