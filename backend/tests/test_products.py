import os

import pytest

from app.models.master_data import ProductCreate
from tests.pipeline_env import ADMIN, MANAGER, STAFF, post, supplier

PRODUCT = dict(
    name="Bolt M10",
    industry="manufacturing",
    hsn="731815",
    unit="Nos",
    tax_rate="18",
    verified=True,
    source="Reviewed example",
)
CODE = "BOLT-10"
PATH = "/products/" + CODE


def test_auto_product_id():
    first = ProductCreate(**PRODUCT)
    assert first.code and first.code == first.code.upper()
    assert first.code != ProductCreate(**PRODUCT).code


def test_permissions_and_validation(client):
    body = dict(PRODUCT, code=CODE)
    assert client.get("/products").status_code == 401
    for role in [STAFF, MANAGER]:
        assert client.post("/products", json=body, headers=role).status_code == 403
        assert client.put(PATH, json=dict(PRODUCT, revision=1), headers=role).status_code == 403
        assert (
            client.patch(
                PATH + "/status", json=dict(active=False, revision=1), headers=role
            ).status_code
            == 403
        )
    for change in [
        dict(hsn="1"),
        dict(hsn="ABCDEF"),
        dict(code="../x"),
        dict(tax_rate=None),
        dict(tax_rate="-1"),
        dict(source=None),
    ]:
        assert client.post("/products", json=body | change, headers=ADMIN).status_code == 422


@pytest.mark.emulator
@pytest.mark.skipif(not os.environ.get("FIRESTORE_EMULATOR_HOST"), reason="requires emulator")
def test_product_lifecycle(api):
    response = api.put("/me/industry", json={"industry": "manufacturing"}, headers=ADMIN)
    assert response.status_code == 200
    for headers in (ADMIN, STAFF, MANAGER):
        assert api.get("/me/industry", headers=headers).json() == {"industry": "manufacturing"}
    assert (
        api.put("/me/industry", json={"industry": "electrical"}, headers=ADMIN).status_code == 409
    )
    draft = dict(PRODUCT, code=CODE.lower(), verified=False)
    saved = post(api, "/products", draft, ADMIN)
    assert saved["code"] == CODE and saved["verified_by"] is None
    assert api.post("/products", json=dict(draft, code=CODE), headers=ADMIN).status_code == 409
    line = dict(
        product_code=CODE,
        product_revision=1,
        name=PRODUCT["name"],
        unit="Nos",
        qty="500",
        unit_price_paise=1200,
        tax_rate="18",
    )
    order = dict(supplier_id=supplier(api), items=[line])
    assert api.post("/purchase-orders", json=order, headers=STAFF).status_code == 409
    edit = dict(PRODUCT, revision=1)
    assert api.put(PATH, json=edit, headers=ADMIN).json()["verified_by"] == "u-admin"
    assert api.put(PATH, json=edit, headers=ADMIN).status_code == 409
    assert api.post("/purchase-orders", json=order, headers=STAFF).status_code == 409
    line["product_revision"] = 2
    for patch in [dict(tax_rate="0"), dict(unit="kg"), dict(name="Other")]:
        tampered = dict(order, items=[line | patch])
        assert api.post("/purchase-orders", json=tampered, headers=STAFF).status_code == 409
    po = post(api, "/purchase-orders", order)
    assert po["total_paise"] == 708000
    assert po["items"][0]["hsn"] == "731815"
    assert po["items"][0]["tax_verified_by"] == "u-admin"
    assert (
        api.put(PATH, json=dict(PRODUCT, revision=2, tax_rate="5"), headers=ADMIN).status_code
        == 200
    )
    status = api.patch(PATH + "/status", json=dict(active=False, revision=3), headers=ADMIN)
    assert status.status_code == 200
    assert not api.get("/products", headers=STAFF).json()[0]["active"]
    assert api.post("/purchase-orders", json=order, headers=STAFF).status_code == 409
    updated = api.put(
        "/purchase-orders/" + po["po_number"], json={"items": [line]}, headers=MANAGER
    )
    assert updated.json()["items"][0]["tax_rate"] == "18"
    assert api.patch(PATH + "/status", json=dict(active=True, revision=4), headers=ADMIN).json()[
        "active"
    ]
    zero = dict(PRODUCT, hsn="0701", tax_rate="0", revision=5)
    assert api.put(PATH, json=zero, headers=ADMIN).json()["hsn"] == "0701"


@pytest.mark.emulator
@pytest.mark.skipif(not os.environ.get("FIRESTORE_EMULATOR_HOST"), reason="requires emulator")
def test_catalogue_scoped_to_signup_industry(api):
    assert api.get("/products", headers=STAFF).json() == []
    assert (
        api.put("/me/industry", headers=ADMIN, json={"industry": "manufacturing"}).status_code
        == 200
    )
    assert (
        api.put("/me/industry", headers=MANAGER, json={"industry": "groceries"}).status_code == 403
    )
    post(api, "/products", dict(PRODUCT, code=CODE), ADMIN)
    assert api.get("/products", headers=STAFF).json()[0]["code"] == CODE
    assert api.get("/products", headers=MANAGER).json()[0]["code"] == CODE
    assert (
        api.post(
            "/products", headers=ADMIN, json=dict(PRODUCT, industry="groceries", code="TEA")
        ).status_code
        == 403
    )
    line = dict(
        product_code=CODE,
        product_revision=1,
        name=PRODUCT["name"],
        unit="Nos",
        qty="500",
        unit_price_paise=1200,
        tax_rate="18",
    )
    order = dict(supplier_id=supplier(api), items=[line])
    assert api.post("/purchase-orders", json=order, headers=STAFF).status_code == 201
