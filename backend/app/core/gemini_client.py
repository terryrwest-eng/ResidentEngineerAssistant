"""
Unified Gemini Client Resolution (Per-User Persistent Key + Two-Tier Model Routing).

Resolution priority on every authenticated AI request:
  1. The signed-in user's encrypted personal key in `auth.db` (`users.gemini_api_key_enc`
     stored on the persistent `/app/data` volume — survives browser cache/history wipes
     and works across desktop, mobile, and APK).
  2. Workspace-level `gemini_api_key` in `settings.json` (legacy compatibility).
  3. Server `GEMINI_API_KEY` environment variable, ONLY when `REQUIRE_USER_GEMINI_KEY`
     is false (default on Terry's personal single-owner instance; set `true` on the
     multi-user team deployment so each user uses their own Google AI Studio key).

Two-Tier Model Routing:
  - Everyday endpoints use `GEMINI_MODEL_NAME` (`gemini-4-hydrogen`), which supports
    both Free-tier and Paid-tier Google AI Studio keys.
  - Rare, high-stakes analysis endpoints pass `deep=True` to select
    `GEMINI_DEEP_MODEL_NAME` (`gemini-4-carbon`) when `use_carbon_for_deep_tasks`
    is enabled in workspace settings.
  - `call_gemini_with_retry` automatically strips deprecated sampling fields
    (`temperature`, `top_p`, `top_k`) for Gemini 3.6+ and Gemini 4 models, and
    transparently falls back from `gemini-4-carbon` to `gemini-4-hydrogen` if the
    caller's API key is on the Free tier.
"""

from __future__ import annotations

import copy
import json
import logging
import os
import time
from typing import Any

from fastapi import HTTPException

import app.core.config as app_config
from app.core.paths import settings_file
from app.core.user_context import current_user_id
from app.services import auth_db

logger = logging.getLogger(__name__)

_SAMPLING_DEPRECATED_PREFIXES = (
    "gemini-3.5-flash-lite",
    "gemini-3.6",
    "gemini-3.7",
    "gemini-3.8",
    "gemini-4",
)


def is_user_gemini_key_required() -> bool:
    """True when every account must supply its own Gemini API key."""
    return os.environ.get("REQUIRE_USER_GEMINI_KEY", "false").strip().lower() in (
        "1",
        "true",
        "yes",
    )


def _read_workspace_settings_raw() -> dict[str, Any]:
    uid = current_user_id()
    if not uid:
        return {}
    try:
        path = settings_file()
        if not os.path.isfile(path):
            return {}
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception as exc:
        logger.debug("[gemini-client] Could not read workspace settings: %s", exc)
        return {}


def _read_legacy_settings_key() -> str:
    """Read legacy `gemini_api_key` from the active workspace's settings.json if present."""
    data = _read_workspace_settings_raw()
    return str(data.get("gemini_api_key") or "").strip()


def is_deep_carbon_enabled() -> bool:
    """Check whether the active workspace allows Gemini 4 Carbon on deep tasks."""
    data = _read_workspace_settings_raw()
    val = data.get("use_carbon_for_deep_tasks")
    if val is None:
        return True
    return bool(val)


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
    deep: bool = False,
    as_http_exception: bool = True,
) -> tuple[Any, str]:
    """
    Initialize and return `(genai.Client, resolved_model_name)` for the active request.
    Pass `deep=True` on rare, high-stakes analysis endpoints to select Gemini 4 Carbon
    when enabled in workspace settings.
    """
    if model_name:
        resolved_model = model_name
    elif deep and is_deep_carbon_enabled():
        resolved_model = app_config.GEMINI_DEEP_MODEL_NAME
    else:
        resolved_model = app_config.GEMINI_MODEL_NAME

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
        logger.debug(
            "[gemini-client] Initialized client (source=%s, model=%s, deep=%s)",
            source,
            resolved_model,
            deep,
        )
        return client, resolved_model
    except ImportError as exc:
        err_msg = "google-genai package not installed. Run: pip install google-genai"
        if as_http_exception:
            raise HTTPException(status_code=500, detail=err_msg) from exc
        raise RuntimeError(err_msg) from exc


