from decimal import Decimal
from pathlib import Path
from unittest.mock import Mock

import pytest

from app.agents import extraction
from app.agents.extraction import ExtractionCall
from app.agents.local import hybrid, reader
from app.agents.local.hybrid import HybridExtractor
from app.core.config import Settings
from app.pipeline.validate import check, to_extracted

PDF = Path("samples/sample-invoice.pdf").read_bytes()


def test_project_pdf_through_real_validation(monkeypatch):
    settings = Settings(extractor="hybrid")
    monkeypatch.setattr(extraction, "get_settings", lambda: settings)
    fallback = Mock()
    monkeypatch.setattr(extraction, "GeminiExtractor", lambda *args: fallback)
    agent = extraction.get_extractor.__wrapped__()
    assert isinstance(agent, HybridExtractor)
    assert settings.agents_enabled
    call = agent.extract(PDF, "application/pdf")
    fallback.extract.assert_not_called()
    doc = call.parsed
    assert doc.invoice_no == "SD/2026/0457"
    assert doc.po_number == "PO-1"
    assert [i.name for i in doc.items] == ["Full cream milk", "Paneer", "Butter"]
    assert call.input_tokens == call.output_tokens == 0
    parsed, errors = to_extracted(doc)
    assert not errors
    assert not check(parsed, Decimal("0.9"))


@pytest.mark.parametrize("reason", ["weak", "error", "retry", "bad_total"])
def test_gemini_fallback(monkeypatch, reason):
    cells, _ = reader.read(PDF, "application/pdf")
    if reason == "bad_total":
        cells = [(x, y, "9311" if t == "9,310.00" else t) for x, y, t in cells]
    read = Mock(return_value=(cells, 0.5 if reason == "weak" else 1))
    if reason == "error":
        read.side_effect = ValueError
    monkeypatch.setattr(reader, "read", read)
    fallback = Mock()
    fallback.extract.return_value = ExtractionCall(None, "bad", 123, 45)
    feedback = "- Missing field" if reason == "retry" else None
    result = HybridExtractor(fallback).extract(PDF, "application/pdf", feedback)
    assert result.input_tokens == 123
    assert result.output_tokens == 45
    fallback.extract.assert_called_once()
    if feedback:
        read.assert_not_called()
        fallback.extract.assert_called_with(PDF, "application/pdf", feedback)


@pytest.mark.parametrize("field", ["discount", "freight", "inferred"])
def test_review_survives_retry(monkeypatch, field):
    mapped = {
        "result": {
            "items": [{"discount": "5" if field == "discount" else "0"}],
            "freight": "1" if field == "freight" else "0",
        },
        "inferred_tax_header": field == "inferred",
        "reconciles": True,
    }
    monkeypatch.setattr(reader, "read", lambda *args: ([], 1))
    monkeypatch.setattr(hybrid, "map_invoice", lambda cells: mapped)
    fallback = Mock()
    agent = HybridExtractor(fallback)
    call = agent.extract(PDF, "application/pdf")
    assert call.parsed is None and call.error == hybrid.REVIEW
    assert agent.extract(PDF, "application/pdf", f"- {call.error}").error == call.error
    fallback.extract.assert_not_called()


@pytest.mark.parametrize("mime", ["application/pdf", "image/jpeg"])
def test_image_only_input_uses_ocr(monkeypatch, mime):
    from io import BytesIO

    import numpy as np
    from PIL import Image

    stream = BytesIO()
    Image.new("RGB", (120, 100), "white").save(
        stream, format="PDF" if mime == "application/pdf" else "JPEG"
    )
    engine = Mock()
    engine.return_value = Mock(txts=["Item"], scores=[0.94], boxes=[np.array([[10, 20], [12, 30]])])
    monkeypatch.setattr(reader, "engine", lambda: engine)
    cells, quality = reader.read(stream.getvalue(), mime)
    engine.assert_called_once()
    assert cells[0][2] == "Item"
    assert quality == 0.94


def test_reordered_manufacturing_columns_keep_dimensions(monkeypatch):
    rows = [
        ["Steel Works", "TAX INVOICE"],
        ["GSTIN: 27ABCDE3920F1Z5"],
        ["Bill No: ST-101", "Order Ref: PO-1", "Date: 06-10-2026"],
        ["Item", "SKU", "Quantity", "UOM", "HSN/SAC", "Price", "Tax %", "Discount", "Value"],
        ["SS304 sheet 2mm", "ST-101", "2", "KG", "7219", "100.00", "18", "0", "200.00"],
        ["SS304 sheet 3mm", "ST-102", "1", "KG", "7219", "150.00", "18", "0", "150.00"],
        ["Taxable Value", "350.00"],
        ["IGST", "63.00"],
        ["Total", "413.00"],
    ]
    cells = [(x * 70, y * 20, word) for y, row in enumerate(rows) for x, word in enumerate(row)]
    monkeypatch.setattr(reader, "read", lambda *args: (cells, 0.96))
    fallback = Mock()
    doc = HybridExtractor(fallback).extract(b"scan", "image/jpeg").parsed
    fallback.extract.assert_not_called()
    assert doc.field_confidence.line_items == 0.96
    assert [(r.name, r.qty) for r in doc.items] == [
        ("SS304 sheet 2mm", "2"),
        ("SS304 sheet 3mm", "1"),
    ]


