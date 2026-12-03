"""
Chrome PMWeb Extension Distribution & Account/Workspace Pairing Router.

Endpoints:
  GET /api/extension/status   → Signed-in user, active workspace, all workspaces, & key streets
  GET /api/extension/download → Dynamically stamped `PMWeb-AutoFill-Extension.zip`
                                pre-configured with this server's live URL so any user
                                can unzip -> Load Unpacked in `chrome://extensions` with
                                zero manual URL configuration.
"""

from __future__ import annotations

import io
import json
import logging
import os
import zipfile
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.core.auth import require_user, require_user_or_download_token
from app.routers.settings import _load as _load_settings
from app.services import workspaces_db

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/extension", tags=["extension"])

_EXCLUDED_SUFFIXES = (".bak", ".tmp", ".pyc", ".DS_Store")


def _locate_extension_dir() -> str:
    """Locate `chrome-extension/` in either dev repo layout or `/app/chrome-extension` container."""
    # backend/app/routers/extension_dist.py -> up 3 = backend/ (or /app in Docker)
    pkg_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    candidates = [
        os.path.join(pkg_root, "chrome-extension"),
        os.path.join(os.path.dirname(pkg_root), "chrome-extension"),
    ]
    for path in candidates:
        if os.path.isdir(path) and os.path.isfile(os.path.join(path, "manifest.json")):
            return path
    raise HTTPException(
        status_code=500,
        detail="Chrome extension directory not found on server",
    )


def _public_origin(request: Request) -> str:
    """Resolve public `scheme://host[:port]` accounting for Railway reverse-proxy headers."""
    fwd_proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip()
    fwd_host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
    if fwd_proto and fwd_host:
        return f"{fwd_proto}://{fwd_host}"
    base = str(request.base_url).rstrip("/")
    parts = urlsplit(base)
    return f"{parts.scheme}://{parts.netloc}"


@router.get("/status")
async def get_extension_status(
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """Return active user, workspace list, and workspace street shorteners for the extension."""
    workspaces = [
        {k: v for k, v in w.items() if k != "storage_abs_path"}
        for w in workspaces_db.list_user_workspaces(user["id"])
    ]
    cfg = _load_settings() or {}
    return {
        "connected": True,
        "user": {
            "id": user["id"],
            "name": user["name"],
            "initials": user.get("initials") or "",
            "email": user["email"],
            "role": user["role"],
        },
        "active_workspace_id": user.get("active_workspace_id") or "",
        "active_workspace": user.get("active_workspace") or {},
        "workspaces": workspaces,
        "key_streets": cfg.get("key_streets") or [],
    }


@router.get("/download")
async def download_extension_zip(
    request: Request,
    _: dict[str, Any] = Depends(require_user_or_download_token),
):
    """
    Build and stream `PMWeb-AutoFill-Extension.zip` pre-stamped with this deployment's
    live origin in `manifest.json` and `core.js`.
    """
    ext_dir = _locate_extension_dir()
    origin = _public_origin(request)
    match_pattern = f"{origin}/*"

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for entry in sorted(os.listdir(ext_dir)):
            if ".bak" in entry or ".pre-" in entry or entry.endswith(_EXCLUDED_SUFFIXES):
                continue
            full_path = os.path.join(ext_dir, entry)
            if not os.path.isfile(full_path):
                continue

            if entry == "manifest.json":
                with open(full_path, "r", encoding="utf-8") as fh:
                    manifest = json.load(fh)
                host_perms: list[str] = list(manifest.get("host_permissions") or [])
                if match_pattern not in host_perms:
                    host_perms.insert(0, match_pattern)
                manifest["host_permissions"] = host_perms

                for cs in manifest.get("content_scripts") or []:
                    js_list = cs.get("js") or []
                    if "token-sync.js" in js_list:
                        matches: list[str] = list(cs.get("matches") or [])
                        if match_pattern not in matches:
                            matches.insert(0, match_pattern)
                        cs["matches"] = matches

                zf.writestr(
                    "PMWeb-AutoFill-Extension/manifest.json",
                    json.dumps(manifest, indent=4),
                )
            elif entry == "core.js":
                with open(full_path, "r", encoding="utf-8") as fh:
                    core_src = fh.read()
                needle = "const railwayUrls = ["
                if needle in core_src and origin not in core_src:
                    core_src = core_src.replace(
                        needle,
                        f"const railwayUrls = [\n            '{origin}',",
                        1,
                    )
                zf.writestr("PMWeb-AutoFill-Extension/core.js", core_src)
            else:
                zf.write(full_path, arcname=f"PMWeb-AutoFill-Extension/{entry}")

    buf.seek(0)
    logger.info("[extension] Packaged PMWeb-AutoFill-Extension.zip for origin=%s", origin)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="PMWeb-AutoFill-Extension.zip"'
        },
    )
