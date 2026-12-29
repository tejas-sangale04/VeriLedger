from fastapi import APIRouter, Depends, HTTPException, Response
from firebase_admin import auth
from google.api_core.exceptions import AlreadyExists
from pydantic import BaseModel, EmailStr, Field

from app.api.deps import RootDb
from app.models.master_data import CompanyProfile
from app.models.user import CurrentUser, IndustryPreference, Role, SetRoleRequest, UserOut
from app.services import firebase, platform_usage, upload_quota
from app.services.admin_service import require_member
from app.services.auth import get_current_user, require_role
from app.services.company import get_company, save_company

router = APIRouter(tags=["users"])


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser = Depends(get_current_user)) -> UserOut:
    return UserOut(uid=user.uid, email=user.email, role=user.role)


Staff = Depends(require_role(Role.staff))


@router.get("/me/policy-acceptance")
def policy_acceptance(db: RootDb, response: Response, user: CurrentUser = Staff):
    response.headers["Cache-Control"] = "private, no-store"
    record = db.collection("policy_acceptances").document(user.uid).get().to_dict() or {}
    return {"version": record.get("version")}


@router.get("/me/upload-quota")
def my_upload_quota(db: RootDb, user: CurrentUser = Staff):
    return {**upload_quota.read(db, user.uid), "can_manage": upload_quota.is_upload_admin(user)}


class QuotaTarget(BaseModel):
    email: EmailStr


class QuotaIncrease(QuotaTarget):
    limit: int = Field(strict=True, ge=3, le=1000000)


def require_upload_admin(user: CurrentUser):
    if not upload_quota.is_upload_admin(user):
        raise HTTPException(403, "Upload administrator access required.")


@router.get("/platform")
def platform_status(db: RootDb, response: Response, user: CurrentUser = Staff):
    require_upload_admin(user)
    response.headers["Cache-Control"] = "private, no-store"
    return platform_usage.snapshot(db)


@router.put("/platform")
def platform_controls(
    body: platform_usage.Controls, db: RootDb, response: Response, user: CurrentUser = Staff
):
    require_upload_admin(user)
    platform_usage.save(db, body, user.uid)
    return platform_status(db, response, user)


@router.get("/analytics/registrations")
def registrations(response: Response, user: CurrentUser = Staff):
    require_upload_admin(user)
    emails, companies = set(), set()
    for account in auth.list_users().iterate_all():
        if account.email and account.email_verified:
            emails.add(account.email.strip().casefold())
            companies.add((account.custom_claims or {}).get("company_id") or account.uid)
    response.headers["Cache-Control"] = "private, no-store"
    return {"companies": len(companies), "registered_emails": len(emails), "emails": sorted(emails)}


def quota_target(user, email):
    require_upload_admin(user)
    try:
        return auth.get_user_by_email(str(email).strip().lower()).uid
    except auth.UserNotFoundError as exc:
        raise HTTPException(404, "Account not found.") from exc


@router.post("/upload-limits/lookup")
def lookup_limit(body: QuotaTarget, db: RootDb, user: CurrentUser = Staff):
    return upload_quota.read(db, quota_target(user, body.email))


@router.put("/upload-limits")
def raise_limit(body: QuotaIncrease, db: RootDb, user: CurrentUser = Staff):
    return upload_quota.increase(db, quota_target(user, body.email), body.limit, user.uid)


def require_company_editor(user: CurrentUser):
    if user.company_id != user.uid and user.role != Role.admin:
        raise HTTPException(403, "Only a company administrator can change company settings.")


@router.get("/me/company")
def company(db: RootDb, user: CurrentUser = Staff) -> CompanyProfile | None:
    return get_company(db, user.company_id or user.uid)


@router.put("/me/company")
def update_company(body: CompanyProfile, db: RootDb, user: CurrentUser = Staff) -> CompanyProfile:
    require_company_editor(user)
    save_company(db, user.company_id or user.uid, body)
    return body


@router.get("/me/industry")
def industry_preference(db: RootDb, user: CurrentUser = Staff) -> IndustryPreference | None:
    data = (
        db.collection("user_preferences").document(user.company_id or user.uid).get().to_dict()
        or {}
    )
    return IndustryPreference(industry=data["industry"]) if data.get("industry") else None


@router.put("/me/industry")
def save_industry(
    body: IndustryPreference, db: RootDb, user: CurrentUser = Staff
) -> IndustryPreference:
    require_company_editor(user)
    # Legacy accounts can choose once. Never overwrite an existing signup industry.
    try:
        db.collection("user_preferences").document(user.company_id or user.uid).create(
            body.model_dump(mode="json")
        )
    except AlreadyExists as exc:
        raise HTTPException(409, "Your signup industry is already set.") from exc
    return body


@router.put("/users/{uid}/role", response_model=UserOut)
def set_user_role(
    uid: str,
    body: SetRoleRequest,
    admin: CurrentUser = Depends(require_role(Role.admin)),
) -> UserOut:
    """Admin only. The user must sign in again (or refresh their token) to pick up the new role."""
    try:
        record = firebase.get_user(uid)
    except auth.UserNotFoundError as exc:
        raise HTTPException(status_code=404, detail="User not found") from exc
    require_member(record, admin.company_id or admin.uid)
    if (
        uid == admin.uid
        or body.role == Role.admin
        or (record.custom_claims or {}).get("role") == "admin"
    ):
        raise HTTPException(403, "Only staff and manager roles may be assigned to employees.")
    firebase.set_role_claim(uid, body.role.value)
    return UserOut(uid=uid, email=record.email, role=body.role)
