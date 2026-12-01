"""
Dedicated Resident Engineer Narrative Model Client (OpenAI-compatible REST).

WHY THIS EXISTS:
- Pass 1 multimodal tasks (audio transcription, handwritten timesheet OCR, PDF vision)
  stay on Gemini (`gemini-3.6-flash`).
- Pass 2 / text-only Resident Engineer narrative drafting can route to a dedicated
  fine-tuned open-source model (e.g., Qwen 2.5 7B/14B/32B LoRA via local Ollama for $0,
  Groq free tier, or Fireworks serverless LoRA) configured via:
    NARRATIVE_API_BASE
    NARRATIVE_MODEL
    NARRATIVE_API_KEY (optional for local Ollama)
- Whenever NARRATIVE_MODEL is unset or the endpoint is unreachable, every caller
  logs a clear diagnostic message and falls back automatically to Gemini so the
  report workflow never stalls.
"""

from __future__ import annotations

import logging
import re
import threading
import time
from urllib.parse import urlsplit

import httpx

import app.core.config as app_config
from app.services.summary_format import (
    clean_inspector_prose,
    shift_times,
    with_opening_times,
)

logger = logging.getLogger(__name__)

DEFAULT_NARRATIVE_TIMEOUT_SECONDS: float = 45.0
PASS2_NARRATIVE_TIMEOUT_SECONDS: float = 25.0
NARRATIVE_TIMEOUT_COOLDOWN_SECONDS: float = 60.0
WARMUP_REQUEST_TIMEOUT_SECONDS: float = 120.0
DEFAULT_MAX_OUTPUT_TOKENS: int = 8192

# Explicit ChatML / Qwen / Llama stop markers so fine-tuned GGUF exports stop
# immediately on end-of-turn instead of generating until read timeout.
CHATML_STOP_SEQUENCES: list[str] = ["<|im_end|>", "<|endoftext|>", "<|im_start|>"]

_THINK_BLOCK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_CODE_FENCE_RE = re.compile(r"```[a-z]*\n?", re.IGNORECASE)

_state_lock = threading.Lock()
_timeout_cooldown_until: dict[tuple[str, str], float] = {}
_warmup_in_flight: set[str] = set()


# Anti-priming rule: zero parentheses inside prompt instructions.
# Matches the exact compact ChatML system prompts `terry-inspector` was QLoRA-trained
# on in `backend/scripts/build_inspector_dataset.py` so CPU prompt prefill runs in ~1s
# instead of ~38s per activity on 8-vCPU Cloud Run.
FINETUNE_REWRITE_SYSTEM_PROMPT: str = (
    "You are a 20+ year Pipeline Construction Resident Engineer and Field Inspector "
    "cleaning up rough field notes into direct, factual daily report bullets in your own "
    "voice. Keep every station, measurement, quantity, company, name, time, and conformance "
    "finding verbatim. Keep 'I' or direct active past-tense verbs for your own inspections, "
    "walks, meetings, or contractor directions, and name the company or 'The crew' for crew "
    "work. Output only • bullets ending with a period and zero parentheses anywhere."
)

SECOND_PASS_BULLET_SYSTEM_PROMPT: str = (
    "You are a 20+ year Pipeline Construction Resident Engineer rewriting draft "
    "daily report bullets into your own direct, plain field-inspector voice. "
    "Keep every station number, measurement, quantity, pipe size, company name, "
    "person name, reference number, time, and conformance finding verbatim. "
    "Keep 'I' or direct active past-tense verbs for your own site visits, walks, "
    "meetings, or contractor reminders. Output only • bullets ending with a period "
    "and write zero parentheses anywhere in the output."
)

SECOND_PASS_PROSE_SYSTEM_PROMPT: str = (
    "You are a 20+ year Pipeline Construction Resident Engineer rewriting draft "
    "daily report prose into your own direct, plain field-inspector voice. "
    "Keep every location, street, station number, measurement, quantity, company name, "
    "person name, time, and conformance finding verbatim. Keep 'I' or direct active "
    "past-tense verbs for your own site visits, walks, meetings, or contractor reminders. "
    "Output only the rewritten prose with zero preamble and zero parentheses anywhere."
)


def reset_narrative_cooldowns() -> None:
    """Clear timeout circuit-breaker state (used by tests and config reloads)."""
    with _state_lock:
        _timeout_cooldown_until.clear()


