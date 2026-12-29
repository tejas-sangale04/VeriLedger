from decimal import Decimal
from pathlib import Path
from unittest.mock import Mock

from app.agents import extraction
from app.agents.local import reader
from app.agents.local.hybrid import HybridExtractor
from app.models.invoice import ExtractionAttempt
from app.pipeline import runner
from tests.factories import FakeExtractor, invoice_json

PDF = Path("samples/sample-invoice.pdf").read_bytes()


def run(monkeypatch, agent, minimum="0.85"):
    db = Mock()
    db.collection.return_value.document.return_value.get.return_value.to_dict.return_value = {
        "file_path": "example.pdf",
        "content_type": "application/pdf",
    }
    transition = Mock()
    monkeypatch.setattr(runner, "transition", transition)
    monkeypatch.setattr(extraction, "get_extractor", lambda: agent)
    storage = Mock()
    storage.read.return_value = PDF
    monkeypatch.setattr(runner.storage_svc, "get_storage", lambda: storage)
    monkeypatch.setattr(
        runner.rules_svc, "get_rules", lambda db: Mock(min_field_confidence=Decimal(minimum))
    )
    runner._extract(db, "inv")
    return transition.call_args.kwargs["updates"]


def test_weak_ocr_region_preserved_after_successful_fallback(monkeypatch):
    cells, _ = reader.read(PDF, "application/pdf")
    scores = [0.62 if t == "SD/2026/0457" else 0.99 for _, _, t in cells]
    assert min(scores) == 0.62
    monkeypatch.setattr(reader, "read", lambda *_: (reader.OCRCells(cells, scores), min(scores)))
    result = run(monkeypatch, HybridExtractor(FakeExtractor(invoice_json())))
    local, gemini = result["extraction_report"]
    assert local["provider"] == "RapidOCR" and local["outcome"] == "fallback"
    assert local["scores"]["invoice_no"] == 0.62
    assert local["scores"]["line_items"] == 0.98
    assert set(local["problems"]) == {"invoice_no"}
    assert gemini["provider"] == "Gemini" and gemini["outcome"] == "passed"
    assert not result["validation_issues"]


def test_no_gemini_when_local_passes(monkeypatch):
    result = run(monkeypatch, HybridExtractor(Mock()))
    (attempt,) = result["extraction_report"]
    assert attempt["provider"] == "Docling"
    assert attempt["outcome"] == "passed"
    assert attempt["scores"]["supplier_name"] < attempt["scores"]["invoice_date"]


def test_threshold_driven_retry(monkeypatch):
    result = run(monkeypatch, HybridExtractor(FakeExtractor(invoice_json())), "0.95")
    first, last = result["extraction_report"]
    assert first["outcome"] == "retry" and first["threshold"] == 0.95
    assert "supplier_name" in first["problems"]
    assert last["outcome"] == "passed"


def test_gemini_retry_and_final_failure(monkeypatch):
    bad = invoice_json(total="6,200.00")
    result = run(monkeypatch, FakeExtractor(bad, bad))
    first, last = result["extraction_report"]
    assert first["outcome"] == "retry"
    assert last["outcome"] == "review"
    assert last["problems"]["totals"] == result["validation_issues"]


def test_review_preserves_specific_reason_without_calling_gemini(monkeypatch):
    local = ExtractionAttempt(provider="Docling", outcome="review")
    local.flag("document", "Unsupported line discount")
    agent = Mock()
    agent.extract.return_value = extraction.ExtractionCall(None, "Review", local_attempt=local)
    result = run(monkeypatch, agent)
    agent.extract.assert_called_once()
    assert result["validation_issues"] == ["Unsupported line discount"]
    assert result["extraction_report"] == [local.model_dump()]


def test_timeout_keeps_fallback_reason(monkeypatch):
    import pytest

    from app.agents.local import LocalReadError

    monkeypatch.setattr(reader, "read", Mock(side_effect=LocalReadError("Multiple pages")))
    agent = HybridExtractor(FakeExtractor(extraction.ExtractionTimeout("timeout")))
    with pytest.raises(extraction.ExtractionTimeout) as error:
        run(monkeypatch, agent)
    first, last = error.value.extraction_report
    assert first["problems"]["document"] == ["Multiple pages"]
    assert last["problems"]["document"] == ["Gemini timed out."]


def test_paused_ai_routes_to_review(monkeypatch):
    from app.agents.metered import AiPaused

    agent = Mock()
    agent.extract.side_effect = AiPaused("AI requests are temporarily paused.")
    result = run(monkeypatch, agent)
    assert result["decision"] == "needs_review"
    assert result["validation_issues"] == ["AI requests are temporarily paused."]
    assert agent.extract.call_count == 1
