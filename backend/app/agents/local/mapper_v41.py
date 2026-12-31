"""Map positioned document cells without reference data or model calls."""

import re
from datetime import datetime
from decimal import Decimal as D
from difflib import get_close_matches


def rows(cells):
    groups = []
    for x, y, t in sorted(cells, key=lambda a: a[1]):
        if not groups or y - groups[-1][0] > 4.7:
            groups.append((y, []))
        groups[-1][1].append((x, t.strip()))
    return [sorted(r) for _, r in groups]


def text(row):
    return " ".join(t for x, t in row)


def norm(t):
    return re.sub("[^a-z]", "", t.lower())


def metadata(rs, out):
    # Separate adjacent party blocks using their column origins.
    parties = out["parties"]
    for i, row in enumerate(rs):
        s = text(row)
        for key, pattern in {
            "invoice_number": r"\b(?:inv(?:oice)?|bill|voucher|document)"
            r"\s*(?:no\.?|number|#)\s*:?\s*([\w./-]+)",
            "po_number": r"\b(?:p\.?o\.?|purchase order|buyer['’]?s order|order)"
            r"\s*(?:no\.?|number|ref\.?)?\s*:\s*([\w./-]+)",
            "invoice_date": r"(?<!due )(?<!order )\b(?:invoice |bill )"
            r"?dated?\s*:\s*(\d{1,4}[-./]\w+[-./]\d{2,4})",
        }.items():
            m = re.search(pattern, s, re.IGNORECASE)
            if m and re.search(r"\d", m[1]):
                out["header"].setdefault(key, m[1])
        for j, (x, t) in enumerate(row):
            label = norm(t)
            if label in ("sold", "sol", "bill") and j + 1 < len(row):
                label += norm(row[j + 1][1])
            if label in (
                "supplier",
                "seller",
                "soldby",
                "solby",
                "solbyy",
                "soidby",
                "from",
                "vendor",
            ):
                key = "supplier"
            elif label in ("buyer", "customer", "billto", "ms", "billedto"):
                key = "buyer"
            else:
                continue
            if key in parties or i + 1 >= len(rs):
                continue
            other = [a for a, b in row if a > x + 80]
            # On scans each detected box is typically a complete line. Adjacent
            # columns may have interleaved baselines and no shared heading.
            right = min(other, default=x + 150 if "ocr" in out["sources"] else float("inf"))
            block = [
                text([(a, b) for a, b in r if x - 10 <= a < right - 10]) for r in rs[i + 1 : i + 6]
            ]
            block = [v for v in block if v]
            if not block:
                continue
            party = {"name": block[0]}
            for line in block[1:]:
                if norm(line) in ("buyer", "customer", "billto", "ms"):
                    break
                m = re.search(r"GSTIN(?:/UIN)?\s*:?\s*([A-Z0-9]{15})\b", line, re.IGNORECASE)
                if m:
                    party["gstin"] = m[1]
                    break
            parties[key] = party


aliases = {
    "description": "description item product particulars goods descriptionofgoods"
    " productname itemname",
    "quantity": "qty quantity billedqty",
    "unit": "unit per uom units",
    "rate": "rate price unitprice",
    "hsn": "hsn hsns hsnsac hsnsa hsncode",
    "discount_pct": "disc discou discoun discount",
    "gst_rate": "gst tax gstrate taxrate",
    "taxable_value": "amount amt taxable value taxablevalue",
    "mrp": "mrp",
    "manufacturer": "mfg company manufacturer mfr",
    "pack": "packing pack",
    "batch_no": "batch bno batchno",
    "expiry": "exp expiry expdate",
    "free_qty": "free scheme schem",
}
names = {w: k for k, v in aliases.items() for w in v.split()}
numeric = {
    "quantity",
    "rate",
    "mrp",
    "free_qty",
    "gst_rate",
    "taxable_value",
    "discount_pct",
}


def normalize_scan(row):
    # Only repair visually ambiguous punctuation with strict grouping, never replace digits.
    cleaned = []
    for x, t in row:
        if re.fullmatch(r"-?\d{1,3}(?:[.,]\d{2,3})*[.]\d{3}[.]\d{2}", t):
            whole, frac = t.rsplit(".", 1)
            t = whole.replace(".", ",") + "." + frac
        t = re.sub(r"^(?:Bil|BII) No:", "Bill No:", t, flags=re.IGNORECASE)
        t = re.sub(r"^Dated\s+(?=\d)", "Dated: ", t, flags=re.IGNORECASE)
        if re.fullmatch(r"[\d.]+\s*×\s*\w+", t):
            t = t.replace("×", "x").replace(" ", "")
        else:
            t = re.sub(r"(?<=\d)\s*×\s*(?=\d)", " x ", t)
        cleaned.append((x, t))
    return cleaned