def _service_root_url(api_base: str) -> str:
    """Derive root origin `https://host[:port]/` for Cloud Run `/` warm-up checks."""
    parts = urlsplit((api_base or "").strip())
    if not parts.scheme or not parts.netloc:
        return ""
    return f"{parts.scheme}://{parts.netloc}/"


def _is_local_host(api_base: str) -> bool:
    host = (urlsplit((api_base or "").strip()).hostname or "").lower()
    return host in ("127.0.0.1", "localhost", "::1")


def warm_narrative_endpoint_async(where: str) -> None:
    """
    Wake a serverless narrative container (Cloud Run `--min-instances=0`) in the
    background while audio transcription or Gemini Pass 1 is running.

    Uses `GET /` on the service origin (never `/healthz`, which Google Front End
    reserves with a 404). Skips localhost so local dev and unit tests never spawn
    background network threads.
    """
    if not is_narrative_endpoint_configured():
        return
    base_url = app_config.NARRATIVE_API_BASE.strip()
    if _is_local_host(base_url):
        return
    root_url = _service_root_url(base_url)
    if not root_url:
        return

    with _state_lock:
        if root_url in _warmup_in_flight:
            return
        _warmup_in_flight.add(root_url)

    def _ping() -> None:
        started = time.perf_counter()
        try:
            with httpx.Client(timeout=WARMUP_REQUEST_TIMEOUT_SECONDS) as http_client:
                resp = http_client.get(root_url)
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            logger.info(
                "[narrative-model:%s] Warm-up ping %s -> HTTP %d in %dms",
                where,
                root_url,
                resp.status_code,
                elapsed_ms,
            )
        except Exception as exc:
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            logger.warning(
                "[narrative-model:%s] Warm-up ping %s failed after %dms: %s",
                where,
                root_url,
                elapsed_ms,
                exc,
            )
        finally:
            with _state_lock:
                _warmup_in_flight.discard(root_url)

    threading.Thread(
        target=_ping,
        name=f"narrative-warmup-{where}",
        daemon=True,
    ).start()


def is_narrative_endpoint_configured() -> bool:
    """True when both NARRATIVE_API_BASE and NARRATIVE_MODEL are non-empty."""
    return bool(
        (app_config.NARRATIVE_API_BASE or "").strip()
        and (app_config.NARRATIVE_MODEL or "").strip()
    )


