"""Supplier-facing orders. Use the same paise totals as the purchase order screen."""

from datetime import timedelta, timezone
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

import reportlab
from reportlab.lib.colors import HexColor, white
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.core.config import get_settings
from app.models.master_data import CompanyProfile, PurchaseOrder, Supplier
from app.pipeline.money import qty_text, rupees

fonts = Path(reportlab.__file__).parent / "fonts"
for name, file in (("Vera", "Vera.ttf"), ("VeraBold", "VeraBd.ttf")):
    pdfmetrics.registerFont(TTFont(name, str(fonts / file)))

ink = HexColor("#113c48")
teal = HexColor("#096367")
mist = HexColor("#e4eeed")
muted = HexColor("#47636c")
width = A4[0] - 84


def text(value, size=9, *, bold=False, color=ink, right=False):
    return Paragraph(
        escape(str(value)),
        ParagraphStyle(
            "po",
            fontName="VeraBold" if bold else "Vera",
            fontSize=size,
            leading=size * 1.45,
            textColor=color,
            alignment=TA_RIGHT if right else 0,
        ),
    )


def amount(paise: int) -> str:
    return rupees(paise).removeprefix("Rs ")


def render_order(
    po: PurchaseOrder,
    supplier: Supplier,
    company: CompanyProfile,
    buyer_email: str,
) -> bytes:
    settings = get_settings()
    ref = po.po_ref or po.po_number
    out = BytesIO()
    doc = SimpleDocTemplate(
        out,
        pagesize=A4,
        leftMargin=36,
        rightMargin=36,
        topMargin=80,
        bottomMargin=57,
        invariant=1,
        title=f"Purchase order {po.po_number}",
        author="VeriLedger",
    )

    def page(canvas, document):
        canvas.saveState()
        canvas.setFillColor(teal)
        canvas.rect(42, A4[1] - 55, 22, 22, fill=1, stroke=0)
        canvas.setStrokeColor(white)
        canvas.setLineWidth(2)
        canvas.line(47, 799, 52, 794)
        canvas.line(52, 794, 60, 805)
        canvas.setFont("VeraBold", 14)
        canvas.drawString(72, 793, "VeriLedger")
        canvas.setFont("VeraBold", 10)
        canvas.drawRightString(A4[0] - 42, 794, po.po_number)
        canvas.setLineWidth(1)
        canvas.setStrokeColor(mist)
        canvas.line(42, 774, A4[0] - 42, 774)
        canvas.line(42, 48, A4[0] - 42, 48)
        canvas.setFillColor(muted)
        canvas.setFont("Vera", 8)
        canvas.drawString(42, 31, "Purchase order   /   All amounts in INR")
        canvas.drawRightString(A4[0] - 42, 31, f"Page {document.page}")
        canvas.restoreState()

    issued = po.created_at.astimezone(timezone(timedelta(hours=5, minutes=30))).strftime("%d %b %Y")
    story = [
        text("Purchase order", 23, bold=True),
        text(f"{po.po_number}   /   Issued {issued}", color=muted),
        Spacer(1, 19),
    ]
    vendor = [
        text("SUPPLIER", 8, bold=True, color=teal),
        Spacer(1, 4),
        text(po.supplier_name, 11, bold=True),
        text(supplier.email),
    ]
    if supplier.gstin:
        vendor.append(text(f"GSTIN  {supplier.gstin}"))
    buyer = [
        text("BUYER", 8, bold=True, color=teal),
        Spacer(1, 4),
        text(company.name, 11, bold=True),
        text(buyer_email),
    ]
    if company.gstin:
        buyer.append(text(f"GSTIN  {company.gstin}"))
    if company.address:
        buyer.append(text(", ".join(company.address.splitlines())))
    if settings.po_delivery_address:
        buyer.append(text("Deliver to " + settings.po_delivery_address))
    story.extend(
        [
            Table(
                [[vendor, buyer]],
                colWidths=[width / 2] * 2,
                style=TableStyle(
                    [("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]
                ),
            ),
            Spacer(1, 16),
            Table(
                [
                    [
                        text(
                            "Please quote " + ref + " on your invoice and delivery documents.",
                            10,
                            bold=True,
                            color=teal,
                        )
                    ]
                ],
                colWidths=[width],
                style=TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), mist),
                        ("TOPPADDING", (0, 0), (-1, -1), 10),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
                    ]
                ),
            ),
            Spacer(1, 18),
        ]
    )

    rows = [
        [
            text(label, 8, bold=True, color=white, right=i >= 2)
            for i, label in enumerate(
                ["#", "Description", "Qty / unit", "Unit price", "GST", "Incl. GST"]
            )
        ]
    ]
    for line in po.items:
        values = [
            line.line_id,
            f"{line.name} (HSN {line.hsn})" if line.hsn else line.name,
            f"{qty_text(line.qty)} {line.unit}",
            amount(line.unit_price_paise),
            qty_text(line.tax_rate) + "%",
            amount(line.line_total_paise + line.tax_paise),
        ]
        rows.append([text(v, 8.5, right=i >= 2) for i, v in enumerate(values)])
    story.append(
        Table(
            rows,
            repeatRows=1,
            colWidths=[32, width - 32 - 83 - 83 - 49 - 94, 83, 83, 49, 94],
            style=TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), teal),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 8),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                    ("LINEBELOW", (0, 1), (-1, -1), 0.5, mist),
                ]
            ),
        )
    )
    totals = [
        [text(label, 10, bold=last), text(amount(value), 10, bold=last, right=True)]
        for label, value, last in [
            ("Subtotal", po.subtotal_paise, False),
            ("GST", po.tax_paise, False),
            ("Total (INR)", po.total_paise, True),
        ]
    ]
    story.append(
        KeepTogether(
            [
                Spacer(1, 12),
                Table(
                    totals,
                    colWidths=[107, 120],
                    hAlign="RIGHT",
                    style=TableStyle(
                        [
                            ("BACKGROUND", (0, 2), (-1, 2), mist),
                            ("TOPPADDING", (0, 0), (-1, -1), 6),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                        ]
                    ),
                ),
            ]
        )
    )
    doc.build(story, onFirstPage=page, onLaterPages=page)
    return out.getvalue()
