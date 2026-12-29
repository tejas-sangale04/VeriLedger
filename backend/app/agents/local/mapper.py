"""Map positioned words into printed invoice fields without supplier-specific templates."""

import re
from datetime import datetime
from decimal import ROUND_HALF_UP
from decimal import Decimal as D


def norm(text):
    return re.sub("[^a-z]", "", re.sub(r"\((rs|inr)\)", "", text.lower()))


def aliases(**groups):
    return {norm(label): key for key, labels in groups.items() for label in labels.split("|")}


headers = aliases(
    code="Code|SKU|Part No|Item Code|Material",
    name="Description|Item|Product|Particulars|Material Name|Item Description|"
    "Description of Goods|Name of Product / Service|Product Name",
    hsn="HSN|HSN/SAC|SAC",
    qty="Qty|Quantity|Billed Qty",
    unit="Unit|UOM|Per|Units",
    price="Rate|Price|Unit Price|Basic Rate",
    discount="Disc|Discount",
    tax="GST|Tax|Tax Rate",
    amount="Amount|Value|Net Amt|Taxable|Taxable INR|Taxable Value|Line Total|Total",
)
summary = aliases(
    subtotal="Subtotal|Taxable Value|Taxable Amount",
    freight="Freight",
    cgst="CGST",
    sgst="SGST",
    igst="IGST",
    discount_amount="Discount",
    sales_tax="Total Tax|Sales Tax",
    shipping="Shipping/Handling",
    total="Balance Due|Total Amount|Grand Total|Total|Amount Due|Total Due|"
    "Net Payable|Invoice Total",
)
UNSUPPORTED = ("currency", "discount_amount", "shipping", "sales_tax")


def lines(cells):
    groups = []
    for x, y, s in sorted(cells, key=lambda c: c[1]):
        if not groups or y - groups[-1][0] > 5:
            groups.append((y, []))
        groups[-1][1].append((x, s.strip()))
    return [sorted(g) for _, g in groups]


def joined(line):
    return " ".join(t for _, t in line)


def columns(line):
    anchors = []
    i = 0
    while i < len(line):
        if not norm(line[i][1]):
            i += 1
            continue
        for n in range(min(5, len(line) - i), 0, -1):
            label = norm(joined(line[i : i + n]))
            if label in headers:
                anchors.append((line[i][0], headers[label]))
                i += n
                break
        else:
            i += 1
    return anchors


GSTIN = r"\bGSTIN\s*:?\s*([A-Z0-9]{15})\b"
DATE = (
    r"(\d{1,4}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}[- ][A-Za-z]{3,9}[- ]\d{4}"
    r"|[A-Za-z]{3,9} \d{1,2}, \d{4})"
)


def party_block(rows):
    """Restrict seller details to their own column, including when buyer comes first."""
    boundaries = {
        "bill",
        "billto",
        "shipto",
        "buyer",
        "recipient",
        "consignee",
        "ship",
        "customer",
        "invoice",
        "invoicedetails",
        "orderdetails",
        "dispatch",
    }
    for i, line in enumerate(rows):
        for j, (x, t) in enumerate(line):
            if norm(t) not in {"supplier", "seller", "vendor", "consignor", "supplierdetails"}:
                continue
            if j and x - line[j - 1][0] < 100:
                continue
            end = next((a for a, w in line[j + 1 :] if norm(w) in boundaries), float("inf"))
            inline = joined([(a, w) for a, w in line[j + 1 :] if a < end]).strip(" :")
            block = [inline] if norm(inline) not in {"", "details", "name"} else []
            for row in rows[i + 1 :]:
                part = joined([(a, w) for a, w in row if x - 6 <= a < end - 6])
                if re.match(
                    r"^(bill to|ship to|buyer|order details|invoice date|customer|consignee)\b",
                    part,
                    re.I,
                ):
                    break
                if part:
                    block.append(part)
            if block:
                return block
    return []