def call_narrative_endpoint(
    system_prompt: str,
    user_prompt: str,
    where: str,
    chat_history: list[dict[str, str]] | None = None,
    temperature: float = 0.1,
    max_tokens: int = DEFAULT_MAX_OUTPUT_TOKENS,
    timeout_seconds: float = DEFAULT_NARRATIVE_TIMEOUT_SECONDS,
) -> str | None:
    """
    Call the configured OpenAI-compatible `/chat/completions` narrative model.

    Returns the cleaned model text on success, or `None` when not configured,
    when cooling down after a recent timeout, or when the endpoint errors/returns
    empty (after logging the failure reason so callers can fall back cleanly).
    """
    if not is_narrative_endpoint_configured():
        return None

    base_url = app_config.NARRATIVE_API_BASE.strip().rstrip("/")
    model_name = app_config.NARRATIVE_MODEL.strip()
    cooldown_key = (base_url, model_name)

    now_mono = time.monotonic()
    with _state_lock:
        until = _timeout_cooldown_until.get(cooldown_key, 0.0)
        if until > now_mono:
            remaining_s = int(until - now_mono)
            logger.info(
                "[narrative-model:%s] Skipping %s (model=%s) during timeout cooldown (%ds left)",
                where,
                base_url,
                model_name,
                remaining_s,
            )
            return None

    api_key = app_config.NARRATIVE_API_KEY.strip() or "ollama"
    url = f"{base_url}/chat/completions"

    messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    if chat_history:
        for msg in chat_history:
            raw_role = str(msg.get("role") or "user").strip().lower()
            role = "assistant" if raw_role in ("assistant", "model") else "user"
            content = str(msg.get("content") or "").strip()
            if content:
                messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": user_prompt})

    payload = {
        "model": model_name,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stop": CHATML_STOP_SEQUENCES,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    started = time.perf_counter()
    try:
        with httpx.Client(timeout=timeout_seconds) as http_client:
            resp = http_client.post(url, json=payload, headers=headers)
            resp.raise_for_status()
            body = resp.json()
    except httpx.TimeoutException as exc:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        with _state_lock:
            _timeout_cooldown_until[cooldown_key] = (
                time.monotonic() + NARRATIVE_TIMEOUT_COOLDOWN_SECONDS
            )
        logger.warning(
            "[narrative-model:%s] Endpoint %s (model=%s) timed out after %dms (%s) — "
            "tripping %ds cooldown and falling back to Gemini",
            where,
            url,
            model_name,
            elapsed_ms,
            exc,
            int(NARRATIVE_TIMEOUT_COOLDOWN_SECONDS),
        )
        warm_narrative_endpoint_async(f"{where}.cooldown")
        return None
    except Exception as exc:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        logger.warning(
            "[narrative-model:%s] Endpoint %s (model=%s) failed after %dms: %s — falling back to Gemini",
            where,
            url,
            model_name,
            elapsed_ms,
            exc,
        )
        return None

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    with _state_lock:
        _timeout_cooldown_until.pop(cooldown_key, None)

    choices = body.get("choices") if isinstance(body, dict) else None
    if not isinstance(choices, list) or not choices:
        logger.warning(
            "[narrative-model:%s] Endpoint %s (model=%s) returned no choices after %dms — falling back to Gemini",
            where,
            url,
            model_name,
            elapsed_ms,
        )
        return None

    first_msg = choices[0].get("message") if isinstance(choices[0], dict) else None
    raw_content = str((first_msg or {}).get("content") or "").strip()
    cleaned = _THINK_BLOCK_RE.sub("", raw_content).strip()
    cleaned = _CODE_FENCE_RE.sub("", cleaned).strip()

    if not cleaned:
        logger.warning(
            "[narrative-model:%s] Endpoint %s (model=%s) returned empty content after %dms — falling back to Gemini",
            where,
            url,
            model_name,
            elapsed_ms,
        )
        return None

    logger.info(
        "[narrative-model:%s] OK model=%s chars=%d elapsed=%dms",
        where,
        model_name,
        len(cleaned),
        elapsed_ms,
    )
    return cleaned


def polish_inspector_prose_if_enabled(
    text: str,
    where: str,
    mode: str = "bullets",
) -> str:
    """
    Optional Pass 2 voice rewrite for structured JSON endpoints (`bulk_parse`,
    `transcribe_smart`, `transcribe`, `composer`, `interview`).

    - Always runs `clean_inspector_prose` first and last.
    - When `NARRATIVE_MODEL` and `NARRATIVE_SECOND_PASS` are enabled, sends the
      narrative text through the dedicated open-source / fine-tuned model while
      preserving `Start Time:` / `End Time:` lines untouched.
    - If the narrative endpoint is unset, cooling down, or times out, returns
      the cleaned Pass 1 text immediately without stalling the report.
    """
    base_clean = clean_inspector_prose(text, where)
    if not base_clean.strip():
        return base_clean

    if not is_narrative_endpoint_configured() or not app_config.NARRATIVE_SECOND_PASS:
        return base_clean

    orig_start, orig_end = shift_times(base_clean)
    # Strip Start Time / End Time header lines before sending body to narrative model
    body_lines = [
        ln for ln in base_clean.splitlines()
        if not ln.strip().startswith("Start Time:") and not ln.strip().startswith("End Time:")
    ]
    body_only = "\n".join(body_lines).strip()
    if not body_only:
        return base_clean

    sys_prompt = (
        SECOND_PASS_BULLET_SYSTEM_PROMPT
        if mode == "bullets"
        else SECOND_PASS_PROSE_SYSTEM_PROMPT
    )
    rewritten = call_narrative_endpoint(
        system_prompt=sys_prompt,
        user_prompt=f"DRAFT FIELD TEXT TO REWRITE IN RESIDENT ENGINEER VOICE:\n{body_only}",
        where=f"{where}.pass2",
        temperature=0.1,
        timeout_seconds=PASS2_NARRATIVE_TIMEOUT_SECONDS,
    )
    if not rewritten:
        return base_clean

    polished = clean_inspector_prose(rewritten, f"{where}.polished")
    if not polished.strip():
        logger.warning(
            "[narrative-model:%s] Polished output emptied after cleaning — keeping Pass 1 text",
            where,
        )
        return base_clean

    if orig_start or orig_end:
        return with_opening_times(orig_start, orig_end, polished)
    return polished
