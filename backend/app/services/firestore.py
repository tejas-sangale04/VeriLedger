from functools import lru_cache
from random import uniform
from time import sleep

from google.api_core.exceptions import Aborted
from google.cloud import firestore

from app.core.config import get_settings


@lru_cache
def get_db() -> firestore.Client:
    """Firestore client. Honours FIRESTORE_EMULATOR_HOST automatically for local dev and tests."""
    settings = get_settings()
    return firestore.Client(project=settings.firebase_project, database=settings.firestore_database)


def run_transaction(db, operation):
    """Stagger contending writers only when Firestore confirms an aborted transaction."""
    for attempt in range(3):
        try:
            return operation(db.transaction())
        except (Aborted, ValueError) as exc:
            if attempt == 2 or (
                isinstance(exc, ValueError) and not isinstance(exc.__cause__, Aborted)
            ):
                raise
            sleep(uniform(0.05, 0.4) * (attempt + 1))
