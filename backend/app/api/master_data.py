import hashlib

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response
from firebase_admin import auth
from firebase_admin.exceptions import FirebaseError
from pydantic import BaseModel, ConfigDict

from app.api.deps import Cursor, Db, Limit
from app.models.common import Page
from app.models.master_data import (
    GoodsReceipt,
    GoodsReceiptCreate,
    POStatus,
    Product,
    ProductCode,
    ProductCreate,
    ProductEdit,
    ProductStatus,
    PurchaseOrder,
    PurchaseOrderCreate,
    PurchaseOrderUpdate,
    Supplier,
    SupplierCreate,
    SupplierUpdate,
)
from app.models.user import CurrentUser, Role
from app.services import firebase, limits, mailer, products
from app.services import master_data as svc
from app.services.admin_service import require_member
from app.services.auth import require_role
from app.services.company import get_company
from app.services.po_document import render_order
from app.services.revalidation import revalidate_pending_invoices

router = APIRouter()

Staff = Depends(require_role(Role.staff))
Manager = Depends(require_role(Role.manager))
Admin = Depends(require_role(Role.admin))


@router.get("/products", tags=["products"])
def list_products(db: Db, user: CurrentUser = Staff) -> list[Product]:
    return products.list_products(db, user.uid)


@router.post("/products", status_code=201, tags=["products"])
def create_product(body: ProductCreate, db: Db, user: CurrentUser = Admin) -> Product:
    return products.save_product(db, body.code, body, user.uid)


@router.put("/products/{code}", tags=["products"])
def edit_product(
    code: ProductCode, body: ProductEdit, db: Db, user: CurrentUser = Admin
) -> Product:
    return products.save_product(db, code, body, user.uid)


@router.patch("/products/{code}/status", tags=["products"])
def set_product_status(
    code: ProductCode, body: ProductStatus, db: Db, user: CurrentUser = Admin
) -> Product:
    return products.save_product(db, code, body, user.uid)


@router.post("/suppliers", response_model=Supplier, status_code=201, tags=["suppliers"])
def create_supplier(body: SupplierCreate, db: Db, _: CurrentUser = Staff) -> Supplier:
    return svc.create_supplier(db, body)


@router.put("/suppliers/{supplier_id}", response_model=Supplier, tags=["suppliers"])
def update_supplier(
    supplier_id: str, body: SupplierUpdate, db: Db, _: CurrentUser = Admin
) -> Supplier:
    return svc.update_supplier(db, supplier_id, body)


@router.get("/suppliers", response_model=Page[Supplier], tags=["suppliers"])
def list_suppliers(
    db: Db, limit: Limit = 50, cursor: Cursor = None, _: CurrentUser = Staff
) -> Page[Supplier]:
    return svc.list_suppliers(db, limit, cursor)


@router.post(
    "/purchase-orders",
    response_model=PurchaseOrder,
    status_code=201,
    tags=["purchase orders"],
)
def create_purchase_order(
    body: PurchaseOrderCreate,
    db: Db,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Staff,
) -> PurchaseOrder:

    po = svc.create_purchase_order(
        db,
        body,
        created_by=user.uid,
    )

    revalidate_pending_invoices(
        db=db,
        po_number=po.po_number,
        background=background_tasks,
    )

    return po


@router.get("/purchase-orders", response_model=Page[PurchaseOrder], tags=["purchase orders"])
def list_purchase_orders(
    db: Db,
    status: POStatus | None = None,
    limit: Limit = 50,
    cursor: Cursor = None,
    _: CurrentUser = Staff,
) -> Page[PurchaseOrder]:
    return svc.list_purchase_orders(db, limit, cursor, status)


@router.get("/purchase-orders/{po_number}", response_model=PurchaseOrder, tags=["purchase orders"])
def get_purchase_order(po_number: str, db: Db, _: CurrentUser = Staff) -> PurchaseOrder:
    po = svc.get_purchase_order(db, po_number)
    if po is None:
        raise HTTPException(status_code=404, detail=f"{po_number} not found")
    return po


@router.put(
    "/purchase-orders/{po_number}",
    response_model=PurchaseOrder,
    tags=["purchase orders"],
)
def update_purchase_order(
    po_number: str,
    body: PurchaseOrderUpdate,
    db: Db,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Manager,
) -> PurchaseOrder:

    po = svc.update_purchase_order(
        db,
        po_number,
        body,
        user.uid,
    )

    revalidate_pending_invoices(
        db=db,
        po_number=po_number,
        background=background_tasks,
    )

    return po


