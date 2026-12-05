"""
Plan & Station Index Router — Search, Manage, Resolve, and Auto-Index Plan PDFs.

Endpoints:
  GET    /api/station-index                 → List active entries + workspace index settings
  PUT    /api/station-index/settings        → Toggle `use_mcn_builtin`
  POST   /api/station-index/entries         → Add a custom/override station entry
  PUT    /api/station-index/entries/{id}    → Edit an entry (creates workspace override if builtin)
  DELETE /api/station-index/entries/{id}    → Delete a custom entry
  POST   /api/station-index/resolve         → Live location/station lookup & corridor disambiguation
  POST   /api/station-index/upload-plans    → Upload contract Plan PDF -> Gemini 4 Carbon indexes stations
"""

from __future__ import annotations

import json
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel

from app.core.auth import require_user
from app.core.config import GEMINI_THINKING_LEVEL
from app.core.gemini_client import call_gemini_with_retry, get_gemini_client
from app.routers.ai import _clean_json
from app.services.station_index import (
    MCN_BUILTIN_ENTRIES,
    get_active_entries,
    load_workspace_station_store,
    match_locations_in_text,
    save_workspace_station_store,
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/station-index",
    tags=["station-index"],
    dependencies=[Depends(require_user)],
)


class StationSettingsPayload(BaseModel):
    use_mcn_builtin: bool


class StationEntryPayload(BaseModel):
    name: str
    category: str = "custom"
    sta_from: str = ""
    sta_to: str = ""
    brine_from: str = ""
    brine_to: str = ""
    street: str = ""
    cross_from: str = ""
    cross_to: str = ""
    sheets: str = ""
    aliases: list[str] = []
    notes: str = ""


class StationResolvePayload(BaseModel):
    text: str = ""
    pipe_hint: str = ""


def _require_write_role(request: Request) -> None:
    ws = getattr(request.state, "workspace", None) or {}
    if ws.get("role") == "viewer":
        raise HTTPException(status_code=403, detail="Viewer role is read-only in this workspace")


@router.get("")
async def list_station_index(q: str = "", category: str = "") -> dict[str, Any]:
    store = load_workspace_station_store()
    entries = get_active_entries()

    query = (q or "").strip().lower()
    cat = (category or "").strip().lower()

    filtered = entries
    if cat and cat != "all":
        filtered = [e for e in filtered if str(e.get("category") or "").lower() == cat]
    if query:
        filtered = [
            e
            for e in filtered
            if query in " ".join(
                [
                    str(e.get("name") or ""),
                    str(e.get("street") or ""),
                    str(e.get("sta_from") or ""),
                    str(e.get("sta_to") or ""),
                    str(e.get("brine_from") or ""),
                    str(e.get("brine_to") or ""),
                    str(e.get("sheets") or ""),
                    str(e.get("notes") or ""),
                    " ".join(str(a) for a in (e.get("aliases") or [])),
                ]
            ).lower()
        ]

    custom_count = len(store.get("custom_entries") or [])
    builtin_count = len(MCN_BUILTIN_ENTRIES) if store.get("use_mcn_builtin") else 0

    return {
        "entries": filtered,
        "total": len(filtered),
        "all_total": len(entries),
        "custom_count": custom_count,
        "builtin_count": builtin_count,
        "mcn_available_count": len(MCN_BUILTIN_ENTRIES),
        "use_mcn_builtin": bool(store.get("use_mcn_builtin")),
        "uploaded_plans": store.get("uploaded_plans") or [],
    }


@router.put("/settings")
async def update_station_index_settings(
    payload: StationSettingsPayload,
    request: Request,
) -> dict[str, Any]:
    _require_write_role(request)
    store = load_workspace_station_store()
    store["use_mcn_builtin"] = bool(payload.use_mcn_builtin)
    save_workspace_station_store(store)
    return await list_station_index()


