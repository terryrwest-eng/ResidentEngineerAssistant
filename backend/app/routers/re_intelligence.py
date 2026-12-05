"""
Resident Engineer Intelligence Router — RE Superpowers #2 through #7.

Endpoints:
  GET  /api/re/continuity                  → Upgrade #2: Prior-shift continuity & 1-click carry-over
  POST /api/re/analyze-photos/{report_date}→ Upgrade #3: Scan uploaded Timemark field photos into report
  POST /api/re/audit-report                → Upgrade #4 & #6: Senior RE & DRB Audit + Claim Shield
  POST /api/re/merge-document              → Upgrade #5: Drop-in Kleinfelder / Weld / Asphalt / Concrete PDF
  POST /api/re/extract-trackers            → Upgrade #7: Extract quantities/ramps/loops/punch/redlines
  POST /api/re/commit-trackers             → Upgrade #7: Save selected tracker items with deduplication
"""

from __future__ import annotations

import json
import logging
import mimetypes
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel

from app.core.auth import require_user
from app.core.config import GEMINI_THINKING_LEVEL
from app.core.gemini_client import call_gemini_with_retry, get_gemini_client
from app.core.paths import photos_dir
from app.routers.ai import _clean_json, _clean_summary_bullets, _convert_heic_to_jpeg
from app.routers.trackers import _calc_percent, _load as _load_tracker, _save as _save_tracker
from app.services.database import get_report, list_reports
from app.services.spec_reference import build_spec_prompt_context
from app.services.station_index import (
    _workspace_looks_like_mcn,
    build_station_prompt_context,
    enrich_activities_with_stations,
    match_locations_in_text,
)
from app.services.summary_format import INSPECTOR_VOICE_RULES, clean_inspector_prose

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/re",
    tags=["re-intelligence"],
    dependencies=[Depends(require_user)],
)

_ALLOWED_PHOTO_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".gif", ".bmp"}


# ─────────────────────────────────────────────────────────────────────────────
# UPGRADE #2 — YESTERDAY-TO-TODAY CONTINUITY & CARRY-OVER STRIP
# ─────────────────────────────────────────────────────────────────────────────

_TEMP_CONDITION_PATTERNS = [
    ("Steel / Trench Plates Left in Roadway", re.compile(r"\b(?:steel\s+plates?|trench\s+plates?|plated\s+over|set\s+plates?)\b", re.IGNORECASE)),
    ("Temporary Cold Mix / Temp AC", re.compile(r"\b(?:cold\s+mix|temp(?:orary)?\s+ac|temp(?:orary)?\s+paving|temp\s+patch)\b", re.IGNORECASE)),
    ("Traffic Control Left Standing", re.compile(r"\b(?:left\s+standing|tc\s+remained|closure\s+remained|delineators\s+left|k-rail)\b", re.IGNORECASE)),
    ("Open Trench / Active Shoring", re.compile(r"\b(?:shoring\s+remained|trench\s+box\s+left|open\s+excavation)\b", re.IGNORECASE)),
]

_PENDING_TEST_PATTERNS = re.compile(
    r"\b(?:fail(?:ed|ing)?\s+compaction|re-?test|hold\s+point|non-?conform|rejected\s+load|deficient)\b",
    re.IGNORECASE,
)


@router.get("/continuity")
async def get_continuity_brief(report_date: str = "", limit_days: int = 5) -> dict[str, Any]:
    """
    Scan the most recent workspace reports before `report_date` and surface:
      - Prior shift date & active crews/locations/stopping stations
      - Unresolved field items (steel plates, temp cold mix, standing TC, pending re-tests)
      - Clean 1-click carry-over activity skeletons (crews & equipment kept, summary blank)
    """
    anchor_str = (report_date or "").strip()[:10]
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", anchor_str):
        anchor_str = datetime.now().strftime("%Y-%m-%d")

    try:
        anchor_dt = datetime.strptime(anchor_str, "%Y-%m-%d").date()
        prev_to = (anchor_dt - timedelta(days=1)).isoformat()
        prev_from = (anchor_dt - timedelta(days=21)).isoformat()
    except ValueError:
        prev_to = anchor_str
        prev_from = ""

    index_rows = list_reports(
        limit=max(1, min(limit_days, 10)),
        date_from=prev_from or None,
        date_to=prev_to or None,
    )
    if not index_rows:
        return {
            "has_prior": False,
            "latest_date": "",
            "recent_dates": [],
            "active_locations": [],
            "open_field_items": [],
            "pending_followups": [],
            "carry_over_activities": [],
        }

    recent_dates: list[str] = []
    active_locations: list[dict[str, Any]] = []
    open_field_items: list[dict[str, str]] = []
    pending_followups: list[dict[str, str]] = []
    carry_over_activities: list[dict[str, Any]] = []

    for idx, row in enumerate(index_rows):
        full = get_report(str(row.get("id") or ""))
        if not full:
            continue
        rdate = str((full.get("general") or {}).get("report_date") or row.get("report_date") or "")
        if rdate and rdate not in recent_dates:
            recent_dates.append(rdate)

        acts = full.get("activities") or []
        for act in acts:
            if not isinstance(act, dict):
                continue
            wa = str(act.get("work_area") or "").strip()
            sta = str(act.get("stations") or "").strip()
            summ = str(act.get("summary") or act.get("summary_html") or "").strip()
            mp = act.get("manpower") or []
            eq = act.get("equipment") or []
            companies = sorted(
                {
                    str(r.get("company") or "").strip()
                    for r in (mp + eq)
                    if isinstance(r, dict) and str(r.get("company") or "").strip()
                }
            )
            crew_total = sum(int(float(r.get("qty") or 0)) for r in mp if isinstance(r, dict))

            # Most recent report populates active locations & 1-click carry-over skeletons
            if idx == 0 and (wa or crew_total > 0):
                active_locations.append(
                    {
                        "date": rdate,
                        "work_area": wa or "Unnamed Location",
                        "stations": sta,
                        "companies": companies,
                        "crew_count": crew_total,
                        "equipment_count": len(eq),
                    }
                )
                carry_over_activities.append(
                    {
                        "work_area": wa,
                        "stations": sta,
                        "summary": "",
                        "manpower": [
                            {**r, "id": str(uuid.uuid4())}
                            for r in mp
                            if isinstance(r, dict)
                        ],
                        "equipment": [
                            {**r, "id": str(uuid.uuid4())}
                            for r in eq
                            if isinstance(r, dict)
                        ],
                        "extra_work_manpower": [],
                        "extra_work_equipment": [],
                        "consultant_manpower": [
                            {**r, "id": str(uuid.uuid4())}
                            for r in (act.get("consultant_manpower") or [])
                            if isinstance(r, dict)
                        ],
                    }
                )

            # Scan last few reports for temporary plates/cold mix/standing TC & failed/re-test items
            for label, pat in _TEMP_CONDITION_PATTERNS:
                if pat.search(summ):
                    open_field_items.append(
                        {
                            "date": rdate,
                            "location": wa or sta or "Site",
                            "stations": sta,
                            "item": label,
                        }
                    )
            if _PENDING_TEST_PATTERNS.search(summ):
                for line in summ.splitlines():
                    if _PENDING_TEST_PATTERNS.search(line):
                        pending_followups.append(
                            {
                                "date": rdate,
                                "location": wa or sta or "Site",
                                "detail": line.lstrip("•- ").strip(),
                            }
                        )

    # Deduplicate open_field_items by (item, location) keeping newest
    dedup_open: list[dict[str, str]] = []
    seen_open: set[str] = set()
    for it in open_field_items:
        k = f"{it['item']}|{it['location']}"
        if k not in seen_open:
            seen_open.add(k)
            dedup_open.append(it)

    return {
        "has_prior": len(recent_dates) > 0,
        "latest_date": recent_dates[0] if recent_dates else "",
        "recent_dates": recent_dates,
        "active_locations": active_locations,
        "open_field_items": dedup_open,
        "pending_followups": pending_followups,
        "carry_over_activities": carry_over_activities,
    }


