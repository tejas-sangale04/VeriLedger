import re
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Annotated
from uuid import uuid4

from pydantic import BaseModel, EmailStr, Field, StringConstraints, field_validator, model_validator

from app.models.user import Industry

# Quantities and tax rates are Decimals (sent as strings in JSON) so no float rounding creeps in.
# Money is always integer paise (Rs 60.00 = 6000).
Quantity = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=3)]
TaxRate = Annotated[Decimal, Field(ge=0, le=28, max_digits=5, decimal_places=2)]
Paise = Annotated[int, Field(ge=0)]
NonEmpty = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]

# 15-character Indian GST identification number.
GSTIN_PATTERN = r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"


class SupplierCreate(BaseModel):
    name: NonEmpty
    email: EmailStr
    gstin: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True)] | None = None

    @field_validator("gstin")
    @classmethod
    def _gstin(cls, value: str | None) -> str | None:
        if value in (None, ""):
            return None
        if not re.fullmatch(GSTIN_PATTERN, value):
            raise ValueError("GSTIN must be 15 characters, e.g. 27ABCDE1234F1Z5")
        return value


CompanyName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=120,
        pattern=r"^[^\x00-\x1f\x7f\u2028\u2029]+$",
    ),
]


class CompanyProfile(BaseModel):
    name: CompanyName
    gstin: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True)] | None = None
    address: (
        Annotated[
            str,
            StringConstraints(
                strip_whitespace=True,
                max_length=400,
                pattern=r"^[^\x00-\x09\x0b\x0c\x0e-\x1f\x7f]*$",
            ),
        ]
        | None
    ) = None
    _gstin = field_validator("gstin")(SupplierCreate._gstin.__func__)


class SupplierUpdate(BaseModel):
    """What can change after a supplier is saved. The name stays, because invoices and POs
    refer to it."""

    email: EmailStr
    gstin: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True)] | None = None

    _gstin = field_validator("gstin")(SupplierCreate._gstin.__func__)  # same rule as on create


class Supplier(BaseModel):
    supplier_id: str
    name: str
    normalized_name: str
    email: str
    gstin: str | None = None
    created_at: datetime


class POStatus(StrEnum):
    open = "open"
    partially_billed = "partially_billed"
    fully_billed = "fully_billed"
    closed = "closed"


PORef = Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] | None


ProductCode = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, max_length=40, pattern=r"^[a-zA-Z0-9][a-zA-Z0-9._-]*$", to_upper=True
    ),
]
HSN = Annotated[
    str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9]{4}(?:[0-9]{2}){0,2}$")
]


class ProductInput(BaseModel):
    name: NonEmpty
    industry: Industry
    unit: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
    hsn: HSN
    tax_rate: TaxRate | None = None
    verified: bool = False
    source: NonEmpty | None = None

    @model_validator(mode="after")
    def check_verified(self):
        if self.verified and (self.tax_rate is None or not self.source):
            raise ValueError("A verified rate requires an explicit GST rate and source")
        return self


class ProductCreate(ProductInput):
    code: ProductCode = Field(default_factory=lambda: uuid4().hex.upper())


class Product(ProductInput):
    code: ProductCode
    active: bool
    verified_by: str | None
    verified_at: datetime | None
    updated_at: datetime
    updated_by: str
    revision: int


class ProductEdit(ProductInput):
    revision: int


class ProductStatus(BaseModel):
    active: bool
    revision: int


class POItemCreate(BaseModel):
    product_code: ProductCode | None = None
    product_revision: int | None = None
    name: NonEmpty
    qty: Quantity
    unit: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
    unit_price_paise: Paise
    tax_rate: TaxRate = Decimal("0")


class POItem(POItemCreate):
    hsn: HSN | None = None
    tax_verified_by: str | None = None
    tax_verified_at: datetime | None = None
    tax_source: str | None = None
    line_id: str


class PurchaseOrderCreate(BaseModel):
    supplier_id: str
    # The PO number as it will be printed on the supplier's invoice, when it isn't the one the
    # app assigns (PO-1, PO-2, ...). An invoice quoting it is matched to this PO.
    po_ref: PORef = None
    items: list[POItemCreate] = Field(min_length=1, max_length=100)


class PurchaseOrderUpdate(BaseModel):
    """The new lines of a PO. The supplier cannot be changed. Lines keep their position, so
    line 1 stays line 1."""

    po_ref: PORef = None
    items: list[POItemCreate] = Field(min_length=1, max_length=100)


class POLineView(POItem):
    """A PO line together with how much of it has been delivered and billed so far."""

    qty_received: Decimal = Decimal("0")
    qty_billed: Decimal = Decimal("0")  # on invoices posted to the ledger
    line_total_paise: int
    tax_paise: int


class PurchaseOrder(BaseModel):
    po_number: str
    po_ref: str | None = None
    supplier_id: str
    supplier_name: str
    status: POStatus
    items: list[POLineView]
    subtotal_paise: int
    tax_paise: int
    total_paise: int
    created_by: str
    created_at: datetime


class GRItemCreate(BaseModel):
    line_id: str
    qty_received: Quantity


class GoodsReceiptCreate(BaseModel):
    po_number: str
    received_on: date
    items: list[GRItemCreate] = Field(min_length=1, max_length=100)
    notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] = ""


class GoodsReceipt(BaseModel):
    gr_id: str
    po_number: str
    items: list[GRItemCreate]
    received_by: str
    received_on: date
    notes: str = ""
    created_at: datetime
