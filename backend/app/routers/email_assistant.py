"""
Daily Reporter V3 — Email Assistant & Connection Router

Endpoints:
  POST   /api/email/generate          → AI generates or refines an email (from prompt, task/meeting, or daily report)
  GET    /api/email/drafts            → List saved email drafts
  POST   /api/email/drafts            → Save/update an email draft
  DELETE /api/email/drafts/{draft_id} → Delete a saved email draft
  GET    /api/email/contacts          → List saved email contacts
  PUT    /api/email/contacts          → Save email contacts list
  POST   /api/email/export-eml        → Generate an RFC-5322 .eml file with X-Unsent: 1 (opens directly in Outlook Desktop as an editable compose window)
  POST   /api/email/send-smtp         → Send email directly via configured SMTP account (if configured)
"""

import json
import logging
import os
import re
import smtplib
import uuid
from datetime import datetime
from email.message import EmailMessage
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.auth import require_user
from app.core.config import GEMINI_MODEL_NAME, GEMINI_THINKING_LEVEL
from app.core.paths import emails_dir, ensure_user_dirs, settings_file, tasks_dir
from app.routers.ai import (
    _gemini_call_with_retry,
    _get_gemini_client,
    _strip_reasoning,
)
from app.services.summary_format import INSPECTOR_VOICE_RULES, clean_inspector_prose
from app.services.database import atomic_write_json, find_report_by_date, get_report

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/email",
    tags=["email"],
    dependencies=[Depends(require_user)],
)

CONTACTS_FILENAME = "contacts.json"
DRAFTS_FILENAME = "drafts.json"


# ── Models ────────────────────────────────────────────────────────────────────