# ─────────────────────────────────────────────────────────────────────────────
# UPGRADE #3 — READ UPLOADED FIELD PHOTOS STRAIGHT INTO THE REPORT
# ─────────────────────────────────────────────────────────────────────────────

PHOTO_PASS1_PROMPT = """You are a Resident Engineer inspecting today's shift photographs to make sure nothing observed on site is missed in the daily report.

CRITICAL PHOTO STAMP RULES:
1. READ THE CLOCK TIME, DATE, STREET ADDRESS, GPS COORDINATES, AND COMPASS HEADING BURNED VISUALLY INTO EACH PHOTOGRAPH.
2. NEVER take the time of day from the image filename: Timemark filenames use a 12-hour clock with no AM or PM, so 04.46.49 in a filename is 4:46 PM on the stamp, and PXL filenames are in UTC seven hours ahead of Pacific time. Always read the stamp printed on the image pixels.
3. If an image shows an "AI-generated content" watermark from Google Photos enhancement or a corrupted stamp, flag WATERMARK_WARNING: YES so it is never relied on as evidence.
4. Read any visible delivery tickets, concrete/asphalt batch tickets, nuclear density gauge screens, hydrostatic pressure gauges, pipe piece marks, curb ramp numbers, vault numbers, traffic control signs, contractor trucks/vests, and active equipment.

For EVERY photograph in this batch, output one block in plain text:
PHOTO: <exact filename provided>
STAMP_TIME: <time read off the visual stamp, e.g. 4:46 PM, or NONE if unstamped>
STAMP_LOCATION: <street/city/GPS read off the visual stamp, or NONE>
WATERMARK_WARNING: <YES or NO>
CONTRACTOR_AND_EQUIPMENT: <companies, trucks, machines, shoring, or crews visible>
WORK_OBSERVED: <specific construction activity or site condition shown>
TICKETS_OR_GAUGES: <any numbers on tickets, gauges, pipe marks, or NONE>
---"""

PHOTO_PASS2_PROMPT = (
    """Convert the verified field photograph observations below into structured JSON and cross-check them against the activities already written in today's report.

RULES:
1. Flag any work location, subcontractor, delivery ticket, gauge reading, or field operation visible in the photographs that is NOT yet covered in CURRENT REPORT ACTIVITIES.
2. Write every suggested_bullet in the Resident Engineer's direct active past-tense field voice with zero parentheses anywhere in the sentence.
3. Never invent numbers, stations, or company names that were not seen in the photo observations or matched in the PROJECT DRAWING STATION INDEX below.
4. Flag any photograph where WATERMARK_WARNING was YES.

"""
    + INSPECTOR_VOICE_RULES
    + """
{station_context}

CURRENT REPORT ACTIVITIES:
{activities_json}

VERIFIED PHOTO OBSERVATIONS:
---
{pass1_text}
---

Return JSON in this exact shape:
{{
  "photo_observations": [
    {{
      "filename": "exact filename",
      "stamp_time": "time from visual stamp or empty",
      "stamp_location": "street or GPS from stamp",
      "watermark_warning": false,
      "work_observed": "plain description of what the photo shows",
      "contractors_equipment": "companies and equipment visible",
      "tickets_or_gauges": "readings or empty",
      "matched_stations": "Sta XX+XX if matched or empty",
      "already_in_report": true
    }}
  ],
  "missed_work_items": [
    {{
      "location": "Location - Company - Work Type",
      "stations": "Sta XX+XX to Sta YY+YY or empty",
      "target_activity_id": "existing activity id if it belongs in an open activity, or empty for new activity",
      "photo_filenames": ["photo1.jpg"],
      "suggested_bullet": "• Direct past-tense Resident Engineer bullet with zero parentheses."
    }}
  ],
  "ticket_and_gauge_readings": [
    {{
      "filename": "photo.jpg",
      "reading": "exact ticket, mix, psi, or density reading"
    }}
  ]
}}"""
)


class AnalyzePhotosRequest(BaseModel):
    activities: list[dict[str, Any]] = []


