import os
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import HTTPException

from app.api import admin, tasks
from app.services import firebase
from app.services.firestore import get_db
from app.services.tenancy import CompanyDB, company_id
from tests.conftest import FAKE_TOKENS, bearer
from tests.pipeline_env import ADMIN, STAFF, deliver, post, upload
from tests.test_products import PRODUCT


def test_independent_accounts_and_storage():
    assert company_id("first", {}) != company_id("second", {})
    assert company_id("staff", {"company_id": "owner"}) == "owner"
    a, b = CompanyDB(Mock(), "A"), CompanyDB(Mock(), "a")
    with pytest.raises(HTTPException):
        b.invoice_path({"file_path": a.file_prefix + "test.pdf"})
    with pytest.raises(HTTPException):
        a.invoice_path({"file_path": a.file_prefix + "../other.pdf"})
    with pytest.raises(HTTPException):
        company_id("staff", {"company_id": "invalid/path"})


def test_task_requires_workspace_and_scopes_worker(client, monkeypatch):
    worker = Mock()
    monkeypatch.setattr(tasks, "process_invoice", worker)
    client.app.dependency_overrides[tasks.verify_cloud_tasks_caller] = lambda: None
    path = "/tasks/process-invoice"
    payload = {"invoice_id": "INV-1"}
    assert client.post(path, json=payload).status_code == 422
    worker.assert_not_called()
    assert client.post(path, json=payload | {"company_id": "factory"}).status_code == 204
    assert worker.call_args.args[0].company_id == "factory"


def test_admin_cannot_manage_foreign_user(client, monkeypatch):
    foreign = SimpleNamespace(uid="outside", custom_claims={"role": "staff"})
    monkeypatch.setattr(firebase, "get_user", lambda _: foreign)
    monkeypatch.setattr(admin.auth, "get_user", lambda _: foreign)
    users = Mock()
    users.iterate_all.return_value = [foreign]
    monkeypatch.setattr(admin.auth, "list_users", lambda: users)
    client.app.dependency_overrides[admin.require_admin] = lambda: {
        "uid": "u-admin",
        "company_id": "u-staff",
    }
    assert client.get("/admin/users").json() == {"users": []}
    for action, body in (("role", {"role": "manager"}), ("status", {"disabled": True})):
        assert client.patch(f"/admin/users/outside/{action}", json=body).status_code == 404
    assert (
        client.put("/users/outside/role", headers=ADMIN, json={"role": "admin"}).status_code == 404
    )


@pytest.mark.emulator
@pytest.mark.skipif(not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="requires emulator")
def test_two_manufacturers(api, monkeypatch, po1):
    monkeypatch.setitem(
        FAKE_TOKENS,
        "outside",
        {
            "uid": "outside",
            "role": "admin",
            "company_id": "outside",
        },
    )
    other = bearer("outside") | {"X-Company-ID": "u-staff"}
    for headers in (ADMIN, other):
        assert api.put(
            "/me/industry", headers=headers, json={"industry": "manufacturing"}
        ).is_success
    post(api, "/products", PRODUCT, ADMIN)
    deliver(api, po1)
    pdf = b"%PDF-1.7 sample"
    inv = upload(api, pdf)
    assert inv["invoice_id"] == "INV-1"
    assert api.get("/products", headers=other).json() == []
    for path in (
        "suppliers",
        "invoices",
        "purchase-orders",
        "goods-receipts",
        "ledger",
        "audit-log?invoice_id=INV-1",
    ):
        assert api.get("/" + path, headers=other).json()["items"] == []
    assert api.get("/dashboard/metrics", headers=other).json()["invoices_uploaded"] == 0
    for path in (
        "invoices/INV-1",
        "invoices/INV-1/file",
        "purchase-orders/PO-1",
        "purchase-orders/PO-1/pdf",
        "purchase-orders/PO-1/email",
    ):
        assert api.get("/" + path, headers=other).status_code == 404
    assert api.delete("/invoices/INV-1", headers=other).status_code == 404
    assert api.get("/invoices/INV-1/file", headers=STAFF).content == pdf
    result = api.post("/invoices", files={"file": ("copy.pdf", pdf)}, headers=other)
    assert result.json()["invoice_id"] == "INV-1"
    paths = []
    for tenant in ["u-staff", "outside"]:
        db = CompanyDB(get_db(), tenant)
        record = db.collection("invoices").document("INV-1").get().to_dict()
        assert record["status"] not in ("received", "blocked_duplicate")
        paths.append(db.invoice_path(record))
    assert paths[0] != paths[1]


@pytest.mark.emulator
@pytest.mark.skipif(not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="requires emulator")
def test_empty_workspace_preserves_shared_records(api):
    """A fresh tenant cannot inherit or overwrite legacy shared documents."""
    root = get_db()
    shared = {
        "invoices": "INV-1",
        "suppliers": "SUP-1",
        "purchase_orders": "PO-1",
        "products": "OLD",
        "ledger": "LED-1",
        "counters": "invoices",
    }
    for name, key in shared.items():
        root.collection(name).document(key).set({"legacy": True, "value": 16})
    assert api.put("/me/industry", headers=ADMIN, json={"industry": "manufacturing"}).is_success
    assert api.get("/ledger", headers=STAFF).status_code == 403
    for path in ("invoices", "suppliers", "purchase-orders", "ledger"):
        result = api.get("/" + path, headers=ADMIN)
        assert result.status_code == 200, (path, result.text)
        assert result.json()["items"] == []
    assert api.get("/products", headers=STAFF).json() == []
    assert api.get("/invoices/INV-1/file", headers=STAFF).status_code == 404
    assert api.get("/purchase-orders/PO-1/pdf", headers=STAFF).status_code == 404
    created = upload(api, b"%PDF-1.7 new workspace")
    assert created["invoice_id"] == "INV-1"
    for name, key in shared.items():
        assert root.collection(name).document(key).get().to_dict() == {"legacy": True, "value": 16}
