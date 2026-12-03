"""
Cloud Report Photos Router — Per-Workspace Daily Photo Storage & PMWeb Sync.

Replaces the single-PC `127.0.0.1:8765` local script dependency so any user can
drop daily field photos into their report from desktop or mobile, and the Chrome
PMWeb Extension's "Attach Photos" button pulls them straight over HTTPS with
workspace-level isolation.

Endpoints:
  GET    /api/photos/{report_date}            → List photos (`files` + rich `items`)
  POST   /api/photos/{report_date}            → Upload one or more image files
  GET    /api/photos/{report_date}/{filename} → Stream raw image bytes (Bearer or download token)
  DELETE /api/photos/{report_date}/{filename} → Remove a photo
"""

from __future__ import annotations

import json
import logging
import mimetypes
import os
import re
import shutil
import tempfile
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

from app.core.auth import require_user, require_user_or_download_token
from app.core.paths import photos_dir

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/photos", tags=["photos"])

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".gif", ".bmp"}
_META_FILENAME = "_meta.json"


def _validate_date(report_date: str) -> str:
    clean = (report_date or "").strip()
    if not _DATE_RE.match(clean):
        raise HTTPException(status_code=400, detail="report_date must be YYYY-MM-DD")
    return clean


def _sanitize_filename(raw_name: str) -> str:
    base = os.path.basename((raw_name or "").strip().replace("\\", "/"))
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", base).strip(" .")
    if not cleaned or cleaned == _META_FILENAME:
        raise HTTPException(status_code=400, detail="Invalid photo filename")
    _, ext = os.path.splitext(cleaned)
    if ext.lower() not in _ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported image extension {ext!r}. Allowed: {', '.join(sorted(_ALLOWED_EXTENSIONS))}",
        )
    return cleaned


def _date_folder(report_date: str) -> str:
    d = _validate_date(report_date)
    base = os.path.abspath(photos_dir())
    target = os.path.abspath(os.path.join(base, d))
    if os.path.commonpath([base, target]) != base:
        raise HTTPException(status_code=400, detail="Invalid report date path")
    return target


def _load_meta(folder: str) -> dict[str, dict[str, Any]]:
    meta_path = os.path.join(folder, _META_FILENAME)
    if not os.path.isfile(meta_path):
        return {}
    try:
        with open(meta_path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception as exc:
        logger.warning("[photos] Could not read %s: %s", meta_path, exc)
        return {}


def _save_meta(folder: str, meta: dict[str, dict[str, Any]]) -> None:
    os.makedirs(folder, exist_ok=True)
    meta_path = os.path.join(folder, _META_FILENAME)
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=folder, delete=False, suffix=".tmp"
    ) as tmp:
        json.dump(meta, tmp, indent=2)
        tmp_path = tmp.name
    shutil.move(tmp_path, meta_path)


@router.get("/{report_date}")
async def list_report_photos(
    report_date: str,
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    folder = _date_folder(report_date)
    if not os.path.isdir(folder):
        return {"report_date": report_date, "files": [], "items": [], "count": 0}

    meta = _load_meta(folder)
    items: list[dict[str, Any]] = []
    for entry in sorted(os.listdir(folder)):
        if entry == _META_FILENAME or entry.startswith(".") or entry.endswith(".tmp"):
            continue
        _, ext = os.path.splitext(entry)
        if ext.lower() not in _ALLOWED_EXTENSIONS:
            continue
        full_path = os.path.join(folder, entry)
        if not os.path.isfile(full_path):
            continue
        st = os.stat(full_path)
        info = meta.get(entry) or {}
        guessed_mime, _ = mimetypes.guess_type(entry)
        items.append(
            {
                "name": entry,
                "size": st.st_size,
                "content_type": info.get("content_type") or guessed_mime or "image/jpeg",
                "uploaded_by": info.get("uploaded_by") or "",
                "created_at": info.get("created_at")
                or datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
            }
        )

    return {
        "report_date": report_date,
        "files": items,
        "items": items,
        "count": len(items),
    }


@router.post("/{report_date}")
async def upload_report_photos(
    report_date: str,
    request: Request,
    files: list[UploadFile] = File(...),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    ws = getattr(request.state, "workspace", None) or {}
    if ws.get("role") == "viewer":
        raise HTTPException(status_code=403, detail="Viewer role is read-only in this workspace")

    if not files:
        raise HTTPException(status_code=400, detail="No image files uploaded")

    folder = _date_folder(report_date)
    os.makedirs(folder, exist_ok=True)
    meta = _load_meta(folder)
    now = datetime.now(timezone.utc).isoformat()
    saved_names: list[str] = []

    for upload in files:
        safe_name = _sanitize_filename(upload.filename or "photo.jpg")
        raw_bytes = await upload.read()
        if not raw_bytes:
            continue

        dest = os.path.join(folder, safe_name)
        with tempfile.NamedTemporaryFile(dir=folder, delete=False, suffix=".tmp") as tmp:
            tmp.write(raw_bytes)
            tmp_path = tmp.name
        shutil.move(tmp_path, dest)

        guessed_mime, _ = mimetypes.guess_type(safe_name)
        meta[safe_name] = {
            "content_type": upload.content_type or guessed_mime or "image/jpeg",
            "uploaded_by": user.get("name") or "",
            "created_at": now,
        }
        saved_names.append(safe_name)

    _save_meta(folder, meta)
    logger.info(
        "[photos] Uploaded %d photo(s) for %s by %s",
        len(saved_names),
        report_date,
        user.get("email"),
    )
    return await list_report_photos(report_date, user)


@router.get("/{report_date}/{filename}")
async def stream_report_photo(
    report_date: str,
    filename: str,
    _: dict[str, Any] = Depends(require_user_or_download_token),
):
    folder = _date_folder(report_date)
    safe_name = _sanitize_filename(filename)
    full_path = os.path.abspath(os.path.join(folder, safe_name))
    if os.path.commonpath([folder, full_path]) != folder or not os.path.isfile(full_path):
        raise HTTPException(status_code=404, detail="Photo not found")

    guessed_mime, _ = mimetypes.guess_type(safe_name)
    return FileResponse(
        full_path,
        media_type=guessed_mime or "image/jpeg",
        filename=safe_name,
    )


@router.delete("/{report_date}/{filename}")
async def delete_report_photo(
    report_date: str,
    filename: str,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    ws = getattr(request.state, "workspace", None) or {}
    if ws.get("role") == "viewer":
        raise HTTPException(status_code=403, detail="Viewer role is read-only in this workspace")

    folder = _date_folder(report_date)
    safe_name = _sanitize_filename(filename)
    full_path = os.path.abspath(os.path.join(folder, safe_name))
    if os.path.commonpath([folder, full_path]) != folder or not os.path.isfile(full_path):
        raise HTTPException(status_code=404, detail="Photo not found")

    os.unlink(full_path)
    meta = _load_meta(folder)
    if safe_name in meta:
        meta.pop(safe_name, None)
        _save_meta(folder, meta)

    logger.info("[photos] Deleted photo %s on %s by %s", safe_name, report_date, user.get("email"))
    return {"status": "deleted", "name": safe_name}
