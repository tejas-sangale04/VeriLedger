from datetime import UTC, datetime
from unittest.mock import Mock

import pypdfium2 as pdfium
import pytest

from app.api import master_data as routes
from app.core.config import Settings
from app.models.master_data import CompanyProfile, Supplier
from app.services import mailer, master_data
from app.services.po_document import render_order
from tests.conftest import bearer

URL = "/purchase-orders/PO-14"
STAFF = bearer("staff-token")


def example(ref=None, count=1):
    created = datetime(2026, 12, 28, 8, 50, tzinfo=UTC)
    supplier = Supplier(
        supplier_id="SUP-1",
        name="Arcline Industrial Supply Pvt Ltd",
        normalized_name="arcline",
        created_at=created,
        email="orders@example.com",
        gstin="27ABCDE1234F1Z0",
    )
    po = master_data._po_from_doc(
        dict(
            po_number="PO-14",
            po_ref=ref,
            supplier_id="SUP-1",
            supplier_name=supplier.name,
            status="open",
            created_by="staff",
            created_at=created,
            items=[
                dict(
                    line_id=str(i + 1),
                    name="Hex bolts M10 × 50",
                    unit="Nos",
                    qty="500",
                    unit_price_paise=1200,
                    tax_rate="18",
                )
                for i in range(count)
            ],
        )
    )
    return po, supplier


@pytest.fixture
def order(monkeypatch):
    monkeypatch.setattr(routes.limits, "supplier_send", Mock())
    monkeypatch.setattr(routes.limits, "mark_sent", Mock())
    po, supplier = example()
    monkeypatch.setattr(routes, "get_company", lambda *_: CompanyProfile(name="Test Buyer"))
    monkeypatch.setattr(master_data, "get_purchase_order", lambda *_: po)
    monkeypatch.setattr(master_data, "get_supplier", lambda *_: supplier)
    creator = Mock(
        uid="staff",
        custom_claims={"company_id": "u-staff"},
        email="buyer@example.com",
        email_verified=True,
        disabled=False,
    )
    monkeypatch.setattr(routes.firebase, "get_user", Mock(return_value=creator))
    sender = Mock()
    monkeypatch.setattr(mailer, "get_mailer", lambda: sender)
    return po, supplier, sender


def test_download_and_email(client, order):
    po, supplier, sender = order
    result = client.get(URL + "/pdf", headers=STAFF)
    assert result.status_code == 200 and result.headers["content-type"] == "application/pdf"
    assert "PO-14.pdf" in result.headers["content-disposition"]
    with pdfium.PdfDocument(result.content) as pdf:
        text = pdf[0].get_textpage().get_text_range()
        assert "7,080.00" in text and "quote PO-14" in text
    preview = client.get(URL + "/email", headers=STAFF).json()
    assert preview["to"] == supplier.email
    sender.send.assert_not_called()
    payload = {"version": preview["version"]}
    assert client.post(URL + "/email", headers=STAFF, json=payload).status_code == 204
    assert routes.limits.supplier_send.call_args.args[1] == "u-staff"
    sender.send.assert_called_once_with(
        supplier.email, preview["subject"], preview["body"], pdf=("PO-14.pdf", result.content)
    )
    message = mailer.SmtpMailer(Settings(email_from="buy@example.com")).build(
        *sender.send.call_args.args, **sender.send.call_args.kwargs
    )
    (attachment,) = message.iter_attachments()
    assert attachment.get_content_type() == "application/pdf"
    assert attachment.get_payload(decode=True) == result.content


