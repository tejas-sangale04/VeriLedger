import os
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException
from firebase_admin import auth

from app.services import upload_quota
from app.services.firestore import get_db
from app.services.storage import LocalStorage
from tests.conftest import FAKE_TOKENS
from tests.pipeline_env import ADMIN, MANAGER, STAFF

pytestmark = [
    pytest.mark.emulator,
    pytest.mark.skipif(not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="requires emulator"),
]


def test_limits(api, monkeypatch):
    monkeypatch.setattr("app.api.invoices.enqueue_processing", Mock())
    monkeypatch.setattr(
        upload_quota,
        "get_settings",
        lambda: SimpleNamespace(
            upload_admin_uid="u-manager", upload_admin_email="manager@example.com"
        ),
    )
    lookup = Mock(return_value=SimpleNamespace(uid="u-staff"))
    monkeypatch.setattr(auth, "get_user_by_email", lookup)
    body = {"email": "staff@example.com", "limit": 4}
    for headers in (ADMIN, MANAGER, STAFF):
        assert api.put("/upload-limits", headers=headers, json=body).status_code == 403
    lookup.assert_not_called()
    monkeypatch.setitem(FAKE_TOKENS["manager-token"], "email_verified", True)
    assert api.get("/me/upload-quota", headers=MANAGER).json()["can_manage"]

    def upload(headers=STAFF, data=b"%PDF-1.7 test"):
        return api.post(
            "/invoices", headers=headers, files={"file": ("test.pdf", data, "application/pdf")}
        ).status_code

    assert upload(data=b"invalid") in (400, 415, 422)
    assert [upload(), upload(), upload()] == [201, 201, 429]
    assert upload(ADMIN) == 201
    assert api.post(
        "/upload-limits/lookup", headers=MANAGER, json={"email": body["email"]}
    ).json() == {"used": 2, "limit": 2}
    assert api.put("/upload-limits", headers=MANAGER, json=body).json() == {"used": 2, "limit": 4}
    assert api.put("/upload-limits", headers=MANAGER, json={**body, "limit": 3}).status_code == 409
    assert upload() == 201
    assert api.get("/me/upload-quota", headers=STAFF).json() == {
        "used": 3,
        "limit": 4,
        "can_manage": False,
    }


def test_storage_failure(api, monkeypatch):
    monkeypatch.setattr(LocalStorage, "save", Mock(side_effect=OSError("failed")))
    with pytest.raises(OSError):
        api.post(
            "/invoices",
            headers=STAFF,
            files={"file": ("test.pdf", b"%PDF-1.7 test", "application/pdf")},
        )
    doc = get_db().collection("upload_quotas").document("u-staff").get().to_dict()
    assert not doc.get("used") and not doc.get("pending")


def test_concurrent_last_slot(api):
    db = get_db()
    db.collection("upload_quotas").document("u-staff").set({"used": 1})

    def claim(_):
        try:
            upload_quota.reserve(db, "u-staff")
            return 200
        except HTTPException as exc:
            return exc.status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(claim, range(2))) == [200, 429]
