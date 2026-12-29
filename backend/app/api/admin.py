from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from firebase_admin import auth
from pydantic import BaseModel, EmailStr

from app.api.deps import RootDb
from app.services import invitations
from app.services.admin_service import (
    assign_role,
    list_users,
    update_user_status,
)
from app.services.tenancy import company_id

router = APIRouter(
    prefix="/admin",
    tags=["Admin"],
)


class RoleRequest(BaseModel):
    role: Literal["staff", "manager"]


class StatusRequest(BaseModel):
    disabled: bool


def require_admin(
    authorization: Annotated[str | None, Header()] = None,
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
        )

    token = authorization.split(" ", 1)[1]

    try:
        decoded_token = auth.verify_id_token(
            token,
            check_revoked=True,
        )

        user = auth.get_user(decoded_token["uid"])

    except (
        auth.InvalidIdTokenError,
        auth.ExpiredIdTokenError,
        auth.RevokedIdTokenError,
        auth.UserDisabledError,
        auth.UserNotFoundError,
    ) as err:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired authentication token",
        ) from err

    claims = user.custom_claims or {}

    if (
        user.disabled
        or not user.email_verified
        or decoded_token.get("role") != "admin"
        or claims.get("role") != "admin"
    ):
        raise HTTPException(
            status_code=403,
            detail="Administrator access required",
        )

    return {"uid": user.uid, "company_id": company_id(user.uid, claims)}


AdminUser = Annotated[dict, Depends(require_admin)]


class Invitation(RoleRequest):
    email: EmailStr


@router.get("/invitations")
def pending_invitations(admin: AdminUser, db: RootDb):
    return invitations.pending(db, admin["company_id"])


@router.post("/invitations", status_code=204)
def invite_member(body: Invitation, admin: AdminUser, db: RootDb):
    email = str(body.email).lower()
    try:
        existing = auth.get_user_by_email(email)
    except auth.UserNotFoundError:
        existing = None
    if existing and (existing.email_verified or existing.disabled or existing.custom_claims):
        raise HTTPException(409, "Use an email that does not already have a VeriLedger account.")
    invitations.invite(db, admin, email, body.role)


@router.delete("/invitations/{invitation_id}", status_code=204)
def cancel_invitation(invitation_id: str, admin: AdminUser, db: RootDb):
    invitations.revoke(db, admin["company_id"], invitation_id)


@router.get("/users")
def get_users(admin: AdminUser):
    return {"users": list_users(admin["company_id"])}


@router.patch("/users/{uid}/role")
def change_role(
    uid: str,
    request: RoleRequest,
    admin: AdminUser,
):
    if uid == admin["uid"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot modify your own role",
        )

    try:
        user = assign_role(uid, request.role, admin["company_id"])

        return {
            "message": "Role assigned successfully",
            "user": user,
        }

    except auth.UserNotFoundError as err:
        raise HTTPException(
            status_code=404,
            detail="User not found",
        ) from err

    except ValueError as err:
        raise HTTPException(
            status_code=400,
            detail=str(err),
        ) from err


@router.patch("/users/{uid}/status")
def change_status(
    uid: str,
    request: StatusRequest,
    admin: AdminUser,
):
    if uid == admin["uid"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot modify your own account status",
        )

    try:
        user = update_user_status(uid, request.disabled, admin["company_id"])

        return {
            "message": "Account status updated successfully",
            "user": user,
        }

    except auth.UserNotFoundError as err:
        raise HTTPException(
            status_code=404,
            detail="User not found",
        ) from err

    except ValueError as err:
        raise HTTPException(
            status_code=400,
            detail=str(err),
        ) from err
