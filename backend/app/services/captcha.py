"""Turnstile is verified on the server before account lookup or OTP delivery."""

import os
from ipaddress import ip_address

import httpx
from fastapi import HTTPException, Request

from app.core.config import get_settings
from app.services.limits import client_ip

SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
UNAVAILABLE = "Human verification is unavailable. Please try again later."


def keys(request: Request):
    cfg = get_settings()
    if cfg.turnstile_site_key and cfg.turnstile_secret_key and cfg.turnstile_hostname:
        return cfg.turnstile_site_key, cfg.turnstile_secret_key, cfg.turnstile_hostname
    if cfg.turnstile_local_test and not os.getenv("K_SERVICE"):
        try:
            if ip_address(client_ip(request)).is_loopback and request.url.hostname in {
                "localhost",
                "127.0.0.1",
                "::1",
            }:
                return "1x00000000000000000000AA", "1x0000000000000000000000000000000AA", None
        except ValueError:
            pass
    raise HTTPException(503, UNAVAILABLE)


def verify(request: Request, token: str, purpose: str):
    if not token:
        raise HTTPException(400, "Complete the human verification first.")
    _, secret, hostname = keys(request)
    try:
        response = httpx.post(SITEVERIFY, data={"secret": secret, "response": token}, timeout=8)
        response.raise_for_status()
        result = response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, UNAVAILABLE) from None
    if (
        not isinstance(result, dict)
        or result.get("success") is not True
        or (hostname and (result.get("hostname") != hostname or result.get("action") != purpose))
    ):
        raise HTTPException(403, "Human verification failed or expired. Please try again.")
