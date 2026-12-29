"""Company product master and immutable purchasing snapshots."""

from datetime import UTC, datetime
from decimal import Decimal

from fastapi import HTTPException
from google.cloud import firestore

from app.models.master_data import POItemCreate, Product, ProductCreate, ProductEdit, ProductStatus
from app.services.tenancy import CompanyDB


def account_industry(db: CompanyDB, tx=None):
    profile = (
        db.client.collection("user_preferences")
        .document(db.company_id)
        .get(transaction=tx)
        .to_dict()
    )
    return (profile or {}).get("industry")


def list_products(db: CompanyDB, uid: str) -> list[Product]:
    industry = account_industry(db)
    if not industry:
        return []
    query = db.collection("products").where(
        filter=firestore.FieldFilter("industry", "==", industry)
    )
    return sorted((Product(**snap.to_dict()) for snap in query.stream()), key=lambda p: p.code)


def save_product(
    db: CompanyDB, code: str, data: ProductCreate | ProductEdit | ProductStatus, uid: str
) -> Product:
    ref = db.collection("products").document(code)

    @firestore.transactional
    def run(tx):
        industry = account_industry(db, tx)
        if not industry or (
            isinstance(data, ProductCreate | ProductEdit) and data.industry != industry
        ):
            raise HTTPException(403, "Use your signup industry.")
        current = ref.get(transaction=tx).to_dict()
        if current and current["industry"] != industry:
            raise HTTPException(
                409 if isinstance(data, ProductCreate) else 404, "Product code unavailable."
            )
        now = datetime.now(UTC)
        if isinstance(data, ProductCreate):
            if current:
                raise HTTPException(409, "This product code is already in use.")
            current = {"code": code, "active": True, "revision": 0}
        else:
            if not current:
                raise HTTPException(404, "Product not found.")
            if current["revision"] != data.revision:
                raise HTTPException(409, "This product changed. Reload before saving.")
        if isinstance(data, ProductStatus):
            current["active"] = data.active
        else:
            current.update(data.model_dump())
            current["verified_by"] = uid if data.verified else None
            current["verified_at"] = now if data.verified else None
        current.update(updated_at=now, updated_by=uid, revision=current["revision"] + 1)
        product = Product(**current)
        tx.set(ref, product.model_dump(mode="json"))
        return product

    return run(db.transaction())


def order_lines(
    db, tx, uid: str, items: list[POItemCreate], previous: dict | None = None
) -> list[dict]:
    """Read the catalogue inside the PO transaction, before the counter is written."""
    previous = previous or {}
    prior = previous.get("items", [])
    result = []
    products = {}
    industry = account_industry(db, tx) if any(item.product_code for item in items) else None
    for i, item in enumerate(items):
        line_id = str(i + 1)
        old = prior[i] if i < len(prior) else {}
        line = item.model_dump(mode="json", exclude_none=True)
        line["line_id"] = line_id
        code = item.product_code
        if old.get("product_code") and Decimal(previous.get("received", {}).get(line_id, "0")) > 0:
            if (old["product_code"], old.get("product_revision")) != (code, item.product_revision):
                raise HTTPException(409, f"Cannot replace a received product on line {line_id}.")
        if not code:
            line.pop("product_revision", None)
            result.append(line)
            continue
        if code == old.get("product_code") and item.product_revision == old.get("product_revision"):
            # A price or quantity edit must not reprice GST on an existing order.
            snapshot = old
        else:
            if code not in products:
                products[code] = (
                    db.collection("products").document(code).get(transaction=tx).to_dict()
                )
            product = products[code]
            if (
                not product
                or product["industry"] != industry
                or not product["active"]
                or not product["verified"]
            ):
                raise HTTPException(
                    409, f"Product on line {line_id} must be active and verified before ordering."
                )
            if item.product_revision != product["revision"]:
                raise HTTPException(
                    409, f"Product on line {line_id} changed. Reload and select the product again."
                )
            snapshot = {
                **product,
                "tax_source": product["source"],
                "tax_verified_at": product["verified_at"],
                "tax_verified_by": product["verified_by"],
            }
        if (
            item.name != snapshot["name"]
            or item.unit != snapshot["unit"]
            or item.tax_rate != Decimal(snapshot["tax_rate"])
        ):
            raise HTTPException(409, f"Line {line_id} does not match the saved product details.")
        for key in ("hsn", "tax_source", "tax_verified_at", "tax_verified_by"):
            line[key] = snapshot[key]
        result.append(line)
    return result