@router.post("/analyze-photos/{report_date}")
async def analyze_report_photos(
    report_date: str,
    payload: AnalyzePhotosRequest,
) -> dict[str, Any]:
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", (report_date or "").strip()):
        raise HTTPException(status_code=400, detail="report_date must be YYYY-MM-DD")

    folder = os.path.abspath(os.path.join(photos_dir(), report_date.strip()))
    if not os.path.isdir(folder):
        raise HTTPException(
            status_code=400,
            detail=f"No uploaded field photos found for {report_date}. Upload photos in Daily Field Photos first.",
        )

    photo_files = [
        f
        for f in sorted(os.listdir(folder))
        if not f.startswith(".")
        and not f.startswith("_")
        and not f.endswith(".tmp")
        and os.path.splitext(f)[1].lower() in _ALLOWED_PHOTO_EXTS
        and os.path.isfile(os.path.join(folder, f))
    ]
    if not photo_files:
        raise HTTPException(status_code=400, detail=f"No image files found in Daily Field Photos for {report_date}.")

    client, model_name = get_gemini_client(deep=False, as_http_exception=True)
    from google.genai import types as genai_types

    # Read EVERY photo on the date in batches of 10 (zero photos skipped!)
    BATCH_SIZE = 10
    pass1_blocks: list[str] = []
    for b_idx in range(0, len(photo_files), BATCH_SIZE):
        batch_names = photo_files[b_idx : b_idx + BATCH_SIZE]
        parts: list[Any] = [genai_types.Part.from_text(text=PHOTO_PASS1_PROMPT)]
        for fname in batch_names:
            fpath = os.path.join(folder, fname)
            with open(fpath, "rb") as fh:
                raw_bytes = fh.read()
            ext = os.path.splitext(fname)[1].lower()
            if ext in (".heic", ".heif"):
                raw_bytes = _convert_heic_to_jpeg(raw_bytes)
                mime = "image/jpeg"
            else:
                guessed, _ = mimetypes.guess_type(fname)
                mime = guessed or "image/jpeg"
            parts.append(genai_types.Part.from_text(text=f"\nFILENAME: {fname}"))
            parts.append(genai_types.Part.from_bytes(data=raw_bytes, mime_type=mime))

        logger.info(
            "[re-photos] Pass 1 reading photos %d..%d of %d for %s",
            b_idx + 1,
            b_idx + len(batch_names),
            len(photo_files),
            report_date,
        )
        p1_resp = call_gemini_with_retry(
            client,
            model_name,
            contents=[genai_types.Content(role="user", parts=parts)],
            config=genai_types.GenerateContentConfig(
                thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
                max_output_tokens=32768,
            ),
        )
        txt = (getattr(p1_resp, "text", None) or "").strip()
        if txt:
            pass1_blocks.append(txt)

    full_pass1 = "\n\n".join(pass1_blocks).strip()
    station_ctx = build_station_prompt_context(full_pass1)
    compact_acts = [
        {
            "id": a.get("id", ""),
            "work_area": a.get("work_area", ""),
            "stations": a.get("stations", ""),
            "summary": a.get("summary") or a.get("summary_html") or "",
        }
        for a in (payload.activities or [])
        if isinstance(a, dict)
    ]

    p2_prompt = PHOTO_PASS2_PROMPT.format(
        station_context=station_ctx,
        activities_json=json.dumps(compact_acts, indent=2),
        pass1_text=full_pass1,
    )
    p2_resp = call_gemini_with_retry(
        client,
        model_name,
        contents=[p2_prompt],
        config=genai_types.GenerateContentConfig(
            thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
            response_mime_type="application/json",
            max_output_tokens=32768,
        ),
    )
    parsed = _clean_json(getattr(p2_resp, "text", None) or "{}")

    missed = parsed.get("missed_work_items") or []
    for item in missed:
        if isinstance(item, dict) and item.get("suggested_bullet"):
            item["suggested_bullet"] = _clean_summary_bullets(str(item["suggested_bullet"]))
            if not item.get("stations"):
                loc_res = match_locations_in_text(f"{item.get('location', '')} {item['suggested_bullet']}")
                if loc_res["matches"] and not loc_res["ambiguous_corridors"]:
                    item["stations"] = loc_res["matches"][0]["resolved_stations"]

    return {
        "report_date": report_date,
        "photos_scanned": len(photo_files),
        "model_used": model_name,
        "photo_observations": parsed.get("photo_observations") or [],
        "missed_work_items": missed,
        "ticket_and_gauge_readings": parsed.get("ticket_and_gauge_readings") or [],
    }


# ─────────────────────────────────────────────────────────────────────────────
# UPGRADES #4 & #6 — PRE-SUBMIT SENIOR RE & DRB AUDIT + CLAIM SHIELD
# ─────────────────────────────────────────────────────────────────────────────

_CLAIM_TRIGGER_RE = re.compile(
    r"\b(?:extra\s+work|t\s*&\s*m|time\s+and\s+material|water\s*line\s+break|water\s+main\s+break|"
    r"utility\s+(?:strike|conflict|hit)|unmarked\s+(?:utility|line|conduit)|differing\s+site|"
    r"stand\s*by|standing\s+by|idled?|down\s*time|rejected\s+load|shut\s*down|stop\s+work)\b",
    re.IGNORECASE,
)

_PLACEMENT_NEEDS_TEST_RE = re.compile(
    r"\b(?:backfill(?:ed|ing)?|subgrade|aggregate\s+base|cmb|paving|paved|hma|poured\s+concrete|placed\s+concrete)\b",
    re.IGNORECASE,
)
_HAS_TEST_INFO_RE = re.compile(
    r"\b(?:\d{2,3}(?:\.\d+)?\s*%|compaction\s+test|kleinfelder|nuclear\s+gauge|proctor|psi|560-c-3250|slump|cylinders|clsm|slurry)\b",
    re.IGNORECASE,
)
_NEEDS_QTY_RE = re.compile(
    r"\b(?:installed|laid|poured|paved|excavated|sawcut|saw-cut|milled|ground)\b",
    re.IGNORECASE,
)
_HAS_QTY_RE = re.compile(
    r"\b\d+(?:\.\d+)?\s*(?:lf|linear\s+feet|feet|ft|tons?|tn|cy|cubic\s+yards?|sf|sq\s*ft|loops?|ramps?|joints?|spools?|segments?|loads?)\b",
    re.IGNORECASE,
)

