"""Local first pass. Keep the runner's retry, token accounting and review path."""

import logging
import time
from decimal import Decimal

from app.agents.extraction import ExtractionCall, Extractor
from app.agents.local import LocalReadError
from app.agents.local.confidence import assess
from app.agents.local.mapper import UNSUPPORTED, map_invoice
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
            po_number=scores["po_number"],
            line_items=scores["line_items"],
            totals=scores["totals"],
        ),
    )


def local_call(data: bytes, mime_type: str) -> ExtractionCall:
    from app.agents.local.reader import read

    cells, quality = read(data, mime_type)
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
