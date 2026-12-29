from typing import Annotated

from fastapi import Depends, Query
from google.cloud import firestore

from app.models.user import CurrentUser
from app.services.auth import get_current_user
from app.services.firestore import get_db
from app.services.tenancy import CompanyDB

RootDb = Annotated[firestore.Client, Depends(get_db)]


def company_db(db: RootDb, user: Annotated[CurrentUser, Depends(get_current_user)]) -> CompanyDB:
    return CompanyDB(db, user.company_id or user.uid)


Db = Annotated[CompanyDB, Depends(company_db)]
Limit = Annotated[int, Query(ge=1, le=100)]
Cursor = Annotated[str | None, Query(description="next_cursor from the previous page")]