DRB_DEEP_AUDIT_PROMPT = """You are a 25-year Senior Resident Engineer and Dispute Review Board advisor reviewing a draft daily construction report before submission.

Review the report JSON below for any subtle factual contradictions, contractor blame/claims accidentally stated as Resident Engineer findings, ambiguous timelines, or liability exposure.
Do NOT repeat deterministic formatting checks already listed in EXISTING DETERMINISTIC FINDINGS.
If nothing additional stands out, return an empty array. Do NOT invent nitpicks.

EXISTING DETERMINISTIC FINDINGS:
{existing_findings}

REPORT JSON:
{report_json}

Return JSON ONLY:
{{
  "deep_findings": [
    {{
      "severity": "high|medium|low",
      "category": "drb_liability|contradiction|completeness",
      "activity_id": "activity id or empty for report-level",
      "title": "Short plain headline",
      "detail": "One or two plain sentences explaining the exact risk and what fact to clarify."
    }}
  ]
}}"""


class AuditReportRequest(BaseModel):
    report: dict[str, Any]
    run_deep_ai: bool = True


@router.post("/audit-report")
async def audit_report_pre_submit(payload: AuditReportRequest) -> dict[str, Any]:
    report = payload.report or {}
    general = report.get("general") or {}
    activities = [a for a in (report.get("activities") or []) if isinstance(a, dict)]
    is_mcn = _workspace_looks_like_mcn()

    findings: list[dict[str, Any]] = []
    claim_shields: list[dict[str, Any]] = []

    if not str(general.get("report_date") or "").strip():
        findings.append({
            "id": "gen-no-date",
            "severity": "high",
            "category": "header",
            "activity_id": "",
            "title": "Report Date is blank",
            "detail": "Set the Report Date in General Info before exporting or syncing to PMWeb.",
        })

    if not activities:
        findings.append({
            "id": "no-activities",
            "severity": "high",
            "category": "completeness",
            "activity_id": "",
            "title": "Report has zero activities",
            "detail": "Add at least one site activity or non-working shift note before submitting.",
        })

    all_companies_on_report: set[str] = set()

    for idx, act in enumerate(activities):
        aid = str(act.get("id") or f"act-{idx}")
        label = str(act.get("work_area") or f"Activity {idx + 1}").strip()
        stations = str(act.get("stations") or "").strip()
        summary = str(act.get("summary") or act.get("summary_html") or "").strip()
        mp = [r for r in (act.get("manpower") or []) if isinstance(r, dict)]
        eq = [r for r in (act.get("equipment") or []) if isinstance(r, dict)]
        ew_mp = [r for r in (act.get("extra_work_manpower") or []) if isinstance(r, dict)]
        ew_eq = [r for r in (act.get("extra_work_equipment") or []) if isinstance(r, dict)]

        for r in mp + eq + ew_mp + ew_eq:
            comp = str(r.get("company") or "").strip()
            if comp:
                all_companies_on_report.add(comp.upper())

        # 1. Start / End Time check
        has_start_line = "start time:" in summary.lower()
        has_end_line = "end time:" in summary.lower()
        row_missing_hours = [
            r for r in (mp + eq)
            if (str(r.get("trade") or r.get("name") or "").strip()) and float(r.get("hours") or 0) <= 0
        ]
        if summary and (not has_start_line or not has_end_line):
            findings.append({
                "id": f"time-lines-{aid}",
                "severity": "medium",
                "category": "times",
                "activity_id": aid,
                "title": f"{label}: Missing Start Time or End Time header line",
                "detail": "Open the activity summary with 'Start Time: ...' and 'End Time: ...' on their own lines.",
            })
        if row_missing_hours:
            findings.append({
                "id": f"zero-hrs-{aid}",
                "severity": "high",
                "category": "resources",
                "activity_id": aid,
                "title": f"{label}: {len(row_missing_hours)} resource row(s) have 0 hours",
                "detail": "PMWeb drops or rejects resource rows with 0 hours. Stamp an End Time or enter hours.",
            })

        # 2. Station & Ambiguous Corridor check
        loc_res = match_locations_in_text(f"{label}\n{summary}")
        if not stations:
            if loc_res["matches"] and not loc_res["ambiguous_corridors"]:
                sug = loc_res["matches"][0]["resolved_stations"]
                findings.append({
                    "id": f"missing-sta-match-{aid}",
                    "severity": "medium",
                    "category": "stations",
                    "activity_id": aid,
                    "suggested_stations": sug,
                    "title": f"{label}: Stations box is blank — matched {sug}",
                    "detail": f"Drawing index matched {loc_res['matches'][0]['name']} ({sug}). Click Apply Station to fill it.",
                })
            elif loc_res["ambiguous_corridors"]:
                amb = loc_res["ambiguous_corridors"][0]
                findings.append({
                    "id": f"ambig-corridor-{aid}",
                    "severity": "medium",
                    "category": "stations",
                    "activity_id": aid,
                    "title": f"{label}: {amb['street']} named without cross street or station",
                    "detail": f"{amb['street']} spans several miles. Name the cross street or block ({amb['segments_hint']}).",
                })
            else:
                findings.append({
                    "id": f"missing-sta-{aid}",
                    "severity": "low",
                    "category": "stations",
                    "activity_id": aid,
                    "title": f"{label}: No station reference recorded",
                    "detail": "Add a station or cross-street limit if physical field work occurred.",
                })

        # 3. Backfill / Paving / Concrete missing test note
        if _PLACEMENT_NEEDS_TEST_RE.search(summary) and not _HAS_TEST_INFO_RE.search(summary):
            findings.append({
                "id": f"missing-test-{aid}",
                "severity": "medium",
                "category": "testing",
                "activity_id": aid,
                "title": f"{label}: Backfill, paving, or concrete noted without test or mix detail",
                "detail": "State whether compaction testing, concrete cylinders/class, or CLSM slurry applied, or note if no tester was on site.",
            })

        # 4. Physical installation missing numeric quantity
        if _NEEDS_QTY_RE.search(summary) and not _HAS_QTY_RE.search(summary):
            findings.append({
                "id": f"missing-qty-{aid}",
                "severity": "low",
                "category": "quantities",
                "activity_id": aid,
                "title": f"{label}: Work action described without numeric quantity",
                "detail": "Include linear feet, tons, cubic yards, square feet, or item count where measurable.",
            })

        # 5. Stray parentheses check (ignoring Digout `(172.58 tons)` and `1535(b)`)
        stripped_parens = re.sub(r"\(\d+(?:\.\d+)?\s*tons?\)", "", summary, flags=re.IGNORECASE)
        stripped_parens = re.sub(r"\b\d{3,5}\([a-z]\)", "", stripped_parens, flags=re.IGNORECASE)
        if "(" in stripped_parens or ")" in stripped_parens:
            findings.append({
                "id": f"parens-{aid}",
                "severity": "low",
                "category": "voice",
                "activity_id": aid,
                "title": f"{label}: Contains parentheses in narrative text",
                "detail": "Click Rewrite inside the activity to strip parentheticals into clean Resident Engineer prose.",
            })

        # 6. MCN-Specific Concrete Scope Split (AR Concrete vs Brino Builders)
        if is_mcn:
            combined_act_txt = f"{label}\n{summary}".lower()
            act_comps = " ".join(str(r.get("company") or "") for r in mp).lower()
            if ("brino" in combined_act_txt or "brino" in act_comps) and re.search(r"\b(?:curb\s+ramps?|cross\s+gutters?)\b", combined_act_txt):
                findings.append({
                    "id": f"mcn-brino-ramp-{aid}",
                    "severity": "high",
                    "category": "mcn_scope",
                    "activity_id": aid,
                    "title": f"{label}: Curb ramps or cross gutters attributed to Brino Builders",
                    "detail": "On MCN, AR Concrete pours curb ramps and cross gutters only; Brino Builders pours curb and gutter, bus pads, stamped concrete, sidewalk, and slab-on-grade. Confirm the subcontractor.",
                })
            if ("ar concrete" in combined_act_txt or "ar concrete" in act_comps) and re.search(r"\b(?:bus\s+pads?|stamped\s+concrete|slab[\s-]on[\s-]grade|sidewalk)\b", combined_act_txt) and not re.search(r"\b(?:curb\s+ramps?|cross\s+gutters?)\b", combined_act_txt):
                findings.append({
                    "id": f"mcn-ar-flatwork-{aid}",
                    "severity": "medium",
                    "category": "mcn_scope",
                    "activity_id": aid,
                    "title": f"{label}: Sidewalk, bus pad, or slab concrete attributed to AR Concrete",
                    "detail": "On MCN, AR Concrete pours curb ramps and cross gutters only; Brino Builders handles curb and gutter, bus pads, stamped concrete, sidewalk, and slab-on-grade. Confirm the subcontractor.",
                })

        # 7. UPGRADE #6 — Extra Work, Utility Conflict & Claim Shield
        trigger_match = _CLAIM_TRIGGER_RE.search(f"{label}\n{summary}")
        if trigger_match:
            low_s = summary.lower()
            has_clock = bool(re.search(r"\b\d{1,2}:\d{2}\s*(?:am|pm)\b", low_s))
            has_standby_disposition = bool(re.search(r"\b(?:idled?|stood\s+by|standby|re-?tasked|moved\s+to|remained\s+working|demobilized)\b", low_s))
            has_contract_ref = bool(re.search(r"\b(?:rfi|ticket|submittal|plan|sheet|marked|dig\s*alert|usa\s+mark|pothole|spec|change\s+order)\b", low_s))
            has_directive = bool(re.search(r"\b(?:directed|instructed|advised|notified|reminded|agreed\s+to\s+track|tracked\s+on\s+t&m)\b", low_s))

            missing_drb: list[str] = []
            if not has_clock:
                missing_drb.append("Exact clock time the conflict, break, or standby started and ended")
            if not has_standby_disposition:
                missing_drb.append("Which specific crew members and machines stood by idle versus were re-tasked to other contract work")
            if not has_contract_ref:
                missing_drb.append("Objective utility/plan reference such as DigAlert USA markings, plan sheet callout, or T&M ticket number")
            if not has_directive:
                missing_drb.append("Exact field direction given by the Resident Engineer or inspector")

            any_ew_flagged = (
                len(ew_mp) > 0
                or len(ew_eq) > 0
                or any(bool(r.get("is_extra_work")) for r in (mp + eq))
            )
            claim_shields.append({
                "activity_id": aid,
                "work_area": label,
                "trigger_phrase": trigger_match.group(0),
                "missing_drb_facts": missing_drb,
                "has_extra_work_rows_flagged": any_ew_flagged,
                "can_flag_rows": (not any_ew_flagged) and (len(mp) + len(eq) > 0),
            })

    # MCN Prime Supervision Check: Subcontractors working with zero OHLA/OHL presence
    if is_mcn and all_companies_on_report:
        has_ohla = any("OHL" in c for c in all_companies_on_report)
        if not has_ohla:
            findings.append({
                "id": "mcn-no-ohla",
                "severity": "medium",
                "category": "mcn_scope",
                "activity_id": "",
                "title": "Subcontractors recorded with zero OHLA prime personnel on report",
                "detail": "Check whether an OHLA superintendent, foreman, or safety representative was on site supervising subcontractor operations.",
            })

    deep_model_used = "deterministic-only"
    if payload.run_deep_ai and activities:
        try:
            client, model_name = get_gemini_client(deep=True, as_http_exception=False)
            from google.genai import types as genai_types

            deep_model_used = model_name
            compact_report = {
                "general": {
                    "report_date": general.get("report_date"),
                    "start_time": general.get("start_time"),
                    "end_time": general.get("end_time"),
                    "notes": general.get("notes"),
                },
                "activities": [
                    {
                        "id": a.get("id"),
                        "work_area": a.get("work_area"),
                        "stations": a.get("stations"),
                        "summary": a.get("summary") or a.get("summary_html"),
                        "manpower_count": len(a.get("manpower") or []),
                        "equipment_count": len(a.get("equipment") or []),
                    }
                    for a in activities
                ],
            }
            existing_titles = "\n".join(f"- {f['title']}" for f in findings) or "None"
            resp = call_gemini_with_retry(
                client,
                model_name,
                contents=[
                    DRB_DEEP_AUDIT_PROMPT.format(
                        existing_findings=existing_titles,
                        report_json=json.dumps(compact_report, indent=2),
                    )
                ],
                config=genai_types.GenerateContentConfig(
                    thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
                    response_mime_type="application/json",
                    max_output_tokens=8192,
                ),
            )
            ai_data = _clean_json(getattr(resp, "text", None) or "{}")
            for i, df in enumerate(ai_data.get("deep_findings") or []):
                if not isinstance(df, dict) or not df.get("title"):
                    continue
                findings.append({
                    "id": f"deep-{i}",
                    "severity": str(df.get("severity") or "medium").lower(),
                    "category": str(df.get("category") or "drb_liability"),
                    "activity_id": str(df.get("activity_id") or ""),
                    "title": str(df.get("title") or ""),
                    "detail": str(df.get("detail") or ""),
                })
        except Exception as exc:
            logger.warning("[re-audit] Deep AI pass skipped (%s) — returning deterministic findings", exc)

    sev_rank = {"high": 0, "medium": 1, "low": 2}
    findings.sort(key=lambda x: sev_rank.get(str(x.get("severity")), 1))

    return {
        "passed": len(findings) == 0 and all(len(cs["missing_drb_facts"]) == 0 for cs in claim_shields),
        "model_used": deep_model_used,
        "finding_count": len(findings),
        "findings": findings,
        "claim_shields": claim_shields,
    }


