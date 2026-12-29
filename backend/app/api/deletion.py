"""Manual account deletion requests. These endpoints never delete business records."""

from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import RootDb
from app.api.users import require_upload_admin
from app.models.user import CurrentUser, Role
from app.services.auth import require_role
from app.services.firestore import run_transaction

router = APIRouter(tags=["Account privacy"])
Staff = Depends(require_role(Role.staff))


class RequestDeletion(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    scope: Literal["account", "account_and_uploads"]
    confirmation: Literal["DELETE"]


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    status: Literal["reviewing", "closed"]
    note: str = Field(default="", max_length=400)


def collection(db):
    return db.collection("account_deletion_requests")


def public(doc):
    return {k: doc[k] for k in ("request_id", "scope", "status", "requested_at", "note")}


@router.get("/me/deletion-request")
def mine(db: RootDb, response: Response, user: CurrentUser = Staff):
    response.headers["Cache-Control"] = "private, no-store"
    doc = collection(db).document(user.uid).get().to_dict()
    return {"request": public(doc) if doc else None}


@router.post("/me/deletion-request", status_code=201)
def submit(body: RequestDeletion, db: RootDb, user: CurrentUser = Staff):
    ref = collection(db).document(user.uid)

    @firestore.transactional
    def create(tx):
        previous = ref.get(transaction=tx).to_dict()
        if previous and previous["status"] in ("pending", "reviewing"):
            raise HTTPException(409, "You already have an open deletion request.")
        tx.set(
            ref,
            {
                "request_id": uuid4().hex,
                "scope": body.scope,
                "status": "pending",
                "requested_at": firestore.SERVER_TIMESTAMP,
                "email": user.email,
                "company_id": user.company_id or user.uid,
                "note": "",
            },
        )

    run_transaction(db, create)
    return {"status": "pending"}


@router.delete("/me/deletion-request/{request_id}", status_code=204)
def withdraw(request_id: str, db: RootDb, user: CurrentUser = Staff):
    ref = collection(db).document(user.uid)

    @firestore.transactional
    def cancel(tx):
        doc = ref.get(transaction=tx).to_dict()
        if not doc or doc["request_id"] != request_id or doc["status"] != "pending":
            raise HTTPException(409, "Only a current pending request can be withdrawn.")
        tx.update(ref, {"status": "withdrawn", "updated_at": firestore.SERVER_TIMESTAMP})

    run_transaction(db, cancel)


@router.get("/platform/deletion-requests")
def queue(db: RootDb, response: Response, user: CurrentUser = Staff):
    require_upload_admin(user)
    response.headers["Cache-Control"] = "private, no-store"
    query = collection(db).where(filter=FieldFilter("status", "in", ["pending", "reviewing"]))
    return sorted(
        [dict(public(s.to_dict()), uid=s.id, email=s.get("email")) for s in query.stream()],
        key=lambda row: row["requested_at"],
    )


@router.put("/platform/deletion-requests/{uid}")
def review(uid: str, body: Review, db: RootDb, user: CurrentUser = Staff):
    require_upload_admin(user)
    ref = collection(db).document(uid)
    if body.status == "closed" and not body.note.strip():
        raise HTTPException(422, "Explain the result to the requester before closing.")

    @firestore.transactional
    def update(tx):
        doc = ref.get(transaction=tx).to_dict()
        expected = "pending" if body.status == "reviewing" else "reviewing"
        if not doc or doc["request_id"] != body.request_id or doc["status"] != expected:
            raise HTTPException(409, "Request changed. Refresh the queue.")
        tx.update(
            ref,
            {
                "status": body.status,
                "note": body.note.strip(),
                "reviewer": user.uid,
                "updated_at": firestore.SERVER_TIMESTAMP,
            },
        )

    run_transaction(db, update)
    return {"status": body.status}