def columns(row, scan=False):
    cols = {}
    for j, (x, t) in enumerate(row):
        word = norm(t)
        key = names.get(word)
        if scan and not key:
            key = {
                "nsh": "hsn",
                "por": "unit",
                "taxableamt": "taxable_value",
                "quansity": "quantity",
                "qtys": "quantity",
                "aty": "quantity",
                "name": "description",
                "nam": "description",
            }.get(word)
            if not key and len(word) >= 6:
                # A single substitution in a long label must resolve unambiguously.
                matches = {
                    v
                    for w, v in names.items()
                    if len(w) == len(word)
                    and sum(a != b for a, b in zip(w, word, strict=True)) == 1
                }
                if len(matches) == 1:
                    key = matches.pop()
        if (
            word == "unit"
            and j + 1 < len(row)
            and norm(row[j + 1][1]) == "price"
            and row[j + 1][0] - x < 30
        ):
            key = "rate"
        if key:
            cols.setdefault(key, x)
    return cols


def number(v):
    v = re.sub(r"^(?:Rs\.?|INR|₹)\s*", "", v.strip(), flags=re.IGNORECASE).rstrip("%")
    if re.fullmatch(r"[+-]?\d+(?:,\d{2,3})*(?:\.\d+)?", v):
        return D(v.replace(",", ""))
    return None


def line(row, cols):
    raw = {}
    for x, t in row:
        if x < min(cols.values()) - 9:
            continue
        key = max((k for k in cols if cols[k] <= x + 8), key=cols.get, default=None)
        if key:
            raw[key] = (raw.get(key, "") + " " + t).strip()
    m = re.fullmatch(r"([\d.]+)\s*([a-zA-Z]+)", raw.get("quantity", ""))
    if m and raw.get("unit", m[2]).lower() == m[2].lower():
        raw.update(quantity=m[1], unit=m[2])
    return {k: number(v) if k in numeric else v for k, v in raw.items()}


def map_pages(pages):
    out = {
        "header": {},
        "parties": {},
        "items": [],
        "totals": {},
        "sources": [],
        "issues": [],
    }
    for page in pages:
        out["sources"].append(page["source"])
        if len(out["sources"]) == 1:
            title = " ".join(t for _, _, t in page["cells"][:5]).upper()
            if "BILL OF SUPPLY" in title:
                out["document_type"] = "Bill of Supply"
            elif "TAX INVOICE" in title:
                out["document_type"] = "Tax Invoice"
        scan = page["source"] == "ocr"
        rs = rows(page["cells"])
        if scan:
            rs = [normalize_scan(row) for row in rs]
        inferred_tax = False
        first = len(out["items"])
        started = False
        cols = {}
        for i, row in enumerate(rs):
            s = text(row)
            if not cols:
                candidate = columns(row, scan)
                if (
                    scan
                    and "description" not in candidate
                    and {"quantity", "hsn", "rate"} <= candidate.keys()
                ):
                    # Only recover a single unassigned text heading ahead of other columns.
                    left = min(candidate.values())
                    opts = [
                        x
                        for x, t in row
                        if x < left and len(norm(t)) >= 4 and norm(t) not in ("serial", "number")
                    ]
                    if len(opts) == 1:
                        candidate["description"] = opts[0]
                        out["issues"].append("verify_description_header")
                if (
                    scan
                    and {"description", "pack", "batch_no", "quantity"} <= candidate.keys()
                    and "manufacturer" not in candidate
                ):
                    # Preserve uncertain intervening columns separately from product names.
                    gap = [x for x, t in row if candidate["description"] < x < candidate["pack"]]
                    if len(gap) == 1:
                        candidate["unidentified"] = gap[0]
                        out["issues"].append("unidentified_column")
                if {"quantity", "description"} <= candidate.keys():
                    cols = candidate
                    if (
                        scan
                        and "gst_rate" not in cols
                        and "taxable_value" in cols
                        and "rate" in cols
                    ):
                        left = max(cols["rate"], cols.get("discount_pct", 0))
                        gaps = [
                            x
                            for x, t in row
                            if "%" in t and x > left + 28 and x < cols["taxable_value"] - 10
                        ]
                        if len(gaps) == 1:
                            cols["gst_rate"] = gaps[0]
                            inferred_tax = True
                    # Resolve stacked "Unit / Price" headings by horizontal alignment.
                    if i + 1 < len(rs) and "rate" not in cols:
                        for x, t in rs[i + 1]:
                            if norm(t) == "price" and any(
                                abs(a - x) < 8 and norm(b) in ("unit", "unt") for a, b in row
                            ):
                                cols["rate"] = x
                    if len(out["sources"]) == 1:
                        metadata(rs[:i], out)
                continue
            m = re.fullmatch(r"(.+?)\s+((?:Rs\.?\s*)?[-+\d,.]+)", s, re.IGNORECASE)
            if m:
                summary = {
                    "totaltaxablevalue": "taxable_value",
                    "subtotal": "taxable_value",
                    "taxablevalue": "taxable_value",
                    "cgst": "cgst",
                    "sgst": "sgst",
                    "igst": "igst",
                    "roundoff": "round_off",
                    "grandtotal": "grand_total",
                    "amountdue": "grand_total",
                    "netpayable": "grand_total",
                    "total": "grand_total",
                }
                label = norm(m[1])
                key = summary.get(label)
                # Long summary labels can tolerate OCR noise. Never fuzzy-match
                # short tax codes or infer an amount from the expected total.
                if scan and not key and len(label) >= 7:
                    matches = get_close_matches(
                        label, [k for k in summary if len(k) >= 7], n=2, cutoff=0.81
                    )
                    if len(matches) == 1:
                        key = summary[matches[0]]
                        out["issues"].append("verify_label_" + key)
                if key:
                    out["totals"][key] = number(m[2])
                    started = False
                    continue
            if re.match(
                r"^(amount in words|authorised|declaration|bank details)",
                s,
                re.IGNORECASE,
            ):
                break
            parsed = line(row, cols)
            numbered = re.fullmatch(r"\d+[.)]?", row[0][1]) and row[0][0] < min(cols.values()) - 9
            if len(row) >= 4 and (
                numbered
                or (
                    parsed.get("description")
                    and parsed.get("taxable_value") is not None
                    and (
                        parsed.get("quantity") is not None
                        or (scan and parsed.get("hsn") and parsed.get("rate") is not None)
                    )
                )
            ):
                out["items"].append(parsed)
                started = True
            elif started and len(row) == 1 and abs(row[0][0] - cols["description"]) < 9:
                item = out["items"][-1]
                item["description"] = (item.get("description", "") + " " + s).strip()
        if inferred_tax:
            printed = sum((out["totals"].get(k) or 0) for k in ("cgst", "sgst", "igst"))
            items = out["items"][first:]
            plausible = (
                items
                and printed > 0
                and all(
                    r.get("gst_rate") is not None
                    and 0 <= r["gst_rate"] <= 100
                    and r.get("taxable_value") is not None
                    for r in items
                )
            )
            if plausible and abs(
                sum(r["taxable_value"] * r["gst_rate"] / 100 for r in items) - printed
            ) <= D(".01") * len(items):
                out["issues"].append("verify_inferred_tax_header")
            else:
                for item in items:
                    item.pop("gst_rate", None)
                out["issues"].append("ambiguous_percentage")
        if not cols:
            out["issues"].append("unrecognized_table")
            if len(out["sources"]) == 1:
                metadata(rs, out)
    validate(out)
    return out