def metadata(rows):
    doc = {}
    if not rows:
        return doc
    block = party_block(rows)
    title = joined(rows[0])
    if block:
        doc["supplier"] = block[0]
    elif re.fullmatch(r"(?:Tax )?Invoice", title, re.I) and len(rows) > 1:
        doc["supplier"] = joined(rows[1])
    elif not re.match(r"^(?:(?:TAX|GST|SALES)\s+)?INVOICE\b", title, re.I):
        doc["supplier"] = re.split(r"\s+(?:(?:TAX|GST|SALES)\s+)?INVOICE$", title, flags=re.I)[0]
    seller = (
        " ".join(block)
        if block
        else re.split(
            r"\b(?:bill to|buyer|customer detail)\b", " ".join(map(joined, rows)), flags=re.I
        )[0]
    )
    if m := re.search(GSTIN, seller, re.I):
        doc["gstin"] = m[1]
    fields = [
        ("invoice", r"\b(?:Invoice|Bill|Document)\s*(?:Number|No\.?|Ref|#)\s*:?\s*([\w/-]+)"),
        ("invoice", r"^(?:Tax\s+)?Invoice\s+((?=[\w/-]*\d)[\w/-]+)"),
        (
            "po",
            r"\b(?:PO\s*(?:No\.?|Ref)|Order Ref|Purchase Order(?: No\.?)?|Buyer PO|PO)"
            r"(?:\s*:\s*|\s+)([\w/-]+)",
        ),
        ("date", r"\bInvoice\s+Date\s*:?\s*" + DATE),
        ("date", r"(?<!due )(?<!order )(?<!PO )\bDate\s*:\s*" + DATE),
    ]
    for i, line in enumerate(rows):
        text = joined(line)
        for key, pattern in fields:
            if m := re.search(pattern, text, re.I):
                doc.setdefault(key, m[1])
        # The value may be beneath the invoice date heading next to a due date.
        for j, (x, t) in enumerate(line):
            if norm(t) == "invoicedate" or (
                norm(t) == "date" and (not j or norm(line[j - 1][1]) == "invoice")
            ):
                left = line[j - 1][0] if j and norm(t) == "date" else x
                value = joined(line[j + 1 :]).lstrip(" :")
                if not re.match(DATE, value) and i + 1 < len(rows):
                    right = line[j + 1][0] if j + 1 < len(line) else float("inf")
                    value = joined([(a, w) for a, w in rows[i + 1] if left - 6 <= a < right - 6])
                if m := re.match(DATE, value):
                    doc.setdefault("date", m[1])
    for fmt in (
        "%d/%m/%Y",
        "%d-%m-%Y",
        "%Y-%m-%d",
        "%d.%m.%Y",
        "%d %b %Y",
        "%d %B %Y",
        "%d-%b-%Y",
        "%d-%B-%Y",
        "%B %d, %Y",
    ):
        try:
            doc["date"] = datetime.strptime(doc.get("date", ""), fmt).date().isoformat()
            break
        except ValueError:
            pass
    return doc


def amount_text(text):
    return re.sub(r"^(?:EUR|USD|GBP|INR|[$€£₹])\s*", "", text, flags=re.I).replace(",", "")


def summary_key(line):
    """Match totals from the right so the left side can contain payment notes."""
    if len(line) < 2 or not re.fullmatch(r"\d+(?:\.\d+)?", amount_text(line[-1][1])):
        return None
    label = line[:-1]
    if len(line) == 3 and norm(line[0][1]) == "total" and re.fullmatch(r"[\d,.]+", line[1][1]):
        return "subtotal"
    while label and re.fullmatch(
        r"[$€£₹]|\(?[\d.]+%\)?|\(?(?:INR|Rs\.?|EUR|USD|GBP)\)?", label[-1][1], re.I
    ):
        label = label[:-1]
    for start in range(max(0, len(label) - 4), len(label)):
        if key := summary.get(norm(joined(label[start:]))):
            return key
    return None