class EmailContact(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    email: str
    role: str = ""
    company: str = ""


class EmailDraftModel(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    to: str = ""
    cc: str = ""
    subject: str = ""
    body: str = ""
    source_type: str = "custom"  # "custom" | "task" | "report"
    source_id: str = ""
    created_at: str = ""
    updated_at: str = ""


class GenerateEmailRequest(BaseModel):
    prompt: str = ""
    source_type: str = "custom"  # "custom" | "task" | "report"
    task_id: str = ""
    report_id: str = ""
    report_date: str = ""
    to: str = ""
    cc: str = ""
    tone: str = "direct"  # "direct" | "formal" | "brief"
    existing_subject: str = ""
    existing_body: str = ""


class ExportEmlRequest(BaseModel):
    to: str = ""
    cc: str = ""
    subject: str = ""
    body: str = ""


class SendSmtpRequest(BaseModel):
    to: str
    cc: str = ""
    subject: str
    body: str
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    from_email: str = ""


# ── Storage Helpers ───────────────────────────────────────────────────────────

def _contacts_path() -> str:
    ensure_user_dirs()
    return os.path.join(emails_dir(), CONTACTS_FILENAME)


def _drafts_path() -> str:
    ensure_user_dirs()
    return os.path.join(emails_dir(), DRAFTS_FILENAME)


def _load_contacts() -> list[dict[str, Any]]:
    path = _contacts_path()
    if not os.path.exists(path):
        return []
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except Exception as exc:
        logger.warning(f"[email] Failed to read contacts.json: {exc}")
        return []


def _save_contacts(contacts: list[dict[str, Any]]) -> None:
    atomic_write_json(_contacts_path(), contacts)


def _load_drafts() -> list[dict[str, Any]]:
    path = _drafts_path()
    if not os.path.exists(path):
        return []
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except Exception as exc:
        logger.warning(f"[email] Failed to read drafts.json: {exc}")
        return []


def _save_drafts(drafts: list[dict[str, Any]]) -> None:
    atomic_write_json(_drafts_path(), drafts)


def _load_settings() -> dict[str, Any]:
    path = settings_file()
    if not os.path.exists(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _load_task_json(task_id: str) -> Optional[dict[str, Any]]:
    path = os.path.join(tasks_dir(), task_id, "task.json")
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


# ── AI Email Generation ───────────────────────────────────────────────────────

EMAIL_SYSTEM_PROMPT = (
    """You are a Resident Engineer writing clear, factual, direct construction emails with zero fluff, zero filler, and zero parenthetical clutter.

RULES:
- Never invent facts, quantities, dates, stations, or commitments not present in the context or user instructions.
- Keep sentences concise and direct in plain field English.
- When drafting a meeting recap or follow-up email, clearly list:
  1. Purpose and what was discussed
  2. Key quantities, locations, or decisions confirmed
  3. Action and follow-up items with responsible parties when known
- When drafting a daily field report email, write a clean narrative summary of the day's construction activities, stations, and crews.
- Sign off using the Resident Engineer / Inspector name from project settings if available.

"""
    + INSPECTOR_VOICE_RULES
    + """
Return ONLY valid JSON with this exact schema:
{
  "subject": "Clear, specific email subject line including project name and topic or date",
  "body": "Full plain-text email body ready to send"
}
"""
)


@router.post("/generate")
async def generate_email_endpoint(req: GenerateEmailRequest):
    """Generate or refine an email from a task/meeting, a daily report, or a custom prompt."""
    settings = _load_settings()
    project_name = settings.get("default_project") or "Morena Conveyance North"
    project_number = settings.get("default_project_number") or settings.get("project_number") or ""
    sender_name = (
        settings.get("default_resident_engineer")
        or settings.get("default_inspector_name")
        or "Terry West"
    )

    context_blocks: list[str] = [
        f"Project: {project_name}" + (f" ({project_number})" if project_number else ""),
        f"Sender Name: {sender_name}",
        f"Requested Tone: {req.tone}",
    ]
    if req.to:
        context_blocks.append(f"To: {req.to}")
    if req.cc:
        context_blocks.append(f"CC: {req.cc}")

    # 1. Task / Meeting Context
    if req.task_id:
        task = _load_task_json(req.task_id)
        if task:
            sn = task.get("structured_notes") or {}
            checklist = task.get("checklist") or []
            task_lines = [
                f"\n=== MEETING / TASK SOURCE ===",
                f"Title: {task.get('title', '')}",
                f"Scheduled Date: {task.get('scheduled_date', '')} {task.get('scheduled_time', '')}",
            ]
            if sn.get("overall_goal"):
                task_lines.append(f"Overall Goal: {sn['overall_goal']}")
            if sn.get("what_took_place"):
                task_lines.append("What Took Place:\n- " + "\n- ".join(sn["what_took_place"]))
            if sn.get("important_quantities"):
                task_lines.append("Important Quantities:\n- " + "\n- ".join(sn["important_quantities"]))
            if sn.get("outcome"):
                task_lines.append(f"Outcome: {sn['outcome']}")
            if checklist:
                chk_strs = [
                    f"[{'x' if c.get('completed') else ' '}] {c.get('text', '')}"
                    + (f" (Assignee: {c.get('assignee')})" if c.get("assignee") else "")
                    + (f" (Due: {c.get('due_date')})" if c.get("due_date") else "")
                    for c in checklist
                ]
                task_lines.append("Follow-Up Checklist:\n- " + "\n- ".join(chk_strs))
            if task.get("manual_notes"):
                task_lines.append(f"Manual Notes:\n{task['manual_notes']}")
            context_blocks.append("\n".join(task_lines))

    # 2. Daily Report Context
    if req.report_id or req.report_date:
        report = None
        if req.report_id:
            report = get_report(req.report_id)
        elif req.report_date:
            idx = find_report_by_date(req.report_date, project_name)
            if idx:
                report = get_report(idx["id"])
        if report:
            gen = report.get("general") or {}
            acts = report.get("activities") or []
            rep_lines = [
                f"\n=== DAILY REPORT SOURCE ===",
                f"Report Date: {gen.get('report_date', '')}",
                f"Project: {gen.get('project_name', project_name)}",
            ]
            if gen.get("notes"):
                rep_lines.append(f"General Notes: {gen['notes']}")
            for i, act in enumerate(acts, 1):
                rep_lines.append(
                    f"\nActivity {i}: {act.get('work_area', '')} "
                    f"(Stations: {act.get('stations', 'N/A')})\n{act.get('summary', '')}"
                )
            context_blocks.append("\n".join(rep_lines))

    # 3. Existing draft if refining
    if req.existing_subject or req.existing_body:
        context_blocks.append(
            f"\n=== CURRENT DRAFT TO REFINE ===\nSubject: {req.existing_subject}\nBody:\n{req.existing_body}"
        )

    # 4. User prompt / instruction
    user_instruction = req.prompt.strip() or (
        "Draft a clear, professional follow-up email based on the source context above."
    )
    context_blocks.append(f"\n=== USER INSTRUCTION ===\n{user_instruction}")

    client, model_name = _get_gemini_client(GEMINI_MODEL_NAME)
    from google.genai import types as genai_types

    response = _gemini_call_with_retry(
        client,
        model_name,
        contents=["\n\n".join(context_blocks)],
        config=genai_types.GenerateContentConfig(
            thinking_config=genai_types.ThinkingConfig(thinking_level=GEMINI_THINKING_LEVEL),
            system_instruction=EMAIL_SYSTEM_PROMPT,
            response_mime_type="application/json",
            temperature=0.25,
        ),
    )

    raw_text = _strip_reasoning((response.text or "").strip(), "email-generate")
    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError:
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text.strip(), flags=re.IGNORECASE)
        parsed = json.loads(cleaned)

    return {
        "subject": str(parsed.get("subject") or "").strip(),
        "body": clean_inspector_prose(str(parsed.get("body") or "").strip(), "email-generate"),
    }


# ── Saved Drafts & Contacts ───────────────────────────────────────────────────

@router.get("/drafts")
async def list_email_drafts():
    drafts = _load_drafts()
    drafts.sort(key=lambda d: d.get("updated_at", ""), reverse=True)
    return {"drafts": drafts, "count": len(drafts)}


@router.post("/drafts")
async def save_email_draft(payload: EmailDraftModel):
    drafts = _load_drafts()
    now = datetime.utcnow().isoformat()
    draft_dict = payload.model_dump()
    draft_dict["updated_at"] = now
    if not draft_dict.get("created_at"):
        draft_dict["created_at"] = now

    updated = False
    for idx, d in enumerate(drafts):
        if d.get("id") == draft_dict["id"]:
            drafts[idx] = draft_dict
            updated = True
            break
    if not updated:
        drafts.insert(0, draft_dict)

    _save_drafts(drafts)
    return draft_dict


@router.delete("/drafts/{draft_id}")
async def delete_email_draft(draft_id: str):
    drafts = _load_drafts()
    next_drafts = [d for d in drafts if d.get("id") != draft_id]
    _save_drafts(next_drafts)
    return {"deleted": True, "id": draft_id}


@router.get("/contacts")
async def list_email_contacts():
    return {"contacts": _load_contacts()}


@router.put("/contacts")
async def save_email_contacts(contacts: list[EmailContact]):
    serialized = [c.model_dump() for c in contacts]
    _save_contacts(serialized)
    return {"contacts": serialized}


# ── Export Unsent .EML for Desktop Outlook & Direct SMTP ─────────────────────

@router.post("/export-eml")
async def export_eml_draft(req: ExportEmlRequest):
    """
    Generate an RFC-5322 .eml file with `X-Unsent: 1`.
    When opened on Windows, Outlook Desktop opens the file directly as an
    editable compose window with To, CC, Subject, and Body pre-populated.
    """
    msg = EmailMessage()
    if req.to.strip():
        msg["To"] = req.to.strip()
    if req.cc.strip():
        msg["Cc"] = req.cc.strip()
    msg["Subject"] = req.subject.strip() or "Project Update"
    msg["X-Unsent"] = "1"
    msg.set_content(req.body or "")

    eml_bytes = msg.as_bytes()
    safe_subj = re.sub(r"[^A-Za-z0-9_-]+", "_", (req.subject or "draft")[:40]).strip("_") or "email_draft"
    filename = f"{safe_subj}.eml"

    return Response(
        content=eml_bytes,
        media_type="message/rfc822",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )


@router.post("/send-smtp")
async def send_email_smtp(req: SendSmtpRequest):
    """Send an email directly via SMTP if SMTP credentials are provided."""
    settings = _load_settings()
    smtp_cfg = settings.get("smtp_config") or {}

    host = (req.smtp_host or smtp_cfg.get("host") or "").strip()
    port = int(req.smtp_port or smtp_cfg.get("port") or 587)
    user = (req.smtp_user or smtp_cfg.get("user") or "").strip()
    password = req.smtp_password or smtp_cfg.get("password") or ""
    from_addr = (req.from_email or smtp_cfg.get("from_email") or user).strip()

    if not host or not user or not password:
        raise HTTPException(
            status_code=400,
            detail="SMTP credentials are not configured. Use 'Open in Outlook', 'Open in Mail App', or configure SMTP.",
        )

    if not req.to.strip():
        raise HTTPException(status_code=400, detail="Recipient ('To') email address is required.")

    msg = EmailMessage()
    msg["From"] = from_addr
    msg["To"] = req.to.strip()
    if req.cc.strip():
        msg["Cc"] = req.cc.strip()
    msg["Subject"] = req.subject.strip() or "Project Update"
    msg.set_content(req.body or "")

    try:
        with smtplib.SMTP(host, port, timeout=20) as server:
            server.ehlo()
            server.starttls()
            server.login(user, password)
            server.send_message(msg)
        logger.info(f"[email:send-smtp] Sent email to {req.to} via {host}:{port}")
        return {"sent": True, "to": req.to}
    except Exception as exc:
        logger.error(f"[email:send-smtp] SMTP error: {exc}")
        raise HTTPException(status_code=500, detail=f"SMTP send failed: {exc}")