def validate(out):
    """Report evidence only. Never infer approval or change printed amounts."""
    issues = out["issues"]
    if "ocr" in out["sources"]:
        issues.append("verify_ocr")
    h = out["header"]
    if not h.get("invoice_number"):
        issues.append("invoice_number")
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y", "%Y-%m-%d", "%d.%m.%Y"):
        try:
            datetime.strptime(h.get("invoice_date", ""), fmt)
            break
        except ValueError:
            pass
    else:
        issues.append("invoice_date")
    for key in ("buyer", "supplier"):
        party = out["parties"].get(key, {})
        if not party.get("name"):
            issues.append(key)
        if key == "supplier" and not party.get("gstin"):
            issues.append("supplier_gstin")
    if not out["items"]:
        issues.append("no_items")
    subtotal = D(0)
    tax = D(0)
    complete = True
    for j, item in enumerate(out["items"], 1):
        if not item.get("description"):
            issues.append(f"line_{j}_description")
        if not (item.get("unit") or item.get("pack")):
            issues.append(f"line_{j}_unit")
        try:
            subtotal += item["taxable_value"]
            if item.get("gst_rate") is None:
                if out.get("document_type") != "Bill of Supply":
                    issues.append(f"line_{j}_gst_rate")
                complete = False
            else:
                tax += item["taxable_value"] * item["gst_rate"] / 100
            net = item["quantity"] * item["rate"] * (100 - item.get("discount_pct", 0)) / 100
            if abs(net - item["taxable_value"]) > D("0.005"):
                issues.append(f"line_{j}_net")
        except (TypeError, KeyError):
            issues.append(f"line_{j}_numbers")
    t = out["totals"]
    if t.get("taxable_value") != subtotal:
        issues.append("subtotal")
    try:
        payable = t["taxable_value"] + sum(
            t.get(k, 0) for k in ("cgst", "sgst", "igst", "round_off")
        )
        # Allow a paisa per line for split-tax rounding.
        if complete and abs(tax - sum(t.get(k, 0) for k in ("cgst", "sgst", "igst"))) > D(
            ".01"
        ) * len(out["items"]):
            issues.append("tax_total")
        if payable != t["grand_total"]:
            issues.append("grand_total")
    except (KeyError, TypeError):
        issues.append("missing_totals")
