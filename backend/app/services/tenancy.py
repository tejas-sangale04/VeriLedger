"""One Firestore namespace per company. Only Firebase Admin can set company_id."""

from dataclasses import dataclass

from fastapi import HTTPException
from google.cloud import firestore


def company_id(uid: str, claims: dict | None) -> str:
    # Independent signups own separate workspaces. Never join by name or industry.
    value = (claims or {}).get("company_id", uid)
    if (
        not isinstance(value, str)
        or not value
        or len(value) > 128
        or "/" in value
        or value in (".", "..")
    ):
        raise HTTPException(403, "Invalid company membership")
    return value


@dataclass(frozen=True)
class CompanyDB:
    client: firestore.Client
    company_id: str

    def __post_init__(self):
        company_id(self.company_id, None)

    def collection(self, name: str):
        return self.client.collection("companies", self.company_id, name)

    def transaction(self):
        return self.client.transaction()

    @property
    def file_prefix(self) -> str:
        # Hex preserves case-sensitive IDs even on case-insensitive local filesystems.
        return f"companies/{self.company_id.encode().hex()}/invoices/"

    def invoice_path(self, doc: dict) -> str:
        path = doc["file_path"]
        if not path.startswith(self.file_prefix) or any(
            c in path[len(self.file_prefix) :] for c in ("/", "\\", "..")
        ):
            raise HTTPException(404, "Invoice file not found")
        return path
