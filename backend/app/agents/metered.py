"""Meter each ADK generation, including follow-up generations after tool responses."""

import asyncio

from fastapi import HTTPException
from google.adk.models.google_llm import Gemini
from google.genai import types

from app.services import platform_usage
from app.services.firestore import get_db


class AiPaused(Exception):
    pass


class MeteredGemini(Gemini):
    async def generate_content_async(self, llm_request, stream=False):
        try:
            ref = await asyncio.to_thread(platform_usage.reserve, get_db(), "ai")
        except HTTPException as exc:
            raise AiPaused(exc.detail) from exc

        async for response in super().generate_content_async(llm_request, stream=stream):
            usage = response.usage_metadata
            if usage:
                incoming = usage.prompt_token_count or 0
                outgoing = (usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0)
                await asyncio.to_thread(platform_usage.record_tokens, ref, incoming, outgoing)
            yield response


def metered(model):
    if isinstance(model, str):
        return MeteredGemini(model=model, retry_options=types.HttpRetryOptions(attempts=1))
    return model
