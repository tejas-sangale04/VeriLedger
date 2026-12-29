"""Heuristic evidence for local readings. Scores are not error probabilities."""

import re
from datetime import date
from decimal import Decimal, InvalidOperation

from app.agents.local.mapper import columns, joined, lines, money, summary_key
from app.models.invoice import ExtractionAttempt


def recognition(cells, doc, quality):
    """Use only the OCR boxes associated with each value or table region."""
    scores = getattr(cells, "scores", None)
    if not scores:
        return {}, quality
    evidence = {}
    positions = {(x, t.strip()): [] for x, _, t in cells}
    for x, y, t in sorted(cells, key=lambda cell: cell[1]):
        positions[x, t.strip()].append(scores[x, y, t])
    table = False
    for row in lines(cells):
        readings = [(t, positions[x, t].pop(0)) for x, t in row]
        if {"name", "amount"} <= {key for _, key in columns(row)}:
            table = True
        if table:
            key = summary_key(row)
            field = "totals" if key else "line_items"
            if key in {"cgst", "sgst", "igst"}:
                field = "gst"
            values = readings[-1:] if key else readings
            if key or len(row) >= 2:
                evidence[field] = min(evidence.get(field, 1), *(q for _, q in values))
            if key == "total":
                break
            continue
        for field, key in (
            ("supplier_name", "supplier"),
            ("supplier_gstin", "gstin"),
            ("po_number", "po"),
            ("invoice_no", "invoice"),
        ):
            value = doc.get(key, "").casefold()
            if not value or value not in joined(row).casefold():
                continue
            matches = [q for t, q in readings if t.casefold() in value or value in t.casefold()]
            if matches:
                evidence.setdefault(field, min(matches))
        for t, q in readings:
            if re.search(r"\d{1,4}[-/. ](?:\d{1,2}|[a-zA-Z]+)[-/. ]\d{2,4}", t):
                evidence.setdefault("invoice_date", q)
    return evidence, quality


def assess(cells, quality, mapped):
    doc = mapped["result"]
    attempt = ExtractionAttempt(provider="RapidOCR" if hasattr(cells, "scores") else "Docling")
    evidence, default = recognition(cells, doc, quality)

    def score(field, cap):
        attempt.scores[field] = min(cap, evidence.get(field, default))

    def fail(field, message):
        attempt.flag(field, message)
        attempt.scores[field] = 0

    for field, key in (("invoice_no", "invoice"), ("po_number", "po")):
        value = doc.get(key, "")
        if not value:
            fail(field, "Reference not found.")
        elif not re.search(r"\d", value):
            score(field, 0.91)
        else:
            score(field, 0.98)
    try:
        date.fromisoformat(doc.get("date", ""))
        score("invoice_date", 0.99)
    except ValueError:
        fail("invoice_date", "Invoice date is missing or invalid.")
    supplier = doc.get("supplier", "")
    if not re.search(r"[^\W\d_]", supplier) or re.match(
        r"^(?:(?:tax|sales|sample|gst|export) )?invoice\b|^(bill to|ship to|buyer)\b",
        supplier,
        re.I,
    ):
        fail("supplier_name", "Missing supplier or a document heading was read as the supplier.")
    else:
        labelled = any(
            t.strip(" :").lower() in {"supplier", "seller", "vendor", "consignor"}
            for _, _, t in cells
        )
        score("supplier_name", 0.98 if labelled else 0.93)
    if re.fullmatch(r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]", doc.get("gstin", "").upper()):
        score("supplier_gstin", 0.98)
    else:
        fail(
            "supplier_gstin", "Supplier GSTIN is missing or does not match the 15-character format."
        )

    items = doc.get("items", [])
    score("line_items", 0.98)
    if not items or doc.get("ambiguous_rows"):
        fail("line_items", "No complete table or unassigned table rows.")
    for n, r in enumerate(items, 1):
        missing = [k for k in ("name", "unit", "qty", "price", "amount") if not r.get(k)]
        if missing:
            fail("line_items", f"Line {n} is missing {', '.join(missing)}.")
            continue
        try:
            expected = money(
                Decimal(r["qty"])
                * Decimal(r["price"])
                * (100 - Decimal(r.get("discount", "0")))
                / 100
            )
            if expected != Decimal(r["amount"]):
                fail("line_items", f"Line {n} amount differs from quantity × price after discount.")
        except InvalidOperation:
            fail("line_items", f"Line {n} contains unreadable numbers.")
    score("gst", 0.98)
    score("totals", 0.99)
    if not doc.get("total") or not doc.get("subtotal"):
        fail("totals", "Subtotal or final amount is missing.")
    if not any(k in doc for k in ("cgst", "sgst", "igst")):
        fail("gst", "No printed GST breakdown found.")
    if mapped["inferred_tax_header"]:
        fail("gst", "Tax column was inferred from the amounts.")
    if not mapped["reconciles"] and not doc.get("currency"):
        try:
            sub = Decimal(doc["subtotal"])
            tax = sum(Decimal(doc.get(k, "0")) for k in ("cgst", "sgst", "igst"))
            if sum(Decimal(r["amount"]) for r in items) != sub:
                fail("totals", "Line amounts do not add up to the subtotal.")
            if sub + tax + Decimal(doc.get("freight", "0")) != Decimal(doc["total"]):
                fail("totals", "Subtotal, taxes and freight do not add up to the total.")
            if (
                "gst" not in attempt.problems
                and "totals" not in attempt.problems
                and "line_items" not in attempt.problems
            ):
                fail("gst", "Printed GST does not reconcile with the line rates or tax split.")
        except (KeyError, InvalidOperation):
            fail("totals", "A required amount is missing or unreadable.")
    for field, value in attempt.scores.items():
        if value < 0.90 and field not in attempt.problems:
            attempt.flag(field, f"Recognition score {value:.1%} is below the local 90% minimum.")
    if quality < 0.90 and not any(v < 0.90 for v in attempt.scores.values()):
        attempt.flag(
            "document", f"Weakest OCR reading {quality:.1%} is below the local 90% minimum."
        )
    return attempt