# ─────────────────────────────────────────────────────────────────────────────
# UPGRADE #5 — DROP-IN TEST REPORTS & MATERIAL TICKETS
# ─────────────────────────────────────────────────────────────────────────────

DOC_READ_PROMPT = """You are a Resident Engineer reading an uploaded field test report, inspection log, material delivery ticket, or subcontractor report.

Identify the document type:
- kleinfelder_compaction: nuclear density, soil, aggregate, or asphalt compaction report
- concrete_ticket_or_test: ready-mix batch ticket such as Cal Portland, or concrete slump, air, and cylinder test report
- weld_inspection: CWI visual, UT, or air-soap pipe weld inspection report
- asphalt_ticket: HMA plant batch ticket or paving tonnage summary such as RJ Noble
- sub_report_or_email: subcontractor daily summary email or field ticket

Transcribe EVERY factual figure on the document accurately in plain text:
- Date and time on site, arrival and departure times
- Inspector, technician, or firm name
- Exact locations, streets, stations, elevations, lift numbers, pipe piece marks, or joint numbers
- Every test number, wet and dry density, percent relative compaction, moisture percent, pass or fail status, concrete class and mix ID, ticket and load number, cubic yards, tons, slump, air percent, temperature, or weld test result.
Do NOT invent or round any number."""