def test_b2b_party_columns_dates_and_payment_footer():
    from app.agents.local.mapper import map_invoice

    rows = [
        [(30, "TAX INVOICE"), (380, "INV-26-0042")],
        [(30, "SUPPLIER"), (320, "BILL TO")],
        [(30, "Example Tools Pvt Ltd"), (320, "Buyer Pvt Ltd")],
        [(30, "GSTIN 27XXXXX0000X1ZX"), (320, "GSTIN 27YYYYY0000Y1ZY")],
        [(30, "SHIP TO"), (320, "ORDER DETAILS")],
        [(320, "Purchase order PO-2026-118")],
        [(30, "Invoice"), (70, "date"), (180, "Due date")],
        [(30, "28 Dec 2026"), (180, "27 Jan 2027")],
        [
            (30, "Description"),
            (180, "HSN"),
            (240, "Qty"),
            (280, "Unit"),
            (320, "Unit price"),
            (390, "Disc. %"),
            (440, "GST %"),
            (500, "Taxable INR"),
        ],
        [
            (30, "Hex bolts"),
            (180, "731815"),
            (240, "500"),
            (280, "Nos"),
            (350, "12.00"),
            (390, "5"),
            (440, "18"),
            (520, "5,700.00"),
        ],
        [(30, "Payment details"), (320, "Taxable value"), (520, "5,700.00")],
        [(30, "Bank"), (320, "CGST"), (520, "513.00")],
        [(30, "Account"), (320, "SGST"), (520, "513.00")],
        [(30, "IFSC"), (320, "IGST"), (520, "0.00")],
        [(30, "Reference"), (320, "Total due"), (380, "(INR)"), (520, "6,726.00")],
        [(30, "Amount"), (80, "in"), (100, "words"), (150, "only")],
    ]
    result = map_invoice([(x, i * 20, t) for i, row in enumerate(rows) for x, t in row])
    doc = result["result"]
    assert doc["supplier"] == "Example Tools Pvt Ltd"
    assert doc["gstin"] == "27XXXXX0000X1ZX"
    assert doc["invoice"] == "INV-26-0042"
    assert doc["po"] == "PO-2026-118"
    assert doc["date"] == "2026-12-28"
    assert len(doc["items"]) == 1
    assert doc["total"] == "6726.00"
    assert result["reconciles"]


def test_exempt_supplier_next_to_invoice_details(monkeypatch):
    rows = [
        ["Sample invoice"],
        ["Supplier", "Invoice details"],
        ["Hill Farms LLP", "Invoice No: HF-8"],
        ["GSTIN: 27ABCDE1234F1Z0", "Invoice date: 08 Dec 2026"],
        ["Address", "Purchase order: PO-10"],
        ["Bill to", "Ship to"],
        ["GSTIN: 27ABCDE5678G1Z0"],
        ["Item description", "HSN", "Qty", "Unit", "Rate (INR)", "Amount (INR)"],
        ["Fresh carrots", "0706", "2", "kg", "30", "60"],
        ["Subtotal", "60"],
        ["CGST (0%)", "0"],
        ["SGST (0%)", "0"],
        ["Grand Total (INR)", "60"],
    ]
    cells = [(x * 100, y * 20, t) for y, row in enumerate(rows) for x, t in enumerate(row)]
    monkeypatch.setattr(reader, "read", lambda *args: (cells, 1))
    invoice = hybrid.local_call(b"", "application/pdf").parsed
    assert invoice.supplier_name == "Hill Farms LLP"
    assert invoice.supplier_gstin == "27ABCDE1234F1Z0"
    assert invoice.items[0].tax_rate is None
    parsed, issues = to_extracted(invoice)
    assert not issues and not check(parsed, Decimal("0.90"))


def test_foreign_export_keeps_wrapped_specs_for_review(monkeypatch):
    rows = [
        ["Precision Tools"],
        ["Invoice No. 22", "Invoice Date 04-Mar-2026"],
        ["Name of Product / Service", "HSN / SAC", "Qty", "Rate", "Total"],
        ["Saw", "8202", "1.00 PCS", "25.30", "25.30"],
        ["400 W"],
        ["Total Amount", "EUR 25.30"],
    ]
    cells = [(x * 100, y * 20, t) for y, row in enumerate(rows) for x, t in enumerate(row)]
    doc = hybrid.map_invoice(cells)["result"]
    assert doc["items"][0]["name"] == "Saw 400 W"
    assert doc["items"][0]["unit"] == "PCS"
    assert doc["currency"] == "EUR"
    monkeypatch.setattr(reader, "read", lambda *args: (cells, 1))
    assert hybrid.local_call(b"", "image/jpeg").error == hybrid.REVIEW


def test_amount_only_table_preserves_missing_quantities():
    rows = [
        ["Invoice"],
        ["Foundry Ltd"],
        ["Description", "Amount"],
        ["Machining", "$", "75.00"],
        ["Total", "$", "75.00"],
    ]
    cells = [(x * 100, y * 20, t) for y, row in enumerate(rows) for x, t in enumerate(row)]
    doc = hybrid.map_invoice(cells)["result"]
    assert doc["supplier"] == "Foundry Ltd"
    assert doc["items"] == [{"name": "Machining", "amount": "75.00"}]
