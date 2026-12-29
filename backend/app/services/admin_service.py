from fastapi import HTTPException
from firebase_admin import auth

from app.services.tenancy import company_id

VALID_ROLES = {"staff", "manager", "admin"}


def serialize_user(user):
    claims = user.custom_claims or {}

    return {
        "uid": user.uid,
        "email": user.email,
        "name": user.display_name or "",
        "role": claims.get("role"),
        "email_verified": user.email_verified,
        "disabled": user.disabled,
        "created_at": user.user_metadata.creation_timestamp,
        "last_login": user.user_metadata.last_sign_in_timestamp,
    }


def require_member(user, workspace: str):
    if company_id(user.uid, user.custom_claims) != workspace:
        raise HTTPException(404, "User not found")


def list_users(workspace: str):
    users = []

    for user in auth.list_users().iterate_all():
        if company_id(user.uid, user.custom_claims) == workspace:
            users.append(serialize_user(user))

    return users


def assign_role(uid: str, role: str, workspace: str):
    if role not in {"staff", "manager"}:
        raise ValueError("Invalid role")

    user = auth.get_user(uid)
    require_member(user, workspace)

    if user.disabled:
        raise ValueError("User account is disabled")

    if not user.email_verified:
        raise ValueError("User email is not verified")

    claims = dict(user.custom_claims or {})

    if claims.get("role") == "admin":
        raise ValueError("Cannot modify an administrator")

    claims["role"] = role

    auth.set_custom_user_claims(uid, claims)

    auth.revoke_refresh_tokens(uid)

    return serialize_user(auth.get_user(uid))


def update_user_status(uid: str, disabled: bool, workspace: str):
    user = auth.get_user(uid)
    require_member(user, workspace)

    claims = user.custom_claims or {}

    if claims.get("role") == "admin":
        raise ValueError("Cannot disable an administrator")

    auth.update_user(uid, disabled=disabled)

    if disabled:
        auth.revoke_refresh_tokens(uid)

    return serialize_user(auth.get_user(uid))
