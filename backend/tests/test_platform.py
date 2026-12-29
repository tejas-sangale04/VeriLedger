import asyncio
import os
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from google.adk.models.google_llm import Gemini

from app.agents import metered
from app.agents.extraction import GeminiExtractor
from app.services import limits, upload_quota
from app.services import platform_usage as p
from app.services.firestore import get_db
from tests.conftest import FAKE_TOKENS
from tests.pipeline_env import ADMIN, MANAGER, STAFF


def test_only_owner(client):
    for headers in [STAFF, MANAGER, ADMIN]:
        assert client.get("/platform", headers=headers).status_code == 403
        assert (
            client.put("/platform", headers=headers, json=p.DEFAULTS.model_dump()).status_code
            == 403
        )


def test_paused_before_real_agent_request(monkeypatch):
    def blocked(*args):
        raise HTTPException(503, "Paused")

    monkeypatch.setattr(metered, "get_db", lambda: object())
    monkeypatch.setattr(p, "reserve", blocked)
    with pytest.raises(metered.AiPaused):
        GeminiExtractor("gemini-2.5-flash", 10).extract(b"test", "application/pdf")


@pytest.fixture
def owner(api, monkeypatch):
    monkeypatch.setattr(
        upload_quota,
        "get_settings",
        lambda: SimpleNamespace(
            upload_admin_uid="u-manager", upload_admin_email="manager@example.com"
        ),
    )
    monkeypatch.setitem(FAKE_TOKENS["manager-token"], "email_verified", True)
    return api


@pytest.mark.emulator
@pytest.mark.skipif(not os.getenv("FIRESTORE_EMULATOR_HOST"), reason="requires emulator")
class TestPlatform:
    def test_settings_upload_retry_and_rollover(self, owner, monkeypatch):
        def upload(headers):
            return owner.post(
                "/invoices",
                headers=headers,
                files={"file": ("a.pdf", b"%PDF-1.7 test", "application/pdf")},
            )

        def read():
            return owner.get("/platform", headers=MANAGER).json()

        controls = read()["controls"]
        controls["uploads"]["limit"] = 1
        controls["reprocessing"]["enabled"] = False
        assert owner.put("/platform", headers=MANAGER, json=controls).is_success
        assert owner.put("/platform", headers=MANAGER, json=controls).status_code == 409
        assert upload(STAFF).status_code == 201
        assert upload(ADMIN).status_code == 429
        assert owner.get("/me/upload-quota", headers=ADMIN).json()["used"] == 0
        path = "/invoices/INV-1/reprocess"
        assert owner.post(path, headers=STAFF).status_code == 503
        assert read()["usage"]["uploads"] == 1
        controls = read()["controls"]
        controls["reprocessing"] = {"enabled": True, "limit": 1}
        owner.put("/platform", headers=MANAGER, json=controls)
        assert owner.post(path, headers=STAFF).json()["manual_reprocess_count"] == 1
        assert owner.post(path, headers=ADMIN).status_code == 429
        assert read()["usage"]["reprocessing"] == 1
        monkeypatch.setattr(p, "today", lambda: "2099-01-01")
        assert read()["usage"] == {}
        assert upload(ADMIN).is_success

    def test_shared_email_limit(self, owner):
        db = get_db()
        controls = p.DEFAULTS.model_copy(deep=True)
        controls.emails.limit = 1
        p.save(db, controls, "test")
        reservation = limits.supplier_send(db, "one")
        with pytest.raises(HTTPException) as exc:
            limits.supplier_send(db, "two")
        assert exc.value.status_code == 429
        limits.cancel_unused_send(db, reservation)
        limits.supplier_send(db, "two")
        assert p.snapshot(db)["usage"]["emails"] == 1

    def test_paused_signup(self, owner, monkeypatch):
        from app.api import otp

        db = get_db()
        controls = p.DEFAULTS.model_copy(deep=True)
        controls.registrations.enabled = False
        p.save(db, controls, "test")
        monkeypatch.setattr(otp.captcha, "verify", lambda *args: None)
        response = owner.post("/otp/send", json={"purpose": "signup", "email": "user@example.com"})
        assert response.status_code == 503
        assert "paused" in response.json()["error"]["message"]

    def test_final_slot(self, owner):
        db = get_db()
        controls = p.DEFAULTS.model_copy(deep=True)
        controls.ai.limit = 1
        p.save(db, controls, "test")

        def take(_):
            try:
                p.reserve(db, "ai")
                return 200
            except HTTPException as exc:
                return exc.status_code

        with ThreadPoolExecutor(2) as pool:
            assert sorted(pool.map(take, range(2))) == [200, 429]
        assert p.snapshot(db)["usage"]["ai"] == 1

    def test_metrics(self, owner):
        db = get_db()
        batch = db.batch()
        for report in [
            [{"provider": "Docling", "outcome": "passed"}],
            [
                {"provider": "RapidOCR", "outcome": "fallback"},
                {"provider": "Gemini", "outcome": "passed"},
            ],
        ]:
            p.pipeline_metrics(
                batch, SimpleNamespace(client=db), "extracted", {"extraction_report": report}
            )
        p.pipeline_metrics(batch, SimpleNamespace(client=db), "processing_failed", {})
        batch.commit()
        assert p.snapshot(db)["usage"] == {
            "docling": 1,
            "docling_passed": 1,
            "local": 2,
            "fallback": 1,
            "failed": 1,
        }

    def test_metering(self, owner, monkeypatch):
        db = get_db()
        controls = p.DEFAULTS.model_copy(deep=True)
        controls.ai.limit = 1
        p.save(db, controls, "test")

        async def generate(*args, **kwargs):
            yield SimpleNamespace(
                usage_metadata=SimpleNamespace(
                    prompt_token_count=100, candidates_token_count=50, thoughts_token_count=25
                )
            )

        monkeypatch.setattr(Gemini, "generate_content_async", generate)
        model = metered.metered("gemini-2.5-flash")

        async def call():
            return [r async for r in model.generate_content_async(None)]

        asyncio.run(call())
        with pytest.raises(metered.AiPaused):
            asyncio.run(call())
        usage = p.snapshot(db)["usage"]
        assert usage["ai"] == 1 and usage["input_tokens"] == 100 and usage["output_tokens"] == 75
        assert usage["cost_inr"] > 0
        controls.ai.limit = 10
        controls.revision = 1
        p.save(db, controls, "test")
        p.day_ref(db, p.today()).update({"cost_inr": 20})
        with pytest.raises(metered.AiPaused, match="budget"):
            asyncio.run(call())
