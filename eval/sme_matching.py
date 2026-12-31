"""Offline PO price/receipt benchmark. Run from backend with PYTHONPATH=.
No independent PO GST exists in these fixtures. Neutralize tax on both sides.
Use gross rate (pre-discount); do not score payable amounts or approval policy.
"""

import json
import sys
from collections import Counter
from decimal import Decimal
from pathlib import Path

from app.models.invoice import Extracted, ExtractedItem
from app.pipeline.match import match_invoice
from app.pipeline.money import to_paise


def read(path):
    return json.loads(path.read_text(encoding="utf8"), parse_float=Decimal)


def compare(invoice, po, receipt, products):
    billed = Extracted(
        items=[
            ExtractedItem(
                name=i["description"],
                qty=i["quantity"],
                unit=i.get("unit"),
                unit_price_paise=to_paise(100 * Decimal(i["rate"])),
            )
            for i in invoice["items"]
        ]
    )
    purchase = {
        "po_number": po["po_number"],
        "supplier_id": po["supplier_id"],
        "items": [
            {
                "line_id": str(line["line"]),
                "name": line["description"],
                "unit": products[line["item_code"]]["unit"],
                "tax_rate": "0",
                "unit_price_paise": to_paise(100 * Decimal(line["rate"])),
            }
            for line in po["lines"]
        ],
        "received": {
            str(line["line"]): str(line["received_quantity"]) for line in receipt["lines"]
        },
    }
    result = match_invoice(billed, purchase, Decimal("2"))
    return {i.kind.value for i in result.issues}


def evaluate(folder):
    ref = folder / "reference"
    products = {r["item_code"]: r for r in read(ref / "item_master.json")}
    pos = {r["po_number"]: r for r in read(ref / "purchase_orders.json")}
    receipts = {r["po_number"]: r for r in read(ref / "goods_receipts.json")}
    scores = Counter()
    for split in ("train", "test"):
        for f in sorted((folder / split).glob("*.json")):
            inv = read(f)
            if inv.get("duplicate_of"):
                scores["excluded_duplicates"] += 1
                continue
            po = inv["header"]["po_number"]
            assert pos[po]["supplier_id"] == inv["supplier_id"]
            issues = compare(inv, pos[po], receipts[po], products)
            scores["orders"] += 1
            scores["lines"] += len(inv["items"])
            scores.update(issues)
            for name, label in [
                ("quantity", "QTY_EXCEEDS_RECEIVED"),
                ("price_over_tolerance", "PRICE_MISMATCH"),
            ]:
                actual = name in issues
                expected = label in inv["expected_issues"]
                scores[
                    name
                    + (
                        "_TP"
                        if actual and expected
                        else "_FP"
                        if actual
                        else "_FN"
                        if expected
                        else "_TN"
                    )
                ] += 1
    return scores


if __name__ == "__main__":
    print(json.dumps(evaluate(Path(sys.argv[1])), indent=2))
