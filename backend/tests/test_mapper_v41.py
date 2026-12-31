from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import Mock

from app.agents.extraction import ExtractionCall
from app.agents.local import reader
from app.agents.local.hybrid import HybridExtractor
from app.pipeline import runner
from app.pipeline.validate import check, to_extracted


def example(monkeypatch, *, discount="0", total="118.00", scan=False):
    data = [
        ["Tax Invoice"],
        ["Supplier"],
        ["Alpha Tools"],
        ["GSTIN: 27ABCDE1234F1Z0"],
        ["Buyer"],
        ["Beta Works"],
        ["Invoice No: IN-437"],
        ["Date: 10-07-2026"],
        ["Description", "Qty", "Unit", "Rate", "Discount", "GST", "Amount"],
        ["Bolt M8", "2", "Nos", "50", discount, "18", "100.00"],
        ["Subtotal", "100"],
        ["IGST", "18"],
        ["Grand Total", total],
    ]
    cells = [(x * 90, y * 20, t) for y, r in enumerate(data) for x, t in enumerate(r)]
    page = {"source": "ocr" if scan else "text", "cells": cells}
    monkeypatch.setattr(reader, "read", lambda *_: (reader.DocumentCells([page]), 1.0))
    model = Mock()
    model.extract.return_value = ExtractionCall(None, "synthetic fallback")
    return HybridExtractor(model).extract(b"fixture", "application/pdf"), model


def test_missing_po_reaches_matching(monkeypatch):
    result, model = example(monkeypatch)
    model.extract.assert_not_called()
    assert result.local_attempt.buyer_name == "Beta Works"
    e, issues = to_extracted(result.parsed)
    assert not issues and not check(e, Decimal(".85"))
    assert e.po_number is None
    assert e.invoice_date.isoformat() == "2026-07-10"


def test_discount_cannot_disappear(monkeypatch):
    result, model = example(monkeypatch, discount="5")
    model.extract.assert_not_called()
    assert result.local_attempt.outcome == "review"


def test_scan_and_bad_math_use_fallback(monkeypatch):
    for kwargs in ({"scan": True}, {"total": "250"}):
        result, model = example(monkeypatch, **kwargs)
        model.extract.assert_called_once()
        assert result.local_attempt.outcome == "fallback"


def test_check_buyer_after_retry(monkeypatch):
    db = SimpleNamespace(client=Mock(), company_id="company")
    profile = SimpleNamespace(name="Beta Works Pvt Ltd", gstin="27ABCDE1234F1Z0")
    monkeypatch.setattr(runner, "get_company", lambda *_: profile)
    assert not runner.buyer_issues(db, [{"buyer_name": "Beta Works"}])
    assert runner.buyer_issues(db, [{"buyer_name": "Other Works"}, {}])
    assert runner.buyer_issues(db, [{"buyer_gstin": "27ABCDE1234F1Z1"}])
    assert not runner.buyer_issues(db, [{}])
