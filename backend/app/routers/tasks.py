"""
Daily Reporter V3 — Tasks, To-Do List, Reminders & 2-Hour AI Meeting Note-Taker Router

Endpoints:
  GET    /api/tasks                          → List all tasks (with optional status/date filter)
  POST   /api/tasks                          → Create a new task / scheduled meeting (supports natural language date/time extraction)
  GET    /api/tasks/{task_id}                → Get full task details
  PUT    /api/tasks/{task_id}                → Update task fields, manual notes, or checklist items
  DELETE /api/tasks/{task_id}                → Delete task and associated audio
  POST   /api/tasks/{task_id}/process-meeting → Upload up to 2 hours of meeting audio + manual notes → AI generates:
                                                1. Structured notes (goal, what took place, quantities, follow-ups, outcome, useful details) + Checklist
                                                2. Formatted Daily Report Activity → automatically sent to that day's report
  POST   /api/tasks/{task_id}/send-to-report → Send (or update) the task's formatted activity in that day's daily report
                                                (starts a new report for that date if none exists yet)
  GET    /api/tasks/{task_id}/audio          → Stream the recorded meeting audio file
"""

import json
import logging
import os
import re
import shutil
import time
import uuid
from datetime import date as date_type, datetime, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.core.auth import require_user
from app.core.config import GEMINI_MODEL_NAME, GEMINI_THINKING_LEVEL
from app.core.paths import ensure_user_dirs, settings_file, tasks_dir
from app.routers.ai import (
    _clean_summary_bullets,
    _gemini_call_with_retry,
    _get_gemini_client,
    _strip_reasoning,
)
from app.services.summary_format import INSPECTOR_VOICE_RULES
from app.services.database import (
    atomic_write_json,
    find_report_by_date,
    get_report,
    list_reports,
    save_report,
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/tasks",
    tags=["tasks"],
    dependencies=[Depends(require_user)],
)

# ── Constants ─────────────────────────────────────────────────────────────────

TASK_JSON_FILENAME = "task.json"
MAX_AUDIO_WAIT_SECONDS = 300
AUDIO_POLL_INTERVAL_SECONDS = 2


# ── Pydantic Models ───────────────────────────────────────────────────────────