def extract(cells):
    rows = lines(cells)
    doc = {"items": []}
    if foreign := re.search(r"\b(?:EUR|USD|GBP)\b|[$€£]", " ".join(map(joined, rows)), re.I):
        doc["currency"] = foreign[0].upper()
    cols = []
    done = False
    for i, line in enumerate(rows):
        if not cols:
            c = columns(line)
            fields = {key for _, key in c}
            if {"name", "amount"} <= fields and (len(fields) >= 3 or len(line) == 2):
                doc.update(metadata(rows[:i]))
                cols = c
                numbered = line[0][1] == "#" or norm(line[0][1]) in {
                    "s",
                    "sno",
                    "sr",
                    "srno",
                    "slno",
                }
            continue
        if key := summary_key(line):
            done = True
            doc[key] = amount_text(line[-1][1])
            if key == "total":
                break
            continue
        if re.match(
            r"^(payment details|bank details|amount in words|terms and conditions)\b",
            joined(line),
            re.I,
        ):
            done = True
        if done:
            continue
        if (
            len(line) == 1
            and doc["items"]
            and cols[0][1] == "name"
            and line[0][0] < cols[1][0] - 16
        ):
            doc["items"][-1]["name"] += " " + line[0][1]
        if len(line) < 2:
            continue
        if numbered and line[0][1].isdigit():
            line = line[1:]
        r = {}
        for x, t in line:
            if t in {"$", "€", "£", "₹", "INR", "Rs."}:
                continue
            k = next((k for a, k in reversed(cols) if a <= x + 16), cols[0][1])
            r[k] = (r.get(k, "") + " " + t).strip()
        for k in ("qty", "price", "discount", "tax", "amount"):
            if k in r:
                r[k] = r[k].replace(",", "").strip("%")
        if "qty" in r and "unit" not in r:
            if pair := re.fullmatch(r"([\d.]+)\s*([a-zA-Z]+)", r["qty"]):
                r["qty"], r["unit"] = pair.groups()
        if r.get("name") and "amount" in r:
            doc["items"].append(r)
        elif r and not all(v == "-" for v in r.values()):
            doc["ambiguous_rows"] = True
    return doc


def money(d):
    return d.quantize(D(".01"), rounding=ROUND_HALF_UP)


def reconciles(doc):
    try:
        if "ambiguous_rows" in doc or any(k in doc for k in UNSUPPORTED):
            return False
        sub = tax = D(0)
        integrated = D(doc.get("igst", "0"))
        split = D(doc.get("cgst", "0")) or D(doc.get("sgst", "0"))
        if integrated and split:
            return False
        for r in doc["items"]:
            val = money(D(r["qty"]) * D(r["price"]) * (100 - D(r.get("discount", "0"))) / 100)
            if val != D(r["amount"]):
                return False
            sub += val
            if "tax" not in r and not (integrated or split):
                continue
            tax += val * D(r["tax"]) / 100
        keys = ["igst"] if "igst" in doc and not split else ["cgst", "sgst"]
        each = money(tax / len(keys))
        return (
            bool(doc["items"])
            and sub == D(doc["subtotal"])
            and all(D(doc[k]) == each for k in keys)
            and sub + each * len(keys) + D(doc.get("freight", "0")) == D(doc["total"])
        )
    except (KeyError, ArithmeticError, ValueError):
        return False


def map_invoice(cells):
    original = extract(cells)
    result = dict(result=original, reconciles=reconciles(original), inferred_tax_header=False)
    if result["reconciles"]:
        return result
    groups = lines(cells)
    for i, line in enumerate(groups):
        anchors = columns(line)
        if len(anchors) != 8 or "tax" in dict(anchors).values():
            continue
        # Require exactly one unlabelled numeric column, consistent across rows.
        rows = groups[i + 1 : i + 1 + len(original["items"])]
        if len(rows) < 2:
            continue
        candidates = []
        for row in rows:
            extra = [
                x
                for x, t in row
                if re.fullmatch(r"\d{1,2}(?:\.\d+)?", t)
                and all(abs(x - a) > 12 for a, k in anchors)
            ]
            if len(extra) != 1:
                break
            candidates.extend(extra)
        if len(candidates) != len(rows) or max(candidates) - min(candidates) > 5:
            continue
        x = sum(candidates) / len(candidates)
        groups[i] = [(a, t) for a, t in line if abs(a - x) > 8] + [(x, "GST")]
        trial = extract([(a, j * 20, t) for j, g in enumerate(groups) for a, t in g])
        if reconciles(trial):
            return dict(result=trial, reconciles=True, inferred_tax_header=True)
    return result