def sanitize_config_for_model(model_name: str, config: Any) -> Any:
    """
    Gemini 3.6+ and Gemini 4 deprecate/reject `temperature`, `top_p`, and `top_k`
    and `MINIMAL` thinking level on 3.8+/4 models. Strip/normalize them cleanly so
    callers stay 100% compatible across Gemini generations.
    """
    if config is None:
        return None
    m_low = (model_name or "").strip().lower()
    if not m_low.startswith(_SAMPLING_DEPRECATED_PREFIXES):
        return config

    try:
        cfg = copy.copy(config)
        for attr in ("temperature", "top_p", "top_k"):
            if hasattr(cfg, attr) and getattr(cfg, attr) is not None:
                setattr(cfg, attr, None)
        t_cfg = getattr(cfg, "thinking_config", None)
        if t_cfg is not None:
            t_copy = copy.copy(t_cfg)
            changed_t = False
            if getattr(t_copy, "thinking_budget", None) is not None and m_low.startswith(("gemini-3", "gemini-4")):
                t_copy.thinking_budget = None
                if not getattr(t_copy, "thinking_level", None):
                    t_copy.thinking_level = app_config.GEMINI_THINKING_LEVEL
                changed_t = True
            if m_low.startswith(("gemini-3.8", "gemini-4")):
                lvl = str(getattr(t_copy, "thinking_level", "") or "").upper()
                if "MINIMAL" in lvl:
                    t_copy.thinking_level = "LOW"
                    changed_t = True
            if changed_t:
                cfg.thinking_config = t_copy
        return cfg
    except Exception as exc:
        logger.debug("[gemini-client] Config sanitize skipped for %s: %s", model_name, exc)
        return config


def _is_tier_or_model_access_error(exc: Exception) -> bool:
    code = getattr(exc, "code", None)
    msg = str(exc).lower()
    if code in (403, 404):
        return True
    if code == 429 and any(
        hint in msg
        for hint in ("free_tier", "free tier", "limit: 0", "not available", "billing", "quota")
    ):
        return True
    if code == 400 and ("not supported" in msg or "not found" in msg) and "model" in msg:
        return True
    return False


def call_gemini_with_retry(
    client: Any,
    model_name: str,
    max_retries: int = 3,
    fallback_model: str | None = None,
    **kwargs: Any,
) -> Any:
    """
    Centralized `client.models.generate_content()` wrapper with:
      1. Automatic parameter sanitization for Gemini 3.6+ / Gemini 4 models.
      2. Automatic Free-tier key fallback from `gemini-4-carbon` to `gemini-4-hydrogen`.
      3. Exponential backoff on transient 503/429 spikes.
    """
    from google.genai.errors import ClientError, ServerError

    active_model = model_name
    auto_fallback = fallback_model or (
        app_config.GEMINI_MODEL_NAME
        if active_model == app_config.GEMINI_DEEP_MODEL_NAME
        and app_config.GEMINI_MODEL_NAME != app_config.GEMINI_DEEP_MODEL_NAME
        else None
    )

    if "config" in kwargs:
        kwargs = dict(kwargs)
        kwargs["config"] = sanitize_config_for_model(active_model, kwargs["config"])

    last_error: Exception | None = None
    for attempt in range(max_retries):
        try:
            return client.models.generate_content(model=active_model, **kwargs)
        except ServerError as exc:
            last_error = exc
            wait = 2 ** (attempt + 1)
            logger.warning(
                "[gemini-retry] %s attempt %d/%d got %s. Retrying in %ds...",
                active_model,
                attempt + 1,
                max_retries,
                exc.code,
                wait,
            )
            time.sleep(wait)
        except ClientError as exc:
            if auto_fallback and active_model != auto_fallback and _is_tier_or_model_access_error(exc):
                logger.warning(
                    "[gemini-fallback] Model %s unavailable for current API key (%s: %s); "
                    "falling back seamlessly to %s",
                    active_model,
                    exc.code,
                    str(exc)[:140],
                    auto_fallback,
                )
                active_model = auto_fallback
                if "config" in kwargs:
                    kwargs["config"] = sanitize_config_for_model(active_model, kwargs["config"])
                return client.models.generate_content(model=active_model, **kwargs)

            if exc.code == 429:
                last_error = exc
                wait = 2 ** (attempt + 1)
                logger.warning(
                    "[gemini-retry] %s attempt %d/%d got 429. Retrying in %ds...",
                    active_model,
                    attempt + 1,
                    max_retries,
                    wait,
                )
                time.sleep(wait)
            else:
                raise

    raise last_error  # type: ignore[misc]