class ChecklistItem(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    text: str = ""
    assignee: str = ""
    due_date: str = ""
    completed: bool = False


class StructuredMeetingNotes(BaseModel):
    overall_goal: str = ""
    what_took_place: list[str] = []
    important_quantities: list[str] = []
    follow_up_items: list[str] = []
    outcome: str = ""
    additional_useful_notes: list[str] = []


class TaskReportActivity(BaseModel):
    activity_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    work_area: str = ""
    stations: str = ""
    summary: str = ""
    manpower: list[dict[str, Any]] = []
    equipment: list[dict[str, Any]] = []
    sent_to_report_id: str = ""
    sent_to_report_date: str = ""
    sent_at: str = ""
    created_new_report: bool = False


class CreateTaskPayload(BaseModel):
    title: str
    category: str = "meeting"  # "meeting" | "todo" | "reminder" | "inspection"
    scheduled_date: str = ""   # YYYY-MM-DD (optional — can be parsed from title)
    scheduled_time: str = ""   # HH:MM 24h (optional — can be parsed from title)
    notify_enabled: bool = True
    notify_minutes_before: int = 0
    manual_notes: str = ""
    checklist: list[ChecklistItem] = []


class UpdateTaskPayload(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    scheduled_date: Optional[str] = None
    scheduled_time: Optional[str] = None
    notify_enabled: Optional[bool] = None
    notify_minutes_before: Optional[int] = None
    notified_at: Optional[str] = None
    status: Optional[str] = None
    manual_notes: Optional[str] = None
    transcript: Optional[str] = None
    structured_notes: Optional[StructuredMeetingNotes] = None
    checklist: Optional[list[ChecklistItem]] = None
    report_activity: Optional[TaskReportActivity] = None


class SendToReportPayload(BaseModel):
    report_date: str = ""
    work_area: str = ""
    stations: str = ""
    summary: str = ""


# ── Natural Language Date/Time Extractor ─────────────────────────────────────

_TIME_REGEX = re.compile(
    r"\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b",
    re.IGNORECASE,
)
_TIME_24_REGEX = re.compile(r"\bat\s+(\d{1,2}):(\d{2})\b", re.IGNORECASE)
_DATE_ISO_REGEX = re.compile(r"\b(20\d{2}-\d{2}-\d{2})\b")
_DATE_SLASH_REGEX = re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b")

_WEEKDAYS = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}


def parse_natural_schedule(text: str, explicit_date: str = "", explicit_time: str = "") -> tuple[str, str]:
    """
    Extract scheduled_date (YYYY-MM-DD) and scheduled_time (HH:MM 24h) from a
    natural-language task title when explicit values are not provided.

    Example:
      "Meeting with traffic department tomorrow at 11:00AM"
      -> ("2026-11-03", "11:00")
    """
    sched_date = explicit_date.strip()
    sched_time = explicit_time.strip()
    lower = (text or "").lower()
    today = date_type.today()

    if not sched_date:
        iso_match = _DATE_ISO_REGEX.search(text)
        if iso_match:
            sched_date = iso_match.group(1)
        elif "day after tomorrow" in lower:
            sched_date = (today + timedelta(days=2)).isoformat()
        elif "tomorrow" in lower:
            sched_date = (today + timedelta(days=1)).isoformat()
        elif "today" in lower or "tonight" in lower or "this afternoon" in lower or "this morning" in lower:
            sched_date = today.isoformat()
        else:
            slash_match = _DATE_SLASH_REGEX.search(text)
            if slash_match:
                month = int(slash_match.group(1))
                day = int(slash_match.group(2))
                yr_raw = slash_match.group(3)
                year = today.year
                if yr_raw:
                    year = int(yr_raw) + 2000 if len(yr_raw) == 2 else int(yr_raw)
                try:
                    sched_date = date_type(year, month, day).isoformat()
                except ValueError:
                    pass
            if not sched_date:
                for day_name, weekday_idx in _WEEKDAYS.items():
                    if re.search(rf"\b{day_name}\b", lower):
                        days_ahead = (weekday_idx - today.weekday()) % 7
                        if days_ahead == 0:
                            days_ahead = 7
                        sched_date = (today + timedelta(days=days_ahead)).isoformat()
                        break

    if not sched_time:
        tm = _TIME_REGEX.search(text)
        if tm:
            hour = int(tm.group(1))
            minute = int(tm.group(2) or "0")
            meridiem = tm.group(3).lower().replace(".", "")
            if meridiem == "pm" and hour < 12:
                hour += 12
            elif meridiem == "am" and hour == 12:
                hour = 0
            if 0 <= hour <= 23 and 0 <= minute <= 59:
                sched_time = f"{hour:02d}:{minute:02d}"
        else:
            tm24 = _TIME_24_REGEX.search(text)
            if tm24:
                hour = int(tm24.group(1))
                minute = int(tm24.group(2))
                if 0 <= hour <= 23 and 0 <= minute <= 59:
                    sched_time = f"{hour:02d}:{minute:02d}"

    return sched_date, sched_time


def format_time_12h(time_24: str) -> str:
    """Convert '11:00' or '14:30' to '11:00 AM' or '2:30 PM'."""
    if not time_24 or ":" not in time_24:
        return time_24
    try:
        parts = time_24.strip().split(":")
        hour = int(parts[0])
        minute = int(parts[1][:2])
        suffix = "AM" if hour < 12 else "PM"
        hour_12 = hour % 12
        if hour_12 == 0:
            hour_12 = 12
        return f"{hour_12}:{minute:02d} {suffix}"
    except Exception:
        return time_24


# ── Storage Helpers ───────────────────────────────────────────────────────────

def _task_dir(task_id: str) -> str:
    ensure_user_dirs()
    path = os.path.join(tasks_dir(), task_id)
    os.makedirs(path, exist_ok=True)
    return path


def _task_json_path(task_id: str) -> str:
    return os.path.join(_task_dir(task_id), TASK_JSON_FILENAME)


def _load_task(task_id: str) -> Optional[dict[str, Any]]:
    file_path = os.path.join(tasks_dir(), task_id, TASK_JSON_FILENAME)
    if not os.path.exists(file_path):
        logger.debug(f"[tasks] Task file not found: {file_path}")
        return None
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as exc:
        logger.error(f"[tasks] Failed to read task {task_id}: {exc}")
        return None


def _save_task(task_data: dict[str, Any]) -> dict[str, Any]:
    task_id = task_data["id"]
    now = datetime.utcnow().isoformat()
    task_data["updated_at"] = now
    if not task_data.get("created_at"):
        task_data["created_at"] = now
    file_path = _task_json_path(task_id)
    atomic_write_json(file_path, task_data)
    logger.info(f"[tasks] Saved task {task_id} ({task_data.get('title', '')})")
    return task_data


def _list_all_tasks() -> list[dict[str, Any]]:
    ensure_user_dirs()
    base = tasks_dir()
    if not os.path.isdir(base):
        return []
    results: list[dict[str, Any]] = []
    for entry in os.listdir(base):
        task_file = os.path.join(base, entry, TASK_JSON_FILENAME)
        if os.path.isfile(task_file):
            try:
                with open(task_file, "r", encoding="utf-8") as f:
                    results.append(json.load(f))
            except Exception as exc:
                logger.warning(f"[tasks] Skipping unreadable task file {task_file}: {exc}")

    # Sort: pending/in_progress first, then by scheduled_date/time ascending, then updated_at desc
    def _sort_key(t: dict[str, Any]):
        is_done = 1 if t.get("status") == "completed" else 0
        s_date = t.get("scheduled_date") or "9999-12-31"
        s_time = t.get("scheduled_time") or "23:59"
        return (is_done, s_date, s_time, -(int(bool(t.get("updated_at")))))

    results.sort(key=_sort_key)
    return results


def _load_user_settings() -> dict[str, Any]:
    path = settings_file()
    if not os.path.exists(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as exc:
        logger.warning(f"[tasks] Failed to load settings.json: {exc}")
        return {}


# ── Send Activity to Day's Report Helper ──────────────────────────────────────

def _send_activity_to_days_report(
    task: dict[str, Any],
    override_date: str = "",
    override_work_area: str = "",
    override_stations: str = "",
    override_summary: str = "",
) -> dict[str, Any]:
    """
    Send the task's report_activity into that day's Daily Report.
    If a report already exists for that date, updates/appends the activity.
    If no report exists for that date, creates a new report seeded from settings.json
    and adds the activity to it.
    """
    rep_act = task.get("report_activity") or {}
    target_date = (
        override_date.strip()
        or task.get("scheduled_date", "").strip()
        or date_type.today().isoformat()
    )
    work_area = (
        override_work_area.strip()
        or rep_act.get("work_area", "").strip()
        or f"Meeting — {task.get('title', 'Field Meeting')}"
    )
    stations = override_stations.strip() if override_stations else rep_act.get("stations", "")
    summary = (
        override_summary.strip()
        or rep_act.get("summary", "").strip()
    )

    if not summary:
        raise HTTPException(
            status_code=400,
            detail="No report activity summary available to send. Record or enter notes first.",
        )

    settings = _load_user_settings()
    default_project = settings.get("default_project", "") or "Morena Conveyance North"
    default_project_number = (
        settings.get("default_project_number")
        or settings.get("project_number")
        or ""
    )
    default_location = (
        settings.get("default_project_location")
        or settings.get("project_location")
        or ""
    )
    default_re = settings.get("default_resident_engineer", "")
    default_inspector = settings.get("default_inspector_name", "")
    default_company = settings.get("default_company", "")
    default_zip = settings.get("default_zip_code", "")

    # 1. Look for an existing report on target_date
    existing_index = find_report_by_date(target_date, default_project)
    if not existing_index:
        # Also check if ANY report exists on target_date (even if project name differs)
        same_day_reports = list_reports(limit=5, date_from=target_date, date_to=target_date)
        if same_day_reports:
            existing_index = same_day_reports[0]

    activity_id = rep_act.get("activity_id") or str(uuid.uuid4())
    activity_obj = {
        "id": activity_id,
        "work_area": work_area,
        "stations": stations,
        "summary": summary,
        "manpower": rep_act.get("manpower") or [],
        "equipment": rep_act.get("equipment") or [],
    }

    now = datetime.utcnow().isoformat()
    created_new = False

    if existing_index:
        report_id = existing_index["id"]
        full_report = get_report(report_id)
        if not full_report:
            logger.warning(f"[tasks] Indexed report {report_id} missing on disk; creating fresh report for {target_date}")
            existing_index = None
        else:
            activities = full_report.get("activities") or []
            updated_existing = False
            for idx, act in enumerate(activities):
                if act.get("id") == activity_id:
                    activities[idx] = activity_obj
                    updated_existing = True
                    break
            if not updated_existing:
                activities.append(activity_obj)
            full_report["activities"] = activities
            save_report(full_report)
            logger.info(
                f"[tasks] {'Updated' if updated_existing else 'Appended'} meeting activity {activity_id} "
                f"in existing report {report_id} ({target_date})"
            )

    if not existing_index:
        created_new = True
        report_id = str(uuid.uuid4())
        new_report = {
            "id": report_id,
            "status": "draft",
            "general": {
                "project_name": default_project,
                "project_number": default_project_number,
                "location": default_location,
                "resident_engineer": default_re,
                "inspector_name": default_inspector,
                "company": default_company,
                "zip_code": default_zip,
                "report_date": target_date,
                "weather_am": "",
                "weather_pm": "",
                "temp_high": "",
                "temp_low": "",
                "precip": "",
                "wind": "",
                "notes": "",
            },
            "activities": [activity_obj],
            "photos": [],
            "created_at": now,
            "updated_at": now,
        }
        save_report(new_report)
        logger.info(f"[tasks] Created new report {report_id} for {target_date} with meeting activity {activity_id}")

    # Persist link on the task
    task["report_activity"] = {
        "activity_id": activity_id,
        "work_area": work_area,
        "stations": stations,
        "summary": summary,
        "manpower": rep_act.get("manpower") or [],
        "equipment": rep_act.get("equipment") or [],
        "sent_to_report_id": report_id,
        "sent_to_report_date": target_date,
        "sent_at": now,
        "created_new_report": created_new,
    }
    _save_task(task)

    return {
        "report_id": report_id,
        "report_date": target_date,
        "activity_id": activity_id,
        "created_new_report": created_new,
        "task": task,
    }


# ── AI Prompts for Meeting Note-Taker ─────────────────────────────────────────

MEETING_PASS1_AUDIO_PROMPT = """You are a senior construction Resident Engineer's professional meeting & conversation note-taker.
Listen carefully to the entire recording of this meeting or field conversation.

Produce a comprehensive, detailed breakdown and verbatim/near-verbatim capture of everything discussed. Do NOT skip, compress, or truncate any details:
1. Full chronological notes & transcript of what was discussed and agreed upon.
2. Every quantity, measurement, station number, pipe size, tonnage, elevation, date, time, dollar amount, RFI/submittal number, or spec section mentioned.
3. Every person, department, contractor, subcontractor, or agency mentioned and what they said or committed to.
4. The overall goal/purpose of the meeting and the final outcome/decisions reached.
5. Every follow-up item, action item, deadline, or next step mentioned.
"""

MEETING_PASS2_STRUCTURED_PROMPT = """You are the professional note taker and you excel at listening to conversations or meetings and turning that into:
1. Structured notes about what took place, important quantities mentioned, follow-up items, overall goal of the meeting, outcome, and anything else useful that you hear.
2. A formatted document that can be used as one of my daily report activities.

CRITICAL RULES:
- Never invent facts, quantities, names, or stations not supported by the meeting transcript or manual notes.
- Capture EVERY important detail, quantity, station, and follow-up item without truncating or leaving things out.
- For Part 2 (`report_activity`), format it as a Resident Engineer daily report activity in your own direct field voice:
  - `work_area`: "Meeting - Department or Parties - Topic"
  - `stations`: Any station range or street location discussed, or empty string if general project meeting
  - `summary`: Bullet points starting with "• " with one bullet per distinct topic, decision, quantity, or coordination item discussed, and zero parentheses anywhere in the bullets.

""" + INSPECTOR_VOICE_RULES + """

Return ONLY valid JSON matching this exact schema:
{
  "structured_notes": {
    "overall_goal": "Clear statement of the overall goal and purpose of the meeting",
    "what_took_place": [
      "Detailed point 1 of what took place and was discussed...",
      "Detailed point 2..."
    ],
    "important_quantities": [
      "Every quantity, station, dimension, tonnage, linear footage, duration, date/time, or spec number mentioned"
    ],
    "follow_up_items": [
      "Specific follow-up action item, who is responsible, and when it is needed"
    ],
    "outcome": "Clear summary of the final outcome, agreements, and decisions made",
    "additional_useful_notes": [
      "Any other useful context, risks, constraints, utility conflicts, or field observations mentioned"
    ]
  },
  "checklist": [
    {
      "text": "Specific actionable follow-up item",
      "assignee": "Person/department responsible (or empty string)",
      "due_date": "YYYY-MM-DD or timeframe mentioned (or empty string)"
    }
  ],
  "report_activity": {
    "work_area": "Meeting - Department/Company - Topic",
    "stations": "Station or street limits if mentioned, else empty string",
    "summary": "• [Time] Detailed daily report activity bullets suitable for an official daily construction report.\\n• Additional bullet for each topic, quantity, decision, and coordination item."
  }
}
"""


# ── CRUD Endpoints ────────────────────────────────────────────────────────────

@router.get("")
async def list_tasks(
    status: Optional[str] = None,
    scheduled_date: Optional[str] = None,
):
    """List all tasks for the current user."""
    tasks = _list_all_tasks()
    if status:
        tasks = [t for t in tasks if t.get("status") == status]
    if scheduled_date:
        tasks = [t for t in tasks if t.get("scheduled_date") == scheduled_date]
    return {"tasks": tasks, "count": len(tasks)}


@router.post("")
async def create_task(payload: CreateTaskPayload):
    """Create a new task or scheduled meeting."""
    if not payload.title.strip():
        raise HTTPException(status_code=400, detail="Task title is required.")

    sched_date, sched_time = parse_natural_schedule(
        payload.title,
        explicit_date=payload.scheduled_date,
        explicit_time=payload.scheduled_time,
    )

    task_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()

    task_data: dict[str, Any] = {
        "id": task_id,
        "title": payload.title.strip(),
        "category": payload.category or "meeting",
        "scheduled_date": sched_date,
        "scheduled_time": sched_time,
        "notify_enabled": payload.notify_enabled,
        "notify_minutes_before": payload.notify_minutes_before,
        "notified_at": "",
        "status": "pending",
        "manual_notes": payload.manual_notes,
        "audio_filename": "",
        "audio_duration_seconds": 0,
        "transcript": "",
        "structured_notes": StructuredMeetingNotes().model_dump(),
        "checklist": [item.model_dump() for item in payload.checklist],
        "report_activity": TaskReportActivity().model_dump(),
        "created_at": now,
        "updated_at": now,
    }

    _save_task(task_data)
    return task_data


@router.get("/{task_id}")
async def get_task_endpoint(task_id: str):
    """Get a single task by ID."""
    task = _load_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    return task


@router.put("/{task_id}")
async def update_task_endpoint(task_id: str, payload: UpdateTaskPayload):
    """Update task metadata, manual notes, checklist items, or report activity."""
    task = _load_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    update_dict = payload.model_dump(exclude_unset=True)
    for key, value in update_dict.items():
        if value is not None:
            task[key] = value

    _save_task(task)
    return task


@router.delete("/{task_id}")
async def delete_task_endpoint(task_id: str):
    """Delete a task and its directory (including any recorded audio)."""
    task_folder = os.path.join(tasks_dir(), task_id)
    if not os.path.exists(task_folder):
        raise HTTPException(status_code=404, detail="Task not found.")
    try:
        shutil.rmtree(task_folder)
        logger.info(f"[tasks] Deleted task directory: {task_folder}")
        return {"deleted": True, "id": task_id}
    except Exception as exc:
        logger.error(f"[tasks] Failed to delete task {task_id}: {exc}")
        raise HTTPException(status_code=500, detail=f"Failed to delete task: {exc}")


@router.get("/{task_id}/audio")
async def get_task_audio(task_id: str):
    """Stream the recorded audio file for a task."""
    task = _load_task(task_id)
    if not task or not task.get("audio_filename"):
        raise HTTPException(status_code=404, detail="No audio recording found for this task.")
    audio_path = os.path.join(_task_dir(task_id), task["audio_filename"])
    if not os.path.isfile(audio_path):
        raise HTTPException(status_code=404, detail="Audio file missing on disk.")
    return FileResponse(audio_path)


# ── AI Meeting Note-Taker Endpoint (Up to 2 Hours Audio + Manual Notes) ───────

@router.post("/{task_id}/process-meeting")
async def process_meeting_notes(
    task_id: str,
    audio: Optional[UploadFile] = File(default=None),
    manual_notes: str = Form(default=""),
    audio_duration_seconds: int = Form(default=0),
    auto_send_to_report: bool = Form(default=True),
):
    """
    Process a meeting recording (up to 2 hours) and/or manual notes using Gemini.

    Follows Landmine #6 strictly:
      - Pass 1 (Audio -> Text): Uploads audio via Gemini Files API and runs in plain-text
        mode (NEVER response_mime_type='application/json' with audio) to capture a full,
        faithful transcript and detailed extraction.
      - Pass 2 (Text + Manual Notes -> JSON): Generates:
        1. Structured notes (overall_goal, what_took_place, important_quantities,
           follow_up_items, outcome, additional_useful_notes) + checkable Checklist.
        2. Formatted Daily Report Activity (work_area, stations, summary).
      - Automatically sends Part 2 to that day's report (creating the report if needed)
        when auto_send_to_report=True.
    """
    task = _load_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    if manual_notes.strip():
        task["manual_notes"] = manual_notes.strip()

    effective_manual_notes = task.get("manual_notes", "").strip()
    has_audio = audio is not None and bool(audio.filename)

    if not has_audio and not effective_manual_notes and not task.get("transcript", "").strip():
        raise HTTPException(
            status_code=400,
            detail="Provide an audio recording or manual notes to generate meeting notes.",
        )

    client, model_name = _get_gemini_client(GEMINI_MODEL_NAME)
    from google.genai import types as genai_types

    transcript_text = task.get("transcript", "")

    # ── PASS 1: Audio Upload & Plain-Text Transcription (if audio uploaded) ──
    if has_audio and audio is not None:
        ext = os.path.splitext(audio.filename or "recording.webm")[1] or ".webm"
        saved_audio_name = f"recording{ext}"
        saved_audio_path = os.path.join(_task_dir(task_id), saved_audio_name)

        try:
            with open(saved_audio_path, "wb") as out_f:
                shutil.copyfileobj(audio.file, out_f)
            file_size_mb = os.path.getsize(saved_audio_path) / (1024 * 1024)
            logger.info(
                f"[tasks:process-meeting] Saved audio for task {task_id}: "
                f"{saved_audio_path} ({file_size_mb:.2f} MB, duration={audio_duration_seconds}s)"
            )
            task["audio_filename"] = saved_audio_name
            if audio_duration_seconds > 0:
                task["audio_duration_seconds"] = audio_duration_seconds
            _save_task(task)
        except Exception as exc:
            logger.error(f"[tasks:process-meeting] Failed saving audio file: {exc}")
            raise HTTPException(status_code=500, detail=f"Failed to save audio recording: {exc}")

        mime_type = audio.content_type or "audio/webm"
        if ";" in mime_type:
            mime_type = mime_type.split(";")[0].strip()

        uploaded_gemini_file = None
        try:
            logger.info(f"[tasks:process-meeting] Uploading {saved_audio_path} ({mime_type}) to Gemini Files API...")
            uploaded_gemini_file = client.files.upload(
                file=saved_audio_path,
                config=genai_types.UploadFileConfig(mime_type=mime_type),
            )

            # Wait for Gemini File state to become ACTIVE (essential for long recordings)
            waited = 0
            while getattr(uploaded_gemini_file, "state", None) and getattr(uploaded_gemini_file.state, "name", "") == "PROCESSING":
                if waited >= MAX_AUDIO_WAIT_SECONDS:
                    raise HTTPException(
                        status_code=504,
                        detail="Gemini timed out while processing the audio file.",
                    )
                time.sleep(AUDIO_POLL_INTERVAL_SECONDS)
                waited += AUDIO_POLL_INTERVAL_SECONDS
                uploaded_gemini_file = client.files.get(name=uploaded_gemini_file.name)
                logger.debug(
                    f"[tasks:process-meeting] Waiting for Gemini file {uploaded_gemini_file.name}: "
                    f"state={getattr(uploaded_gemini_file.state, 'name', 'UNKNOWN')} ({waited}s)"
                )

            state_name = getattr(getattr(uploaded_gemini_file, "state", None), "name", "ACTIVE")
            if state_name == "FAILED":
                raise HTTPException(status_code=500, detail="Gemini failed to process the uploaded audio file.")

            context_header = (
                f"Meeting Title: {task.get('title', '')}\n"
                f"Scheduled Date: {task.get('scheduled_date', '')}\n"
                f"Scheduled Time: {format_time_12h(task.get('scheduled_time', ''))}\n"
            )
            if effective_manual_notes:
                context_header += f"\nUser's Manual Notes Taken During Meeting:\n{effective_manual_notes}\n"

            logger.info(f"[tasks:process-meeting] Running Pass 1 (Audio -> Detailed Transcript) for task {task_id}...")
            pass1_response = _gemini_call_with_retry(
                client,
                model_name,
                contents=[
                    uploaded_gemini_file,
                    f"{MEETING_PASS1_AUDIO_PROMPT}\n\n{context_header}",
                ],
                config=genai_types.GenerateContentConfig(
                    thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
                    temperature=0.2,
                ),
            )
            transcript_text = _strip_reasoning((pass1_response.text or "").strip(), "meeting-pass1")
            logger.info(f"[tasks:process-meeting] Pass 1 complete: {len(transcript_text)} chars extracted.")
            task["transcript"] = transcript_text
            _save_task(task)
        finally:
            if uploaded_gemini_file and getattr(uploaded_gemini_file, "name", None):
                try:
                    client.files.delete(name=uploaded_gemini_file.name)
                    logger.debug(f"[tasks:process-meeting] Deleted remote Gemini file {uploaded_gemini_file.name}")
                except Exception as del_exc:
                    logger.warning(f"[tasks:process-meeting] Could not delete Gemini file: {del_exc}")

    # ── PASS 2: Text + Manual Notes -> Structured Notes (Part 1) & Report Activity (Part 2) ──
    meeting_time_12h = format_time_12h(task.get("scheduled_time", ""))
    combined_source = (
        f"Meeting / Task Title: {task.get('title', '')}\n"
        f"Date: {task.get('scheduled_date') or date_type.today().isoformat()}\n"
        f"Time: {meeting_time_12h or 'Not specified'}\n\n"
    )
    if effective_manual_notes:
        combined_source += f"=== MANUAL NOTES ===\n{effective_manual_notes}\n\n"
    if transcript_text:
        combined_source += f"=== AUDIO RECORDING TRANSCRIPT & EXTRACTION ===\n{transcript_text}\n\n"

    logger.info(f"[tasks:process-meeting] Running Pass 2 (Structured Notes + Daily Report Activity) for task {task_id}...")
    pass2_response = _gemini_call_with_retry(
        client,
        model_name,
        contents=[
            f"{MEETING_PASS2_STRUCTURED_PROMPT}\n\nSOURCE MATERIAL:\n{combined_source}"
        ],
        config=genai_types.GenerateContentConfig(
            thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
            response_mime_type="application/json",
            temperature=0.2,
        ),
    )

    raw_json_str = _strip_reasoning((pass2_response.text or "").strip(), "meeting-pass2")
    try:
        parsed = json.loads(raw_json_str)
    except json.JSONDecodeError:
        # Strip markdown fences if present
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_json_str.strip(), flags=re.IGNORECASE)
        parsed = json.loads(cleaned)

    sn_raw = parsed.get("structured_notes") or {}
    structured_notes = {
        "overall_goal": str(sn_raw.get("overall_goal") or ""),
        "what_took_place": [str(x) for x in (sn_raw.get("what_took_place") or []) if str(x).strip()],
        "important_quantities": [str(x) for x in (sn_raw.get("important_quantities") or []) if str(x).strip()],
        "follow_up_items": [str(x) for x in (sn_raw.get("follow_up_items") or []) if str(x).strip()],
        "outcome": str(sn_raw.get("outcome") or ""),
        "additional_useful_notes": [str(x) for x in (sn_raw.get("additional_useful_notes") or []) if str(x).strip()],
    }

    # Merge new checklist items while preserving existing checked items
    existing_checklist = task.get("checklist") or []
    existing_texts = {item.get("text", "").strip().lower() for item in existing_checklist if item.get("text")}
    new_checklist = list(existing_checklist)

    raw_checklist = parsed.get("checklist") or []
    if not raw_checklist and structured_notes["follow_up_items"]:
        raw_checklist = [{"text": item, "assignee": "", "due_date": ""} for item in structured_notes["follow_up_items"]]

    for item in raw_checklist:
        text_val = str(item.get("text") or "").strip() if isinstance(item, dict) else str(item).strip()
        if text_val and text_val.lower() not in existing_texts:
            new_checklist.append({
                "id": str(uuid.uuid4()),
                "text": text_val,
                "assignee": str(item.get("assignee") or "").strip() if isinstance(item, dict) else "",
                "due_date": str(item.get("due_date") or "").strip() if isinstance(item, dict) else "",
                "completed": False,
            })
            existing_texts.add(text_val.lower())

    ra_raw = parsed.get("report_activity") or {}
    prev_ra = task.get("report_activity") or {}
    cleaned_summary = _clean_summary_bullets(str(ra_raw.get("summary") or ""))

    task["structured_notes"] = structured_notes
    task["checklist"] = new_checklist
    task["report_activity"] = {
        "activity_id": prev_ra.get("activity_id") or str(uuid.uuid4()),
        "work_area": str(ra_raw.get("work_area") or f"Meeting - {task.get('title', '')}"),
        "stations": str(ra_raw.get("stations") or ""),
        "summary": cleaned_summary,
        "manpower": prev_ra.get("manpower") or [],
        "equipment": prev_ra.get("equipment") or [],
        "sent_to_report_id": prev_ra.get("sent_to_report_id") or "",
        "sent_to_report_date": prev_ra.get("sent_to_report_date") or "",
        "sent_at": prev_ra.get("sent_at") or "",
        "created_new_report": prev_ra.get("created_new_report") or False,
    }

    _save_task(task)

    report_result = None
    if auto_send_to_report and cleaned_summary:
        try:
            report_result = _send_activity_to_days_report(task)
        except Exception as send_exc:
            logger.error(f"[tasks:process-meeting] Auto-send to report failed: {send_exc}")

    return {
        "task": task,
        "report_result": report_result,
    }


@router.post("/{task_id}/send-to-report")
async def send_task_to_report_endpoint(task_id: str, payload: SendToReportPayload):
    """
    Send (or update) Part 2 (the formatted daily report activity) to that day's report.
    If no report exists yet for that date, creates a new report for that date and adds the activity.
    """
    task = _load_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    return _send_activity_to_days_report(
        task,
        override_date=payload.report_date,
        override_work_area=payload.work_area,
        override_stations=payload.stations,
        override_summary=payload.summary,
    )
