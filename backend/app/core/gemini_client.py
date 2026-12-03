"""
Unified Gemini Client Resolution (Per-User Persistent Key + Server Fallback).

Resolution priority on every authenticated AI request:
  1. The signed-in user's encrypted personal key in `auth.db` (`users.gemini_api_key_enc`
     stored on the persistent `/app/data` volume — survives browser cache/history wipes
     and works across desktop, mobile, and APK).
  2. Workspace-level `gemini_api_key` in `settings.json` (legacy compatibility).
  3. Server `GEMINI_API_KEY` environment variable, ONLY when `REQUIRE_USER_GEMINI_KEY`
     is false (default on Terry's personal single-owner instance; set `true` on the
     multi-user team deployment so each user uses their own Google AI Studio key).
"""

from __future__ import annotations

import json
import logging
import os
from typing import Any

from fastapi import HTTPException

import app.core.config as app_config
from app.core.paths import settings_file
from app.core.user_context import current_user_id
from app.services import auth_db

logger = logging.getLogger(__name__)


def is_user_gemini_key_required() -> bool:
    """True when every account must supply its own Gemini API key."""
    return os.environ.get("REQUIRE_USER_GEMINI_KEY", "false").strip().lower() in (
        "1",
        "true",
        "yes",
    )


def _read_legacy_settings_key() -> str:
    """Read legacy `gemini_api_key` from the active workspace's settings.json if present."""
    uid = current_user_id()
    if not uid:
        return ""
    try:
        path = settings_file()
        if not os.path.isfile(path):
            return ""
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return str((data or {}).get("gemini_api_key") or "").strip()
    except Exception as exc:
        logger.debug("[gemini-client] Could not read legacy settings key: %s", exc)
        return ""


def resolve_active_gemini_key() -> tuple[str, str]:
    """
    Return `(api_key, source)` where `source` is `'user'`, `'settings'`, `'environment'`,
    or `'none'`.
    """
    uid = current_user_id()
    if uid:
        user_key = auth_db.get_user_gemini_key(uid)
        if user_key:
            return user_key, "user"

        legacy_key = _read_legacy_settings_key()
        if legacy_key:
            # Promote legacy settings key into encrypted user storage automatically.
            try:
                auth_db.set_user_gemini_key(uid, legacy_key)
            except Exception as exc:
                logger.warning("[gemini-client] Could not migrate legacy key for %s: %s", uid, exc)
            return legacy_key, "settings"

    if not is_user_gemini_key_required():
        env_key = (os.environ.get("GEMINI_API_KEY") or app_config.GEMINI_API_KEY or "").strip()
        if env_key:
            return env_key, "environment"

    return "", "none"


def get_gemini_client(
    model_name: str | None = None,
    *,
    as_http_exception: bool = True,
) -> tuple[Any, str]:
    """
    Initialize and return `(genai.Client, resolved_model_name)` for the active request.
    """
    resolved_model = model_name or app_config.GEMINI_MODEL_NAME
    api_key, source = resolve_active_gemini_key()
    if not api_key:
        msg = (
            "Enter your personal Gemini API key in Settings -> API Key to use AI features."
            if is_user_gemini_key_required()
            else "Gemini API key not configured. Enter an API key in Settings or set GEMINI_API_KEY."
        )
        if as_http_exception:
            raise HTTPException(status_code=400 if is_user_gemini_key_required() else 500, detail=msg)
        raise RuntimeError(msg)

    try:
        from google import genai

        client = genai.Client(api_key=api_key)
        logger.debug("[gemini-client] Initialized client (source=%s, model=%s)", source, resolved_model)
        return client, resolved_model
    except ImportError as exc:
        err_msg = "google-genai package not installed. Run: pip install google-genai"
        if as_http_exception:
            raise HTTPException(status_code=500, detail=err_msg) from exc
        raise RuntimeError(err_msg) from exc