@router.post(
    "/goods-receipts",
    response_model=GoodsReceipt,
    status_code=201,
    tags=["goods receipts"],
)
def create_goods_receipt(
    body: GoodsReceiptCreate,
    db: Db,
    background_tasks: BackgroundTasks,
    user: CurrentUser = Staff,
) -> GoodsReceipt:

    receipt = svc.create_goods_receipt(
        db,
        body,
        received_by=user.uid,
    )

    revalidate_pending_invoices(
        db=db,
        po_number=body.po_number,
        background=background_tasks,
    )

    return receipt


@router.get("/goods-receipts", response_model=Page[GoodsReceipt], tags=["goods receipts"])
def list_goods_receipts(
    db: Db,
    po_number: str | None = None,
    limit: Limit = 50,
    cursor: Cursor = None,
    _: CurrentUser = Staff,
) -> Page[GoodsReceipt]:
    return svc.list_goods_receipts(db, limit, cursor, po_number)


class OrderEmail(BaseModel):
    to: str
    subject: str
    body: str
    version: str
    enabled: bool


class SendOrder(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: str


def _order_document(db, number):
    po = svc.get_purchase_order(db, number)
    if po is None:
        raise HTTPException(404, "Purchase order not found")
    supplier = svc.get_supplier(db, po.supplier_id)
    if supplier is None:
        raise HTTPException(404, "Supplier not found")
    try:
        creator = firebase.get_user(po.created_by)
    except auth.UserNotFoundError as exc:
        raise HTTPException(409, "The PO creator's account no longer exists.") from exc
    except FirebaseError as exc:
        raise HTTPException(503, "Could not load the buyer contact. Please retry.") from exc
    require_member(creator, db.company_id)
    company = get_company(db.client, db.company_id)
    if not company:
        raise HTTPException(
            409, "An administrator must save the company name in Settings > Company details."
        )
    if creator.disabled or not creator.email_verified or not creator.email:
        raise HTTPException(409, "The PO creator needs an active account with a verified email.")
    pdf = render_order(po, supplier, company, creator.email)
    return po, supplier, pdf, company.name, creator.email


def _email_preview(po, supplier, pdf, buyer, contact):
    ref = po.po_ref or po.po_number
    return OrderEmail(
        to=supplier.email,
        subject=f"Purchase order {po.po_number} | {buyer}",
        body=(
            f"Dear {po.supplier_name},\n\nPlease find purchase order {po.po_number} attached. "
            f"Please quote {ref} on your invoice and delivery documents.\n\n"
            "Please confirm receipt and let us know your expected delivery date."
            f"\n\nBuyer: {buyer}\nEmail: {contact}"
        ),
        enabled=mailer.get_mailer() is not None,
        version=hashlib.sha256(supplier.email.encode() + pdf).hexdigest(),
    )


@router.get(
    "/purchase-orders/{po_number}/pdf",
    tags=["purchase orders"],
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}}},
)
def download_po(po_number: str, db: Db, _: CurrentUser = Staff):
    po, _, pdf, _, _ = _order_document(db, po_number)
    return Response(
        pdf,
        media_type="application/pdf",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": f'attachment; filename="{po.po_number}.pdf"',
        },
    )


@router.get("/purchase-orders/{po_number}/email", tags=["purchase orders"])
def preview_order_email(po_number: str, db: Db, _: CurrentUser = Staff) -> OrderEmail:
    return _email_preview(*_order_document(db, po_number))


@router.post("/purchase-orders/{po_number}/email", tags=["purchase orders"], status_code=204)
def send_order_email(
    po_number: str, body: SendOrder, db: Db, user: CurrentUser = Staff
) -> Response:
    po, supplier, pdf, buyer, contact = _order_document(db, po_number)
    preview = _email_preview(po, supplier, pdf, buyer, contact)
    if body.version != preview.version:
        raise HTTPException(409, "The order, buyer or supplier changed. Reopen the email preview.")
    sender = mailer.get_mailer()
    if not sender:
        raise HTTPException(503, "Supplier email is not configured.")
    reservation = limits.supplier_send(db.client, user.uid)
    try:
        sender.send(preview.to, preview.subject, preview.body, pdf=(f"{po.po_number}.pdf", pdf))
    except mailer.MailerError as exc:
        raise HTTPException(502, str(exc)) from exc
    limits.mark_sent(reservation)
    return Response(status_code=204)
