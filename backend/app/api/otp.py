import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException, Request
from firebase_admin import auth
from google.cloud import firestore
from pydantic import BaseModel, EmailStr, Field, SecretStr

from app.api.deps import RootDb
from app.models.master_data import CompanyName
from app.models.user import Industry
from app.services import captcha, invitations, limits, platform_usage
from app.services.otp_service import OTPError, OTPRateLimitError, create_otp, verify_otp

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/otp", tags=["OTP Authentication"])


class SendOTPRequest(BaseModel):
    captcha_token: str = Field(default="", max_length=2048)
    email: EmailStr

    purpose: Literal["signup", "forgot-password"]


class VerifySignupRequest(BaseModel):
    accepted_policy: Literal["beta-v1"]
    company_name: CompanyName | None = None
    invitation_code: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{32}$")
    industry: Industry | None = None
    challenge_id: str = Field(min_length=20, max_length=128)

    otp: str = Field(pattern=r"^[0-9]{6}$")


class VerifyResetRequest(BaseModel):
    email: EmailStr

    challenge_id: str = Field(min_length=20, max_length=128)

    otp: str = Field(pattern=r"^[0-9]{6}$")


class ResetPasswordRequest(VerifyResetRequest):
    new_password: SecretStr


def get_firebase_user(authorization):

    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")

    token = authorization.split(" ", 1)[1]

    try:
        decoded = auth.verify_id_token(token, check_revoked=True)

        return auth.get_user(decoded["uid"])

    except Exception as err:
        raise HTTPException(status_code=401, detail="Invalid authentication") from err


@router.get("/captcha")
def captcha_config(
    request: Request, db: RootDb, purpose: Literal["signup", "forgot-password"] | None = None
):
    if purpose == "signup":
        platform_usage.preflight(db, "registrations")
    return {"site_key": captcha.keys(request)[0]}


@router.post("/send")
def send_otp_endpoint(
    request: SendOTPRequest,
    http: Request,
    db: RootDb,
    authorization: Annotated[str | None, Header()] = None,
):

    email = str(request.email).strip().lower()
    limits.consume(
        db,
        "otp_ip",
        limits.client_ip(http),
        10,
        "Too many code requests from this network. Try again in an hour.",
    )
    captcha.verify(http, request.captcha_token, request.purpose)
    logger.info("OTP requested. Purpose: %s", request.purpose)

    generic_message = "If the account is eligible, a verification code will be sent."

    if request.purpose == "signup":
        platform_usage.preflight(db, "registrations")
        user = get_firebase_user(authorization)

        if user.disabled:
            raise HTTPException(
                status_code=403,
                detail="Account is disabled",
            )

        if not user.email or user.email.lower() != email:
            raise HTTPException(status_code=403, detail="Email does not match authenticated user")

        if user.email_verified:
            raise HTTPException(status_code=400, detail="Email is already verified")

    else:
        try:
            user = auth.get_user_by_email(email)
        except auth.UserNotFoundError:
            user = None

        if user is None or user.disabled or not user.email_verified:
            raise HTTPException(
                status_code=400,
                detail="We couldn't find an active, verified account for this email.",
            )

    try:
        logger.info("Starting OTP creation")
        challenge_id = create_otp(email, request.purpose)
        logger.info("OTP created and sent successfully")

        return {"message": generic_message, "challenge_id": challenge_id}

    except OTPRateLimitError as err:
        raise HTTPException(
            status_code=429, detail="Please wait before requesting another OTP."
        ) from err

    except OTPError as err:
        logger.exception("OTP delivery failed")

        raise HTTPException(
            status_code=503, detail="Email service temporarily unavailable"
        ) from err


@router.post("/verify-signup")
def verify_signup_endpoint(
    request: VerifySignupRequest, db: RootDb, authorization: Annotated[str | None, Header()] = None
):

    user = get_firebase_user(authorization)

    if not user.email or user.disabled:
        raise HTTPException(status_code=400, detail="Account is not eligible")

    if user.email_verified:
        return {"message": "Email already verified"}

    if not request.invitation_code and not (request.company_name and request.industry):
        raise HTTPException(422, "Enter a company name and industry or an invitation code.")

    if request.invitation_code:
        invitations.validate_code(db, user, request.invitation_code)

    valid = verify_otp(request.challenge_id, user.email, request.otp, "signup")

    if not valid:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")

    reservation = platform_usage.reserve(db, "registrations")
    try:
        _complete_signup(user, request, db)
    except Exception:
        platform_usage.release(reservation, "registrations")
        raise
    return {"message": "Email verified successfully"}


def _complete_signup(user, request, db):
    claims = dict(user.custom_claims or {})
    if request.invitation_code:
        claims.update(invitations.accept(db, user, request.invitation_code))
    else:
        if claims.get("company_id", user.uid) != user.uid:
            raise HTTPException(409, "Continue with your company invitation.")
        batch = db.batch()
        batch.set(
            db.collection("company_profiles").document(user.uid),
            {"name": request.company_name},
            merge=True,
        )
        batch.set(
            db.collection("user_preferences").document(user.uid),
            {"industry": request.industry.value, "company_name": request.company_name},
            merge=True,
        )
        batch.commit()
        claims.setdefault("company_id", user.uid)
        claims.setdefault("role", "admin")
    db.collection("policy_acceptances").document(user.uid).set(
        {"version": request.accepted_policy, "accepted_at": firestore.SERVER_TIMESTAMP}, merge=True
    )
    auth.set_custom_user_claims(user.uid, claims)

    # Mark email as verified
    auth.update_user(user.uid, email_verified=True)


@router.post("/verify-reset")
def verify_reset_endpoint(request: VerifyResetRequest):
    # The final reset rechecks and consumes the code in a transaction.
    if not verify_otp(
        request.challenge_id, str(request.email), request.otp, "forgot-password", consume=False
    ):
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")
    return {"verified": True}


@router.post("/reset-password")
def reset_password_endpoint(request: ResetPasswordRequest):

    password = request.new_password.get_secret_value()

    if not 6 <= len(password) <= 128:
        raise HTTPException(status_code=400, detail="Password must contain 6 to 128 characters")

    email = str(request.email).strip().lower()

    try:
        user = auth.get_user_by_email(email)

    except auth.UserNotFoundError as err:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP") from err

    if user.disabled or not user.email_verified:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")

    valid = verify_otp(request.challenge_id, email, request.otp, "forgot-password")

    if not valid:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")

    auth.update_user(user.uid, password=password)

    auth.revoke_refresh_tokens(user.uid)

    return {"message": "Password reset successfully"}
