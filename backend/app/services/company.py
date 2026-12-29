from google.cloud import firestore

from app.models.master_data import CompanyProfile


def get_company(db: firestore.Client, uid: str) -> CompanyProfile | None:
    data = db.collection("company_profiles").document(uid).get().to_dict()
    if data:
        return CompanyProfile.model_validate(data)
    # Only the workspace owner's signup is authoritative for a missing profile.
    signup = db.collection("user_preferences").document(uid).get().to_dict() or {}
    return CompanyProfile(name=signup["company_name"]) if signup.get("company_name") else None


def save_company(db: firestore.Client, uid: str, profile: CompanyProfile) -> None:
    db.collection("company_profiles").document(uid).set(profile.model_dump(), merge=True)
