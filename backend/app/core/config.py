"""
Daily Reporter V3 — Configuration

Loads environment variables for API keys and secrets.
Reads from environment first (Railway sets these), falls back to .env file for local dev.
"""

import os
import logging

logger = logging.getLogger(__name__)

# --- Load .env file if present (local dev only) ---
_env_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), ".env")
if os.path.isfile(_env_path):
    logger.info(f"Loading .env from: {_env_path}")
    with open(_env_path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value

# --- Export config values ---
GEMINI_API_KEY: str = os.environ.get("GEMINI_API_KEY", "")

# Model used by every everyday AI endpoint (voice dictation, rewrites, report chat,
# guided interview, timesheet/ticket scans, daily photo scans). Works on both Free
# and Paid Google AI Studio keys and cuts guessed claims >5x vs Gemini 3.8 Flash.
GEMINI_MODEL_NAME: str = os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen")

# Heavy-reasoning model reserved strictly for rare, high-stakes tasks:
#   1. One-time Plan Drawing Station Indexing (/api/station-index/upload-plans)
#   2. Smart PDF Spec & Submittal Search (/api/pdf/ask)
#   3. Pre-Submit Senior RE & DRB Deep Audit (/api/re/audit-report)
#   4. Master Schedule & Multi-Column Paving Dispatch Parsing
# Automatically falls back to GEMINI_MODEL_NAME when a Free-tier API key is used
# or when the user disables `use_carbon_for_deep_tasks` in Settings.
GEMINI_DEEP_MODEL_NAME: str = os.environ.get("GEMINI_DEEP_MODEL", "gemini-4-carbon")

# How hard the model thinks on every call. One of MINIMAL / LOW / MEDIUM / HIGH.
# Applied at every call site so no endpoint silently falls back to a model default.
GEMINI_THINKING_LEVEL: str = os.environ.get("GEMINI_THINKING_LEVEL", "HIGH")

# Optional OpenAI-compatible narrative model endpoint for Resident Engineer prose
# (e.g., local Ollama `http://127.0.0.1:11434/v1` with a fine-tuned Qwen/Llama GGUF,
# Groq free tier `https://api.groq.com/openai/v1`, or Fireworks serverless LoRA).
# When unset or unreachable, narrative generation automatically falls back to Gemini.
NARRATIVE_API_BASE: str = os.environ.get("NARRATIVE_API_BASE", "").strip()
NARRATIVE_API_KEY: str = os.environ.get("NARRATIVE_API_KEY", "").strip()
NARRATIVE_MODEL: str = os.environ.get("NARRATIVE_MODEL", "").strip()
NARRATIVE_SECOND_PASS: bool = os.environ.get("NARRATIVE_SECOND_PASS", "false").lower() in ("1", "true", "yes")

SECRET_KEY: str = os.environ.get("SECRET_KEY", "dev-secret-key-change-in-production")
DEBUG: bool = os.environ.get("DEBUG", "false").lower() == "true"

if GEMINI_API_KEY:
    logger.info("GEMINI_API_KEY loaded (%s...%s)", GEMINI_API_KEY[:4], GEMINI_API_KEY[-4:])
else:
    logger.warning("GEMINI_API_KEY not set — AI features will be unavailable")

if NARRATIVE_API_BASE and NARRATIVE_MODEL:
    logger.info(
        "NARRATIVE_MODEL configured: model=%s base=%s second_pass=%s",
        NARRATIVE_MODEL,
        NARRATIVE_API_BASE,
        NARRATIVE_SECOND_PASS,
    )