def test_company_order(client, order, monkeypatch):
    company = CompanyProfile(name="Pioneer Tools", gstin="27ABCDE1234F1Z5", address="Pune")
    lookup = Mock(return_value=company)
    monkeypatch.setattr(routes, "get_company", lookup)
    preview = client.get(URL + "/email", headers=STAFF).json()
    assert lookup.call_args.args[1] == "u-staff"
    routes.firebase.get_user.assert_called_once_with("staff")
    assert company.name in preview["subject"]
    assert "Buyer: Pioneer Tools\nEmail: buyer@example.com" in preview["body"]
    with pdfium.PdfDocument(client.get(URL + "/pdf", headers=STAFF).content) as pdf:
        text = pdf[0].get_textpage().get_text_range()
        assert all(
            value in text
            for value in (company.name, company.address, company.gstin, "buyer@example.com")
        )
    company.address = "Mumbai"
    assert (
        client.post(URL + "/email", headers=STAFF, json={"version": preview["version"]}).status_code
        == 409
    )
    order[2].send.assert_not_called()


def test_po_does_not_use_contact_from_another_company(client, order, monkeypatch):
    routes.firebase.get_user.return_value.custom_claims = {"company_id": "other"}
    lookup = Mock()
    monkeypatch.setattr(routes, "get_company", lookup)
    assert client.get(URL + "/pdf", headers=STAFF).status_code == 404
    assert client.get(URL + "/email", headers=STAFF).status_code == 404
    lookup.assert_not_called()


def test_changed_buyer_email_requires_new_preview(client, order):
    preview = client.get(URL + "/email", headers=STAFF).json()
    routes.firebase.get_user.return_value.email = "new@example.com"
    response = client.post(URL + "/email", headers=STAFF, json={"version": preview["version"]})
    assert response.status_code == 409
    order[2].send.assert_not_called()


@pytest.mark.parametrize("missing", ["company", "email", "unverified", "disabled", "deleted"])
def test_no_default_buyer(client, order, monkeypatch, missing):
    payload = {"version": client.get(URL + "/email", headers=STAFF).json()["version"]}
    creator = routes.firebase.get_user.return_value
    if missing == "company":
        monkeypatch.setattr(routes, "get_company", lambda *_: None)
    elif missing == "deleted":
        routes.firebase.get_user.side_effect = routes.auth.UserNotFoundError("Missing")
    elif missing == "email":
        creator.email = None
    elif missing == "unverified":
        creator.email_verified = False
    else:
        creator.disabled = True
    assert client.get(URL + "/pdf", headers=STAFF).status_code == 409
    assert client.get(URL + "/email", headers=STAFF).status_code == 409
    assert client.post(URL + "/email", headers=STAFF, json=payload).status_code == 409
    order[2].send.assert_not_called()


def test_ref_and_pagination():
    po, supplier = example("ERP-100", 100)
    po.items[0].name = "R&D <steel> " + "steel " * 30
    with pdfium.PdfDocument(
        render_order(po, supplier, CompanyProfile(name="Test Buyer"), "buyer@example.com")
    ) as pdf:
        assert len(pdf) > 1
        assert "quote ERP-100" in pdf[0].get_textpage().get_text_range()
        assert "708,000.00" in pdf[len(pdf) - 1].get_textpage().get_text_range()


def test_email_guards(client, order, monkeypatch):
    po, supplier, sender = order
    assert client.get(URL + "/pdf").status_code == 401
    assert client.get(URL + "/email", headers=bearer("norole-token")).status_code == 403
    payload = {"version": client.get(URL + "/email", headers=STAFF).json()["version"]}
    assert (
        client.post(URL + "/email", headers=bearer("norole-token"), json=payload).status_code == 403
    )
    assert (
        client.post(URL + "/email", headers=STAFF, json={**payload, "to": "other"}).status_code
        == 422
    )
    supplier.email = "other@example.com"
    assert client.post(URL + "/email", headers=STAFF, json=payload).status_code == 409
    sender.send.assert_not_called()
    payload = {"version": client.get(URL + "/email", headers=STAFF).json()["version"]}
    sender.send.side_effect = mailer.MailerError("SMTP refused")
    assert client.post(URL + "/email", headers=STAFF, json=payload).status_code == 502
    monkeypatch.setattr(mailer, "get_mailer", lambda: None)
    assert client.post(URL + "/email", headers=STAFF, json=payload).status_code == 503