DOC_MERGE_JSON_PROMPT = (
    """Convert the verified field document transcription below into a structured daily-report update.

RULES:
1. Match the document to an existing activity ID in CURRENT REPORT ACTIVITIES if that location/work is already open; otherwise set "target_activity_id" to "".
2. Write "bullets" in the Resident Engineer's direct active past-tense voice with zero parentheses anywhere in the bullets. Include all real test counts, pass/fail percentages, mix IDs, ticket/tonnage/CY totals, and stations from the document.
3. If an outside testing/inspection firm was on site such as Kleinfelder, Twining, CWI, or NDT, populate "consultant_manpower" with is_consultant: true and hours calculated from arrival/departure when shown.
4. Never fabricate any figure not present in the transcription.

"""
    + INSPECTOR_VOICE_RULES
    + """
{station_context}
{spec_context}

CURRENT REPORT ACTIVITIES:
{activities_json}

VERIFIED DOCUMENT TRANSCRIPTION:
---
{pass1_text}
---

Return JSON ONLY:
{{
  "doc_kind": "kleinfelder_compaction|concrete_ticket_or_test|weld_inspection|asphalt_ticket|sub_report_or_email",
  "document_summary": "One plain sentence summarizing what was extracted",
  "target_activity_id": "matching existing activity id or empty string for new activity",
  "proposed_work_area": "Location - Company - Work Type",
  "proposed_stations": "Sta XX+XX to Sta YY+YY or empty",
  "bullets": "• Bullet 1.\\n• Bullet 2.",
  "consultant_manpower": [
    {{"trade": "Geotechnical Inspector", "name": "", "company": "Kleinfelder Inc.", "qty": 1, "hours": 4, "start_time": "", "stop_time": "", "is_consultant": true}}
  ],
  "manpower": [],
  "equipment": []
}}"""
)


@router.post("/merge-document")
async def merge_field_document(
    file: UploadFile = File(...),
    activities_json: str = Form("[]"),
) -> dict[str, Any]:
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    try:
        current_activities = json.loads(activities_json or "[]")
        if not isinstance(current_activities, list):
            current_activities = []
    except json.JSONDecodeError:
        current_activities = []

    client, model_name = get_gemini_client(deep=False, as_http_exception=True)
    from google.genai import types as genai_types

    fname = file.filename or "document"
    lower_name = fname.lower()
    parts: list[Any] = [genai_types.Part.from_text(text=DOC_READ_PROMPT)]

    if lower_name.endswith(".pdf") or (file.content_type or "") == "application/pdf":
        import fitz

        doc = fitz.open(stream=raw_bytes, filetype="pdf")
        try:
            for pidx in range(len(doc)):
                pix = doc[pidx].get_pixmap(dpi=220, alpha=False)
                jpg = pix.tobytes("jpeg", jpg_quality=85)
                parts.append(genai_types.Part.from_bytes(data=jpg, mime_type="image/jpeg"))
        finally:
            doc.close()
    else:
        ext = os.path.splitext(lower_name)[1]
        if ext in (".heic", ".heif"):
            raw_bytes = _convert_heic_to_jpeg(raw_bytes)
            mime = "image/jpeg"
        else:
            guessed, _ = mimetypes.guess_type(fname)
            mime = file.content_type or guessed or "image/jpeg"
        parts.append(genai_types.Part.from_bytes(data=raw_bytes, mime_type=mime))

    p1_resp = call_gemini_with_retry(
        client,
        model_name,
        contents=[genai_types.Content(role="user", parts=parts)],
        config=genai_types.GenerateContentConfig(
            thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
            max_output_tokens=32768,
        ),
    )
    pass1_text = (getattr(p1_resp, "text", None) or "").strip()
    if not pass1_text:
        raise HTTPException(status_code=502, detail="Could not read text from the uploaded document.")

    station_ctx = build_station_prompt_context(pass1_text)
    spec_ctx = build_spec_prompt_context(pass1_text)
    compact_acts = [
        {
            "id": a.get("id", ""),
            "work_area": a.get("work_area", ""),
            "stations": a.get("stations", ""),
            "summary": a.get("summary") or a.get("summary_html") or "",
        }
        for a in current_activities
        if isinstance(a, dict)
    ]

    p2_resp = call_gemini_with_retry(
        client,
        model_name,
        contents=[
            DOC_MERGE_JSON_PROMPT.format(
                station_context=station_ctx,
                spec_context=spec_ctx,
                activities_json=json.dumps(compact_acts, indent=2),
                pass1_text=pass1_text,
            )
        ],
        config=genai_types.GenerateContentConfig(
            thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
            response_mime_type="application/json",
            max_output_tokens=16384,
        ),
    )
    data = _clean_json(getattr(p2_resp, "text", None) or "{}")
    if data.get("bullets"):
        data["bullets"] = _clean_summary_bullets(str(data["bullets"]))
    if not data.get("proposed_stations"):
        loc_res = match_locations_in_text(f"{data.get('proposed_work_area', '')}\n{data.get('bullets', '')}")
        if loc_res["matches"] and not loc_res["ambiguous_corridors"]:
            data["proposed_stations"] = loc_res["matches"][0]["resolved_stations"]

    data["filename"] = fname
    data["model_used"] = model_name
    return data