@router.post("/entries", status_code=201)
async def create_station_entry(
    payload: StationEntryPayload,
    request: Request,
) -> dict[str, Any]:
    _require_write_role(request)
    clean_name = (payload.name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Location or structure name is required")

    store = load_workspace_station_store()
    entry = {
        "id": f"custom-{uuid.uuid4().hex[:10]}",
        "name": clean_name,
        "category": (payload.category or "custom").strip() or "custom",
        "sta_from": (payload.sta_from or "").strip(),
        "sta_to": (payload.sta_to or "").strip(),
        "brine_from": (payload.brine_from or "").strip(),
        "brine_to": (payload.brine_to or "").strip(),
        "street": (payload.street or "").strip(),
        "cross_from": (payload.cross_from or "").strip(),
        "cross_to": (payload.cross_to or "").strip(),
        "sheets": (payload.sheets or "").strip(),
        "aliases": [a.strip() for a in (payload.aliases or []) if a and a.strip()],
        "notes": (payload.notes or "").strip(),
        "builtin": False,
    }
    store.setdefault("custom_entries", []).insert(0, entry)
    save_workspace_station_store(store)
    logger.info("[station-index] Created entry %s (%s)", entry["id"], clean_name)
    return {"status": "created", "entry": entry}


@router.put("/entries/{entry_id}")
async def update_station_entry(
    entry_id: str,
    payload: StationEntryPayload,
    request: Request,
) -> dict[str, Any]:
    _require_write_role(request)
    clean_name = (payload.name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Location or structure name is required")

    store = load_workspace_station_store()
    custom_list: list[dict[str, Any]] = store.setdefault("custom_entries", [])

    updated = {
        "id": entry_id,
        "name": clean_name,
        "category": (payload.category or "custom").strip() or "custom",
        "sta_from": (payload.sta_from or "").strip(),
        "sta_to": (payload.sta_to or "").strip(),
        "brine_from": (payload.brine_from or "").strip(),
        "brine_to": (payload.brine_to or "").strip(),
        "street": (payload.street or "").strip(),
        "cross_from": (payload.cross_from or "").strip(),
        "cross_to": (payload.cross_to or "").strip(),
        "sheets": (payload.sheets or "").strip(),
        "aliases": [a.strip() for a in (payload.aliases or []) if a and a.strip()],
        "notes": (payload.notes or "").strip(),
        "builtin": False,
    }

    idx = next((i for i, e in enumerate(custom_list) if e.get("id") == entry_id), -1)
    if idx >= 0:
        custom_list[idx] = updated
    else:
        # Allows overriding a built-in entry cleanly in this workspace
        custom_list.insert(0, updated)

    save_workspace_station_store(store)
    return {"status": "updated", "entry": updated}


@router.delete("/entries/{entry_id}")
async def delete_station_entry(entry_id: str, request: Request) -> dict[str, Any]:
    _require_write_role(request)
    store = load_workspace_station_store()
    custom_list: list[dict[str, Any]] = store.get("custom_entries") or []
    next_list = [e for e in custom_list if e.get("id") != entry_id]
    if len(next_list) == len(custom_list):
        raise HTTPException(
            status_code=404,
            detail="Custom entry not found. Built-in MCN entries can be turned off with the MCN toggle.",
        )
    store["custom_entries"] = next_list
    save_workspace_station_store(store)
    return {"status": "deleted", "id": entry_id}


@router.post("/resolve")
async def resolve_stations(payload: StationResolvePayload) -> dict[str, Any]:
    return match_locations_in_text(payload.text, pipe_hint=payload.pipe_hint)


PLAN_READ_PROMPT = """You are a licensed civil construction Resident Engineer reading engineering plan sheets to build a permanent Project Station & Landmark Index.

Read every rendered plan sheet carefully — including title blocks, sheet numbers, street labels, cross-street intersections, matchlines, station ticks, parks/bridges/tunnels/casings, vaults, manholes/manways, cathodic protection test stations, curb ramp location tables, and traffic loop schedules.

Do NOT guess or invent any station number. Only transcribe stations and sheet numbers that are visibly printed on the sheets.

For every distinct street segment, intersection, landmark, park, bridge/tunnel, vault, manhole/manway, test station, curb ramp group, or loop intersection you see, write one plain-text record:
SHEET: <sheet number such as C-12 or G-04>
NAME: <clear location or structure name>
CATEGORY: <park_tunnel | street_segment | intersection | vault | manway | cp_station | curb_ramp | traffic_loops>
STREET: <primary street name>
CROSS_FROM: <starting cross street or limit if shown>
CROSS_TO: <ending cross street or limit if shown>
PRIMARY_STA_FROM: <Sta XX+XX.XX as printed>
PRIMARY_STA_TO: <Sta XX+XX.XX if a range, or blank if a single point>
SECONDARY_STA_FROM: <second parallel pipe station if dual-pipe job, else blank>
SECONDARY_STA_TO: <second parallel pipe end station if dual-pipe job, else blank>
ALIASES: <comma-separated short names inspectors would say out loud>
NOTES: <pipe size, structure detail, or ramp/loop numbers shown>
---"""

PLAN_JSON_PROMPT = """Convert the verified plan-sheet station transcription below into structured JSON.
Do NOT invent or extrapolate any station numbers that are not in the transcription.
Format every station with a leading "Sta " prefix, keeping all decimals as written.

TRANSCRIPTION:
---
{pass1_text}
---

Return JSON in this exact shape:
{{
  "entries": [
    {{
      "name": "Location or Structure Name",
      "category": "street_segment",
      "sta_from": "Sta 10+00",
      "sta_to": "Sta 18+50",
      "brine_from": "",
      "brine_to": "",
      "street": "Main St",
      "cross_from": "1st Ave",
      "cross_to": "4th Ave",
      "sheets": "C-05",
      "aliases": ["main st 1st to 4th", "main and 1st"],
      "notes": "16-inch DIP water main"
    }}
  ]
}}"""


@router.post("/upload-plans")
async def upload_plan_drawings(
    request: Request,
    file: UploadFile = File(...),
    page_from: int = Form(1),
    page_to: int = Form(0),
) -> dict[str, Any]:
    """
    Upload a contract Plan Set PDF and extract station spreads automatically using
    Gemini 4 Carbon (with automatic fallback to Gemini 4 Hydrogen on Free-tier keys).
    Processes pages in batches of 10 at 175 DPI so multi-sheet sets never drop pages.
    """
    _require_write_role(request)
    filename = file.filename or "plans.pdf"
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Upload a PDF plan set (.pdf)")

    raw_bytes = await file.read()
    if len(raw_bytes) < 100:
        raise HTTPException(status_code=400, detail="Uploaded PDF is empty")

    client, model_name = get_gemini_client(deep=True, as_http_exception=True)

    try:
        import fitz
        from google.genai import types as genai_types
    except ImportError as exc:
        raise HTTPException(status_code=500, detail=f"Missing PDF/AI dependency: {exc}") from exc

    doc = fitz.open(stream=raw_bytes, filetype="pdf")
    total_pdf_pages = len(doc)
    if total_pdf_pages == 0:
        doc.close()
        raise HTTPException(status_code=400, detail="PDF contains 0 pages")

    start_p = max(1, int(page_from or 1))
    end_p = int(page_to) if int(page_to or 0) > 0 else total_pdf_pages
    end_p = min(end_p, total_pdf_pages)
    if start_p > end_p:
        doc.close()
        raise HTTPException(status_code=400, detail=f"Invalid page range {start_p}..{end_p} (PDF has {total_pdf_pages} pages)")

    page_indices = list(range(start_p - 1, end_p))
    BATCH_SIZE = 10
    pass1_chunks: list[str] = []

    try:
        for b_start in range(0, len(page_indices), BATCH_SIZE):
            batch_idxs = page_indices[b_start : b_start + BATCH_SIZE]
            img_parts: list[Any] = []
            for pidx in batch_idxs:
                pix = doc[pidx].get_pixmap(dpi=175, alpha=False)
                jpg = pix.tobytes("jpeg", jpg_quality=85)
                img_parts.append(genai_types.Part.from_bytes(data=jpg, mime_type="image/jpeg"))

            logger.info(
                "[station-index] Plan upload Pass 1 (%s): pages %d..%d of %d",
                model_name,
                batch_idxs[0] + 1,
                batch_idxs[-1] + 1,
                total_pdf_pages,
            )
            p1_resp = call_gemini_with_retry(
                client,
                model_name,
                contents=[PLAN_READ_PROMPT] + img_parts,
                config=genai_types.GenerateContentConfig(
                    thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
                    max_output_tokens=32768,
                ),
            )
            txt = (getattr(p1_resp, "text", None) or "").strip()
            if txt:
                pass1_chunks.append(txt)
    finally:
        doc.close()

    combined_pass1 = "\n\n".join(pass1_chunks).strip()
    if not combined_pass1:
        raise HTTPException(status_code=502, detail="No station data could be read from the uploaded PDF pages.")

    p2_resp = call_gemini_with_retry(
        client,
        model_name,
        contents=[PLAN_JSON_PROMPT.format(pass1_text=combined_pass1)],
        config=genai_types.GenerateContentConfig(
            thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
            response_mime_type="application/json",
            max_output_tokens=65536,
        ),
    )
    parsed = _clean_json(getattr(p2_resp, "text", None) or "{}")
    raw_entries = parsed.get("entries") or []

    store = load_workspace_station_store()
    custom_list: list[dict[str, Any]] = store.setdefault("custom_entries", [])
    existing_keys = {
        f"{str(e.get('name') or '').strip().lower()}|{str(e.get('sta_from') or '').strip().lower()}"
        for e in custom_list
    }

    added_entries: list[dict[str, Any]] = []
    for item in raw_entries:
        if not isinstance(item, dict):
            continue
        nm = str(item.get("name") or "").strip()
        sf = str(item.get("sta_from") or "").strip()
        if not nm or not sf:
            continue
        dedup_k = f"{nm.lower()}|{sf.lower()}"
        if dedup_k in existing_keys:
            continue
        existing_keys.add(dedup_k)
        new_e = {
            "id": f"plan-{uuid.uuid4().hex[:10]}",
            "name": nm,
            "category": str(item.get("category") or "street_segment").strip() or "street_segment",
            "sta_from": sf,
            "sta_to": str(item.get("sta_to") or "").strip(),
            "brine_from": str(item.get("brine_from") or "").strip(),
            "brine_to": str(item.get("brine_to") or "").strip(),
            "street": str(item.get("street") or "").strip(),
            "cross_from": str(item.get("cross_from") or "").strip(),
            "cross_to": str(item.get("cross_to") or "").strip(),
            "sheets": str(item.get("sheets") or "").strip(),
            "aliases": [str(a).strip() for a in (item.get("aliases") or []) if str(a).strip()],
            "notes": str(item.get("notes") or "").strip(),
            "builtin": False,
        }
        custom_list.append(new_e)
        added_entries.append(new_e)

    store.setdefault("uploaded_plans", []).insert(
        0,
        {
            "filename": filename,
            "pages_scanned": f"{start_p}-{end_p} of {total_pdf_pages}",
            "entries_added": len(added_entries),
            "model_used": model_name,
            "uploaded_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    save_workspace_station_store(store)
    logger.info(
        "[station-index] Extracted %d new station entries from %s (%d..%d) using %s",
        len(added_entries),
        filename,
        start_p,
        end_p,
        model_name,
    )
    return {
        "status": "indexed",
        "filename": filename,
        "pages_scanned": len(page_indices),
        "total_pdf_pages": total_pdf_pages,
        "entries_added": len(added_entries),
        "model_used": model_name,
        "added": added_entries,
    }
