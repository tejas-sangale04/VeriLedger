"""Local first pass. Keep the runner's retry, token accounting and review path."""

import logging
import re
import time
from datetime import datetime
from decimal import Decimal

from app.agents.extraction import ExtractionCall, Extractor
from app.agents.local import LocalReadError
from app.agents.local.confidence import assess
from app.agents.local.mapper import UNSUPPORTED, map_invoice
from app.agents.local.mapper_v41 import map_pages
from app.agents.schemas import FieldConfidence, LlmInvoice, LlmLineItem
from app.models.invoice import ExtractionAttempt

logger = logging.getLogger(__name__)
REVIEW = "Manual review required for inferred tax, unsupported adjustments or currency."


def adapt(doc: dict, scores: dict[str, float]) -> LlmInvoice:
    items = [
        LlmLineItem(
            name=r["name"],
            qty=r["qty"],
            unit=r["unit"],
            unit_price=r["price"],
            tax_rate=r.get("tax"),
            amount=r["amount"],
        )
        for r in doc["items"]
    ]
    return LlmInvoice(
        supplier_name=doc["supplier"],
        supplier_gstin=doc["gstin"],
        invoice_no=doc["invoice"],
        invoice_date=doc["date"],
        po_number=doc["po"],
        items=items,
        subtotal=doc["subtotal"],
        total=doc["total"],
        cgst=doc.get("cgst"),
        sgst=doc.get("sgst"),
        igst=doc.get("igst"),
        field_confidence=FieldConfidence(
            supplier_name=scores["supplier_name"],
            invoice_no=scores["invoice_no"],
            invoice_date=scores["invoice_date"],
            po_number=scores.get("po_number", 1.0),
            line_items=scores["line_items"],
            totals=scores["totals"],
        ),
    )


def structured_call(cells, quality):
    """Bridge V4.1 to the existing invoice schema without silently dropping adjustments."""
    pages = getattr(cells, "pages", None)
    if not pages:
        return None
    result = map_pages(pages)
    parties = result["parties"]
    if (
        len(pages) == 1
        and not hasattr(cells, "scores")
        and (not parties.get("buyer") or not parties.get("supplier") or not result["items"])
    ):
        # Legacy single-party templates still use the original mapper.
        return None
    totals = result["totals"]
    header = result["header"]
    supplier = parties.get("supplier", {})
    items = result["items"]
    attempt = ExtractionAttempt(provider="RapidOCR" if hasattr(cells, "scores") else "Docling")
    buyer = parties.get("buyer", {})
    attempt.buyer_name = buyer.get("name")
    attempt.buyer_gstin = buyer.get("gstin")
    raw = " ".join(t for _, _, t in cells)
    if (
        any(i.get("discount_pct") or i.get("free_qty") for i in items)
        or re.search(
            r"\b(?:USD|GBP|EUR|freight|shipping|sales tax)\b|[$]|[\u00a3\u20ac]", raw, re.I
        )
        or abs(totals.get("round_off") or 0) > 1
    ):
        attempt.outcome = "review"
        attempt.flag(
            "document", "Manual review required for discounts, free goods, currency or adjustments."
        )
        return ExtractionCall(None, REVIEW, local_attempt=attempt)
    for issue in result["issues"]:
        key = (
            "line_items"
            if issue.startswith("line_")
            else "totals"
            if issue in ("subtotal", "grand_total", "tax_total")
            else "document"
        )
        attempt.flag(key, "Local check: " + issue.replace("_", " ") + ".")
    if attempt.problems:
        attempt.outcome = "fallback"
        return ExtractionCall(None, "Local validation failed", local_attempt=attempt)
    date = header["invoice_date"]
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y", "%Y-%m-%d", "%d.%m.%Y"):
        try:
            date = datetime.strptime(date, fmt).date().isoformat()
            break
        except ValueError:
            continue
    doc = {
        "invoice": header["invoice_number"],
        "date": date,
        "supplier": supplier["name"],
        "gstin": supplier["gstin"],
        "po": header.get("po_number"),
        "items": [
            {
                "name": r["description"],
                "qty": str(r["quantity"]),
                "unit": r.get("unit"),
                "price": str(r["rate"]),
                "amount": str(r["taxable_value"]),
                "tax": str(r["gst_rate"]) if r.get("gst_rate") is not None else None,
            }
            for r in items
        ],
        "subtotal": str(totals["taxable_value"]),
        "total": str(totals["grand_total"]),
    }
    doc.update({k: str(totals[k]) for k in ("cgst", "sgst", "igst") if k in totals})
    attempt = assess(
        cells, quality, {"result": doc, "reconciles": True, "inferred_tax_header": False}
    )
    attempt.buyer_name = buyer.get("name")
    attempt.buyer_gstin = buyer.get("gstin")
    if not doc["po"]:
        # PO resolution and manager approval are downstream policy decisions.
        attempt.problems.pop("po_number", None)
        attempt.scores.pop("po_number", None)
    if attempt.problems:
        attempt.outcome = "fallback"
        return ExtractionCall(None, "Local validation failed", local_attempt=attempt)
    return ExtractionCall(adapt(doc, attempt.scores), None, local_attempt=attempt)