# ─────────────────────────────────────────────────────────────────────────────
# UPGRADE #7 — AUTO-SYNC INSTALLED QUANTITIES INTO PROJECT TRACKERS
# ─────────────────────────────────────────────────────────────────────────────

TRACKER_EXTRACT_PROMPT = """Extract measurable field progress, punch list items, and drawing redlines from this daily construction report so the Resident Engineer can log them into Project Trackers in one click.

RULES:
1. Extract ONLY items explicitly stated in the report below. Never invent numbers, dimensions, or bid items.
2. Put trench or pit excavation runs and pipe trench runs into "excavation".
3. Put measurable installed quantities such as pipe LF, HMA asphalt tons, concrete CY or SF, curb ramps poured, traffic loops installed, and valves or vaults set into "pay_items".
4. Put deficiencies, damaged items, failed tests needing repair, or walk-through fix items into "punch_list".
5. Put field alignment shifts, field-fit bevels or closures, unmarked utility relocations, or drawing discrepancies into "redlines".

REPORT DATE: {report_date}
ACTIVITIES:
{activities_json}

GENERAL NOTES:
{general_notes}

Return JSON ONLY:
{{
  "excavation": [
    {{
      "date": "{report_date}",
      "location": "street / work area",
      "station_from": "Sta XX+XX",
      "station_to": "Sta YY+YY",
      "length_lf": 0.0,
      "width_ft": 0.0,
      "depth_ft": 0.0,
      "soil_type": "",
      "notes": "short factual note"
    }}
  ],
  "pay_items": [
    {{
      "bid_item": "",
      "description": "e.g. Curb Ramps 292, 293, 296 Poured or HMA Paving",
      "unit": "LF|TON|CY|SF|EA",
      "installed_today": 0.0,
      "notes": "location and station reference"
    }}
  ],
  "punch_list": [
    {{
      "date_opened": "{report_date}",
      "location": "location / station",
      "description": "deficiency or repair needed",
      "assigned_to": "company name",
      "priority": "Medium",
      "notes": ""
    }}
  ],
  "redlines": [
    {{
      "date": "{report_date}",
      "sheet_number": "sheet if known or empty",
      "description": "field change or utility discrepancy",
      "location": "location",
      "station": "Sta XX+XX",
      "change_type": "Alignment|Elevation|Material|Other",
      "submitted_by": "",
      "notes": ""
    }}
  ]
}}"""


class ExtractTrackersRequest(BaseModel):
    report: dict[str, Any]


class CommitTrackersRequest(BaseModel):
    report_id: str
    report_date: str = ""
    excavation: list[dict[str, Any]] = []
    pay_items: list[dict[str, Any]] = []
    punch_list: list[dict[str, Any]] = []
    redlines: list[dict[str, Any]] = []


@router.post("/extract-trackers")
async def extract_tracker_candidates(payload: ExtractTrackersRequest) -> dict[str, Any]:
    report = payload.report or {}
    report_id = str(report.get("id") or "").strip()
    general = report.get("general") or {}
    report_date = str(general.get("report_date") or datetime.now().strftime("%Y-%m-%d"))
    activities = [
        {
            "work_area": a.get("work_area", ""),
            "stations": a.get("stations", ""),
            "summary": a.get("summary") or a.get("summary_html") or "",
        }
        for a in (report.get("activities") or [])
        if isinstance(a, dict)
    ]
    if not activities and not general.get("notes"):
        return {
            "already_synced": False,
            "excavation": [],
            "pay_items": [],
            "punch_list": [],
            "redlines": [],
        }

    # Check if this report_id already synced items previously
    already_synced = False
    if report_id:
        for tname in ("excavation", "pay_items", "punch_list", "redlines"):
            if any(r.get("source_report_id") == report_id for r in _load_tracker(tname)):
                already_synced = True
                break

    client, model_name = get_gemini_client(deep=False, as_http_exception=True)
    from google.genai import types as genai_types

    resp = call_gemini_with_retry(
        client,
        model_name,
        contents=[
            TRACKER_EXTRACT_PROMPT.format(
                report_date=report_date,
                activities_json=json.dumps(activities, indent=2),
                general_notes=str(general.get("notes") or ""),
            )
        ],
        config=genai_types.GenerateContentConfig(
            thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
            response_mime_type="application/json",
            max_output_tokens=16384,
        ),
    )
    data = _clean_json(getattr(resp, "text", None) or "{}")
    return {
        "already_synced": already_synced,
        "model_used": model_name,
        "excavation": data.get("excavation") or [],
        "pay_items": data.get("pay_items") or [],
        "punch_list": data.get("punch_list") or [],
        "redlines": data.get("redlines") or [],
    }


