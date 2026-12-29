import os
from types import SimpleNamespace

import pytest

from app.services import upload_quota
from app.services.firestore import get_db
from tests.conftest import FAKE_TOKENS
from tests.pipeline_env import ADMIN, MANAGER, STAFF

MINE = "/me/deletion-request"
QUEUE = "/platform/deletion-requests"
BODY = {"scope": "account_and_uploads", "confirmation": "DELETE"}


def test_access(client):
    assert client.get(MINE).status_code == 401
    assert client.post(MINE, headers=STAFF, json={**BODY, "uid": "other"}).status_code == 422
    assert client.post(MINE, headers=STAFF, json={"scope": "account"}).status_code == 422
    for h in (MANAGER, ADMIN, STAFF):
        assert client.get(QUEUE, headers=h).status_code == 403
        assert (
            client.put(
                QUEUE + "/u-staff", headers=h, json={"status": "reviewing", "request_id": "a" * 32}
            ).status_code
            == 403
        )


@pytest.mark.emulator
@pytest.mark.skipif(not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="requires emulator")
def test_private_lifecycle(api, monkeypatch):
    monkeypatch.setattr(
        upload_quota,
        "get_settings",
        lambda: SimpleNamespace(
            upload_admin_uid="u-manager", upload_admin_email="manager@example.com"
        ),
    )
    monkeypatch.setitem(FAKE_TOKENS["manager-token"], "email_verified", True)
    doc = get_db().document("companies/u-staff/invoices/keep")
    doc.set({"unchanged": True})
    assert api.post(MINE, headers=STAFF, json=BODY).status_code == 201
    assert api.post(MINE, headers=STAFF, json=BODY).status_code == 409
    assert api.get(MINE, headers=ADMIN).json()["request"] is None
    first = api.get(MINE, headers=STAFF).json()["request"]["request_id"]
    assert api.delete(MINE + "/" + first, headers=ADMIN).status_code == 409
    assert api.delete(MINE + "/" + first, headers=STAFF).status_code == 204
    assert api.get(QUEUE, headers=MANAGER).json() == []
    assert api.post(MINE, headers=STAFF, json=BODY).status_code == 201
    (row,) = api.get(QUEUE, headers=MANAGER).json()
    assert row["uid"] == "u-staff"
    path = QUEUE + "/u-staff"
    assert (
        api.put(
            path, headers=MANAGER, json={"request_id": first, "status": "reviewing"}
        ).status_code
        == 409
    )
    body = {"request_id": row["request_id"], "status": "reviewing"}
    assert api.put(path, headers=MANAGER, json=body).is_success
    assert api.delete(MINE + "/" + row["request_id"], headers=STAFF).status_code == 409
    body["status"] = "closed"
    assert api.put(path, headers=MANAGER, json=body).status_code == 422
    body["note"] = "Shared records retained"
    assert api.put(path, headers=MANAGER, json=body).is_success
    assert api.get(MINE, headers=STAFF).json()["request"]["note"] == body["note"]
    assert api.get(QUEUE, headers=MANAGER).json() == []
    assert doc.get().to_dict() == {"unchanged": True}