def local_call(data: bytes, mime_type: str) -> ExtractionCall:
    from app.agents.local.reader import read

    cells, quality = read(data, mime_type)
    if call := structured_call(cells, quality):
        return call
    mapped = map_invoice(cells)
    doc = mapped["result"]
    attempt = assess(cells, quality, mapped)
    holds = [key for key in UNSUPPORTED if key in doc]
    if mapped["inferred_tax_header"]:
        holds.append("inferred tax column")
    if Decimal(doc.get("freight", "0")):
        holds.append("freight")
    if any(Decimal(r.get("discount", "0")) for r in doc["items"]):
        holds.append("line discount")
    if holds:
        attempt.outcome = "review"
        attempt.flag(
            "document", "Manual review required for " + ", ".join(holds).replace("_", " ") + "."
        )
        return ExtractionCall(None, REVIEW, local_attempt=attempt)
    if attempt.problems or not mapped["reconciles"] or quality < 0.90:
        attempt.outcome = "fallback"
        if not attempt.problems:
            attempt.flag("totals", "Amounts did not reconcile.")
        return ExtractionCall(None, "Local validation failed", local_attempt=attempt)
    return ExtractionCall(adapt(doc, attempt.scores), None, local_attempt=attempt)


class HybridExtractor:
    def __init__(self, fallback: Extractor):
        self.fallback = fallback

    def extract(self, data: bytes, mime_type: str, feedback: str | None = None) -> ExtractionCall:
        # The runner passes prior issues as bullet points on the corrective retry.
        if feedback:
            if feedback == f"- {REVIEW}":
                return ExtractionCall(None, REVIEW)
            return self.fallback.extract(data, mime_type, feedback)

        start = time.monotonic()
        try:
            call = local_call(data, mime_type)
        except Exception as exc:
            # Native decoders and OCR backends expose different exception types.
            # Never log document contents or swallow errors from Gemini.
            logger.warning("Local invoice reading failed (%s)", type(exc).__name__)
            attempt = ExtractionAttempt(provider="Local", outcome="fallback")
            reason = (
                str(exc)
                if isinstance(exc, LocalReadError)
                else "The local reader could not process this document."
            )
            attempt.flag("document", reason)
            call = ExtractionCall(None, "Local reader failed", local_attempt=attempt)
        elapsed = int((time.monotonic() - start) * 1000)
        if call.local_attempt and call.local_attempt.outcome == "fallback":
            logger.info("Using Gemini fallback for invoice extraction")
            attempt = call.local_attempt
            try:
                call = self.fallback.extract(data, mime_type)
            except Exception as exc:
                # Preserve the trigger if the background task exhausts its retries.
                exc.local_attempt = attempt
                raise
            call.local_attempt = attempt
        call.latency_ms += elapsed
        return call