@router.post("/commit-trackers")
async def commit_tracker_items(
    payload: CommitTrackersRequest,
    request: Request,
) -> dict[str, Any]:
    ws = getattr(request.state, "workspace", None) or {}
    if ws.get("role") == "viewer":
        raise HTTPException(status_code=403, detail="Viewer role is read-only in this workspace")

    now = datetime.now(timezone.utc).isoformat()
    rid = (payload.report_id or "").strip()
    counts = {"excavation": 0, "pay_items": 0, "punch_list": 0, "redlines": 0}

    # 1. Excavation (dedup by source_report_id + location + station_from)
    if payload.excavation:
        exc_rows = _load_tracker("excavation")
        existing_sigs = {
            f"{r.get('source_report_id', '')}|{r.get('location', '')}|{r.get('station_from', '')}"
            for r in exc_rows
        }
        for item in payload.excavation:
            sig = f"{rid}|{item.get('location', '')}|{item.get('station_from', '')}"
            if rid and sig in existing_sigs:
                continue
            existing_sigs.add(sig)
            l_val = float(item.get("length_lf") or 0)
            w_val = float(item.get("width_ft") or 0)
            d_val = float(item.get("depth_ft") or 0)
            vol = round((l_val * w_val * d_val) / 27.0, 2) if (l_val > 0 and w_val > 0 and d_val > 0) else 0.0
            exc_rows.insert(
                0,
                {
                    "id": str(uuid.uuid4()),
                    "date": str(item.get("date") or payload.report_date or ""),
                    "location": str(item.get("location") or ""),
                    "station_from": str(item.get("station_from") or ""),
                    "station_to": str(item.get("station_to") or ""),
                    "length_lf": l_val,
                    "width_ft": w_val,
                    "depth_ft": d_val,
                    "volume_cy": vol,
                    "soil_type": str(item.get("soil_type") or ""),
                    "notes": str(item.get("notes") or ""),
                    "source_report_id": rid,
                    "created_at": now,
                    "updated_at": now,
                },
            )
            counts["excavation"] += 1
        _save_tracker("excavation", exc_rows)

    # 2. Pay Items (updates running_total on matching description+unit, or appends new item)
    if payload.pay_items:
        pay_rows = _load_tracker("pay_items")
        for item in payload.pay_items:
            desc = str(item.get("description") or "").strip()
            unit = str(item.get("unit") or "EA").strip().upper()
            qty_today = float(item.get("installed_today") or 0)
            if not desc:
                continue
            match_idx = next(
                (
                    i
                    for i, r in enumerate(pay_rows)
                    if str(r.get("description") or "").strip().lower() == desc.lower()
                    and str(r.get("unit") or "").strip().upper() == unit
                ),
                -1,
            )
            if match_idx >= 0:
                synced_ids = list(pay_rows[match_idx].get("synced_report_ids") or [])
                if rid and rid in synced_ids:
                    continue
                if rid:
                    synced_ids.append(rid)
                pay_rows[match_idx]["running_total"] = round(
                    float(pay_rows[match_idx].get("running_total") or 0) + qty_today, 2
                )
                pay_rows[match_idx]["percent_complete"] = _calc_percent(pay_rows[match_idx])
                pay_rows[match_idx]["earned_value"] = round(
                    pay_rows[match_idx]["running_total"] * float(pay_rows[match_idx].get("unit_price") or 0), 2
                )
                note_line = f"{payload.report_date}: +{qty_today} {unit} ({item.get('notes', '')})".strip()
                prev_notes = str(pay_rows[match_idx].get("notes") or "").strip()
                pay_rows[match_idx]["notes"] = f"{prev_notes}; {note_line}" if prev_notes else note_line
                pay_rows[match_idx]["synced_report_ids"] = synced_ids
                pay_rows[match_idx]["updated_at"] = now
            else:
                new_row = {
                    "id": str(uuid.uuid4()),
                    "bid_item": str(item.get("bid_item") or ""),
                    "description": desc,
                    "unit": unit,
                    "contract_qty": 0.0,
                    "unit_price": 0.0,
                    "running_total": qty_today,
                    "percent_complete": 0.0,
                    "contract_value": 0.0,
                    "earned_value": 0.0,
                    "notes": str(item.get("notes") or ""),
                    "source_report_id": rid,
                    "synced_report_ids": [rid] if rid else [],
                    "created_at": now,
                    "updated_at": now,
                }
                pay_rows.append(new_row)
            counts["pay_items"] += 1
        _save_tracker("pay_items", pay_rows)

    # 3. Punch List
    if payload.punch_list:
        punch_rows = _load_tracker("punch_list")
        existing_nums = [r.get("item_number", 0) for r in punch_rows if isinstance(r.get("item_number"), int)]
        next_num = (max(existing_nums) + 1) if existing_nums else 1
        existing_sigs = {f"{r.get('source_report_id', '')}|{r.get('description', '')}" for r in punch_rows}
        for item in payload.punch_list:
            desc = str(item.get("description") or "").strip()
            if not desc:
                continue
            sig = f"{rid}|{desc}"
            if rid and sig in existing_sigs:
                continue
            existing_sigs.add(sig)
            punch_rows.insert(
                0,
                {
                    "id": str(uuid.uuid4()),
                    "item_number": next_num,
                    "date_opened": str(item.get("date_opened") or payload.report_date or ""),
                    "location": str(item.get("location") or ""),
                    "description": desc,
                    "assigned_to": str(item.get("assigned_to") or ""),
                    "priority": str(item.get("priority") or "Medium"),
                    "status": "Open",
                    "date_closed": "",
                    "notes": str(item.get("notes") or ""),
                    "source_report_id": rid,
                    "created_at": now,
                    "updated_at": now,
                },
            )
            next_num += 1
            counts["punch_list"] += 1
        _save_tracker("punch_list", punch_rows)

    # 4. Redlines
    if payload.redlines:
        red_rows = _load_tracker("redlines")
        existing_sigs = {f"{r.get('source_report_id', '')}|{r.get('description', '')}" for r in red_rows}
        for item in payload.redlines:
            desc = str(item.get("description") or "").strip()
            if not desc:
                continue
            sig = f"{rid}|{desc}"
            if rid and sig in existing_sigs:
                continue
            existing_sigs.add(sig)
            red_rows.insert(
                0,
                {
                    "id": str(uuid.uuid4()),
                    "date": str(item.get("date") or payload.report_date or ""),
                    "sheet_number": str(item.get("sheet_number") or ""),
                    "description": desc,
                    "location": str(item.get("location") or ""),
                    "station": str(item.get("station") or ""),
                    "change_type": str(item.get("change_type") or "Other"),
                    "submitted_by": str(item.get("submitted_by") or ""),
                    "status": "Pending",
                    "notes": str(item.get("notes") or ""),
                    "source_report_id": rid,
                    "created_at": now,
                    "updated_at": now,
                },
            )
            counts["redlines"] += 1
        _save_tracker("redlines", red_rows)

    return {"status": "committed", "added_counts": counts}
