"""
Multi-Project & Shared Team Workspaces Store (backed by `auth.db`).

Architecture:
  - Every user starts with a Default Workspace whose `storage_relpath` points to
    `users/<user-id>` — zero file migration required for existing installations.
  - Every additional workspace created (`+ New Workspace` or a Shared Team
    Workspace) owns an isolated directory tree under `workspaces/<workspace-id>/`
    with its own `reporter.db`, `reports/`, `photos/`, `specs/`, `schedules/`,
    `dispatches/`, `backfill/`, `tasks/`, `emails/`, and `settings.json`.
  - `workspace_members` grants access (`owner`, `admin`, `inspector`, `viewer`)
    so a Resident Engineer can share a job workspace with field inspectors while
    keeping private workspaces 100% isolated.
"""

from __future__ import annotations

import json
import logging
import os
import secrets
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from app.core.paths import ROOT_DIR, ensure_workspace_dirs, user_root
from app.services import auth_db

logger = logging.getLogger(__name__)

VALID_WORKSPACE_ROLES = ("owner", "admin", "inspector", "viewer")
_JOIN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_ws_schema_ready = False


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _generate_join_code() -> str:
    part1 = "".join(secrets.choice(_JOIN_ALPHABET) for _ in range(4))
    part2 = "".join(secrets.choice(_JOIN_ALPHABET) for _ in range(4))
    return f"{part1}-{part2}"


def init_workspaces_schema() -> None:
    """Ensure `workspaces` and `workspace_members` tables exist in `auth.db`."""
    global _ws_schema_ready
    conn = auth_db.get_auth_connection()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS workspaces (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                project_number TEXT NOT NULL DEFAULT '',
                prime_contractor TEXT NOT NULL DEFAULT '',
                report_profile TEXT NOT NULL DEFAULT 'morena',
                owner_id TEXT NOT NULL,
                storage_relpath TEXT NOT NULL,
                join_code TEXT NOT NULL DEFAULT '',
                is_shared INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE UNIQUE INDEX IF NOT EXISTS idx_workspaces_join_code
                ON workspaces(join_code) WHERE join_code != '';

            CREATE TABLE IF NOT EXISTS workspace_members (
                workspace_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'inspector',
                joined_at TEXT NOT NULL,
                PRIMARY KEY (workspace_id, user_id)
            );

            CREATE INDEX IF NOT EXISTS idx_workspace_members_user
                ON workspace_members(user_id);
            """
        )
        conn.commit()
        _ws_schema_ready = True
    finally:
        conn.close()


def _conn() -> sqlite3.Connection:
    if not _ws_schema_ready:
        init_workspaces_schema()
    return auth_db.get_auth_connection()


def _abs_storage_path(storage_relpath: str) -> str:
    norm = os.path.normpath(storage_relpath.lstrip("/\\"))
    full = os.path.abspath(os.path.join(ROOT_DIR, norm))
    root_abs = os.path.abspath(ROOT_DIR)
    if os.path.commonpath([root_abs, full]) != root_abs:
        raise ValueError(f"Invalid workspace storage path outside ROOT_DIR: {storage_relpath!r}")
    return full


def _shape_workspace_row(
    row: sqlite3.Row,
    member_role: str,
    member_count: int = 1,
) -> dict[str, Any]:
    can_manage = member_role in ("owner", "admin")
    storage_abs = _abs_storage_path(row["storage_relpath"])
    return {
        "id": row["id"],
        "name": row["name"],
        "project_number": row["project_number"] or "",
        "prime_contractor": row["prime_contractor"] or "",
        "report_profile": row["report_profile"] or "morena",
        "owner_id": row["owner_id"],
        "role": member_role,
        "member_count": member_count,
        "is_shared": bool(row["is_shared"]) or member_count > 1,
        "join_code": row["join_code"] if can_manage else "",
        "storage_abs_path": storage_abs,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _detect_existing_user_data(u_root: str) -> tuple[bool, dict[str, Any]]:
    """Check whether `data/users/<id>` already holds reports or settings."""
    settings_path = os.path.join(u_root, "settings.json")
    reports_path = os.path.join(u_root, "reports")
    loaded_settings: dict[str, Any] = {}
    has_settings = os.path.isfile(settings_path)
    if has_settings:
        try:
            with open(settings_path, "r", encoding="utf-8") as fh:
                loaded_settings = json.load(fh) or {}
        except Exception as exc:
            logger.warning("[workspaces] Could not read existing settings at %s: %s", settings_path, exc)

    has_reports = False
    if os.path.isdir(reports_path):
        try:
            has_reports = any(name.endswith(".json") for name in os.listdir(reports_path))
        except OSError:
            has_reports = False

    return (has_settings or has_reports), loaded_settings


def ensure_default_workspace_for_user(user: dict[str, Any]) -> dict[str, Any]:
    """
    Guarantee the user belongs to at least one workspace and return their active one.
    Existing user directories (`users/<id>`) become Workspace #1 in-place without
    moving any files on disk.
    """
    uid = user["id"]
    existing_list = list_user_workspaces(uid)
    if existing_list:
        active_id = (user.get("active_workspace_id") or "").strip()
        for ws in existing_list:
            if ws["id"] == active_id:
                return ws
        first = existing_list[0]
        auth_db.update_user_profile(uid, active_workspace_id=first["id"])
        return first

    u_root = user_root(uid)
    ensure_workspace_dirs(u_root)
    has_existing_data, loaded_settings = _detect_existing_user_data(u_root)

    default_name = (
        str(loaded_settings.get("default_project") or "").strip()
        or str(loaded_settings.get("word_filename_prefix") or "").strip()
        or "Morena Conveyance North"
    )
    proj_num = (
        str(loaded_settings.get("default_project_number") or "").strip()
        or str(loaded_settings.get("project_number") or "").strip()
    )
    prime = str(loaded_settings.get("default_company") or "").strip() or "OHL NA"
    ws_id = str(uuid.uuid4())
    rel_path = f"users/{uid}"
    now = _now()

    conn = _conn()
    try:
        join_code = _generate_join_code()
        conn.execute(
            """
            INSERT INTO workspaces
              (id, name, project_number, prime_contractor, report_profile,
               owner_id, storage_relpath, join_code, is_shared, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'morena', ?, ?, ?, 0, ?, ?)
            """,
            (ws_id, default_name, proj_num, prime, uid, rel_path, join_code, now, now),
        )
        conn.execute(
            """
            INSERT INTO workspace_members (workspace_id, user_id, role, joined_at)
            VALUES (?, ?, 'owner', ?)
            """,
            (ws_id, uid, now),
        )
        conn.commit()
    finally:
        conn.close()

    auth_db.update_user_profile(
        uid,
        active_workspace_id=ws_id,
        onboarding_completed=True if has_existing_data else None,
    )
    logger.info(
        "[workspaces] Created default workspace %s (%s) for user %s (existing_data=%s)",
        ws_id,
        default_name,
        uid,
        has_existing_data,
    )
    created = get_workspace_for_user(ws_id, uid)
    assert created is not None
    return created


def list_user_workspaces(user_id: str) -> list[dict[str, Any]]:
    conn = _conn()
    try:
        rows = conn.execute(
            """
            SELECT w.*, m.role AS member_role,
                   (SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id) AS member_count
            FROM workspaces w
            JOIN workspace_members m ON m.workspace_id = w.id
            WHERE m.user_id = ?
            ORDER BY w.created_at ASC
            """,
            (user_id,),
        ).fetchall()
        return [
            _shape_workspace_row(r, r["member_role"], int(r["member_count"] or 1))
            for r in rows
        ]
    finally:
        conn.close()


def get_workspace_for_user(workspace_id: str, user_id: str) -> Optional[dict[str, Any]]:
    if not workspace_id or not user_id:
        return None
    conn = _conn()
    try:
        row = conn.execute(
            """
            SELECT w.*, m.role AS member_role,
                   (SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id) AS member_count
            FROM workspaces w
            JOIN workspace_members m ON m.workspace_id = w.id
            WHERE w.id = ? AND m.user_id = ?
            """,
            (workspace_id, user_id),
        ).fetchone()
        if not row:
            return None
        return _shape_workspace_row(row, row["member_role"], int(row["member_count"] or 1))
    finally:
        conn.close()


def resolve_request_workspace(
    user: dict[str, Any],
    requested_workspace_id: Optional[str] = None,
) -> dict[str, Any]:
    """
    Resolve and validate the workspace for an incoming authenticated HTTP request.
    Raises PermissionError if `requested_workspace_id` is explicitly specified and
    the user is not a member of that workspace.
    """
    default_ws = ensure_default_workspace_for_user(user)
    req_id = (requested_workspace_id or "").strip()
    if not req_id:
        return default_ws

    target = get_workspace_for_user(req_id, user["id"])
    if target is None:
        raise PermissionError("You do not have access to the requested workspace")

    if user.get("active_workspace_id") != req_id:
        auth_db.update_user_profile(user["id"], active_workspace_id=req_id)
    return target


def create_workspace(
    owner_id: str,
    *,
    name: str,
    project_number: str = "",
    prime_contractor: str = "",
    report_profile: str = "morena",
    is_shared: bool = False,
    initial_settings: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    clean_name = (name or "").strip()
    if not clean_name:
        raise ValueError("Workspace / Project name is required")

    ws_id = str(uuid.uuid4())
    rel_path = f"workspaces/{ws_id}"
    abs_path = _abs_storage_path(rel_path)
    ensure_workspace_dirs(abs_path)

    now = _now()
    join_code = _generate_join_code()
    conn = _conn()
    try:
        conn.execute(
            """
            INSERT INTO workspaces
              (id, name, project_number, prime_contractor, report_profile,
               owner_id, storage_relpath, join_code, is_shared, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ws_id,
                clean_name,
                (project_number or "").strip(),
                (prime_contractor or "").strip(),
                (report_profile or "morena").strip() or "morena",
                owner_id,
                rel_path,
                join_code,
                1 if is_shared else 0,
                now,
                now,
            ),
        )
        conn.execute(
            """
            INSERT INTO workspace_members (workspace_id, user_id, role, joined_at)
            VALUES (?, ?, 'owner', ?)
            """,
            (ws_id, owner_id, now),
        )
        conn.commit()
    finally:
        conn.close()

    if initial_settings:
        settings_path = os.path.join(abs_path, "settings.json")
        payload = dict(initial_settings)
        payload["updated_at"] = now
        with open(settings_path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2)

    auth_db.update_user_profile(owner_id, active_workspace_id=ws_id)
    logger.info("[workspaces] Created workspace %s (%s) for owner %s", ws_id, clean_name, owner_id)
    ws = get_workspace_for_user(ws_id, owner_id)
    assert ws is not None
    return ws


def update_workspace_meta(
    workspace_id: str,
    actor_user_id: str,
    *,
    name: Optional[str] = None,
    project_number: Optional[str] = None,
    prime_contractor: Optional[str] = None,
    report_profile: Optional[str] = None,
    is_shared: Optional[bool] = None,
) -> dict[str, Any]:
    ws = get_workspace_for_user(workspace_id, actor_user_id)
    if not ws:
        raise PermissionError("Workspace not found")
    if ws["role"] not in ("owner", "admin"):
        raise PermissionError("Only workspace owners or admins can update workspace details")

    updates: list[str] = []
    params: list[Any] = []
    if name is not None and name.strip():
        updates.append("name = ?")
        params.append(name.strip())
    if project_number is not None:
        updates.append("project_number = ?")
        params.append(project_number.strip())
    if prime_contractor is not None:
        updates.append("prime_contractor = ?")
        params.append(prime_contractor.strip())
    if report_profile is not None and report_profile.strip():
        updates.append("report_profile = ?")
        params.append(report_profile.strip())
    if is_shared is not None:
        updates.append("is_shared = ?")
        params.append(1 if is_shared else 0)

    if updates:
        updates.append("updated_at = ?")
        params.append(_now())
        params.append(workspace_id)
        conn = _conn()
        try:
            conn.execute(
                f"UPDATE workspaces SET {', '.join(updates)} WHERE id = ?",
                tuple(params),
            )
            conn.commit()
        finally:
            conn.close()

    updated = get_workspace_for_user(workspace_id, actor_user_id)
    assert updated is not None
    return updated


def switch_active_workspace(user_id: str, workspace_id: str) -> dict[str, Any]:
    ws = get_workspace_for_user(workspace_id, user_id)
    if not ws:
        raise PermissionError("You do not have access to that workspace")
    auth_db.update_user_profile(user_id, active_workspace_id=workspace_id)
    return ws


def list_workspace_members(workspace_id: str, actor_user_id: str) -> list[dict[str, Any]]:
    ws = get_workspace_for_user(workspace_id, actor_user_id)
    if not ws:
        raise PermissionError("Workspace not found")
    conn = _conn()
    try:
        rows = conn.execute(
            """
            SELECT m.user_id, m.role, m.joined_at, u.name, u.email, u.initials
            FROM workspace_members m
            JOIN users u ON u.id = m.user_id
            WHERE m.workspace_id = ?
            ORDER BY CASE m.role
                WHEN 'owner' THEN 0
                WHEN 'admin' THEN 1
                WHEN 'inspector' THEN 2
                ELSE 3
            END, u.name ASC
            """,
            (workspace_id,),
        ).fetchall()
        return [
            {
                "user_id": r["user_id"],
                "name": r["name"],
                "initials": r["initials"] or auth_db.derive_initials(r["name"]),
                "email": r["email"],
                "role": r["role"],
                "joined_at": r["joined_at"],
            }
            for r in rows
        ]
    finally:
        conn.close()


def invite_member_by_email(
    workspace_id: str,
    actor_user_id: str,
    email: str,
    role: str = "inspector",
) -> dict[str, Any]:
    ws = get_workspace_for_user(workspace_id, actor_user_id)
    if not ws or ws["role"] not in ("owner", "admin"):
        raise PermissionError("Only workspace owners or admins can invite members")

    clean_role = (role or "inspector").strip().lower()
    if clean_role not in ("admin", "inspector", "viewer"):
        raise ValueError("Role must be 'admin', 'inspector', or 'viewer'")

    target_row = auth_db.get_user_by_email(email)
    if not target_row:
        raise ValueError(
            f"No account found for {email.strip()}. Have them register first or share Join Code {ws['join_code']}."
        )

    target_id = target_row["id"]
    now = _now()
    conn = _conn()
    try:
        conn.execute(
            """
            INSERT OR REPLACE INTO workspace_members (workspace_id, user_id, role, joined_at)
            VALUES (?, ?, ?, ?)
            """,
            (workspace_id, target_id, clean_role, now),
        )
        conn.execute(
            "UPDATE workspaces SET is_shared = 1, updated_at = ? WHERE id = ?",
            (now, workspace_id),
        )
        conn.commit()
    finally:
        conn.close()

    logger.info(
        "[workspaces] Added user %s (%s) to workspace %s as %s",
        target_id,
        email,
        workspace_id,
        clean_role,
    )
    return {
        "user_id": target_id,
        "name": target_row["name"],
        "email": target_row["email"],
        "role": clean_role,
        "joined_at": now,
    }


def join_workspace_by_code(user_id: str, join_code: str) -> dict[str, Any]:
    clean_code = (join_code or "").strip().upper()
    if not clean_code:
        raise ValueError("Join code is required")

    conn = _conn()
    try:
        ws_row = conn.execute(
            "SELECT * FROM workspaces WHERE upper(join_code) = ?",
            (clean_code,),
        ).fetchone()
        if not ws_row:
            raise ValueError("Invalid workspace join code")

        ws_id = ws_row["id"]
        existing = conn.execute(
            "SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
            (ws_id, user_id),
        ).fetchone()
        now = _now()
        if not existing:
            conn.execute(
                """
                INSERT INTO workspace_members (workspace_id, user_id, role, joined_at)
                VALUES (?, ?, 'inspector', ?)
                """,
                (ws_id, user_id, now),
            )
            conn.execute(
                "UPDATE workspaces SET is_shared = 1, updated_at = ? WHERE id = ?",
                (now, ws_id),
            )
            conn.commit()
    finally:
        conn.close()

    auth_db.update_user_profile(user_id, active_workspace_id=ws_id)
    joined = get_workspace_for_user(ws_id, user_id)
    assert joined is not None
    return joined


def remove_workspace_member(workspace_id: str, actor_user_id: str, target_user_id: str) -> None:
    ws = get_workspace_for_user(workspace_id, actor_user_id)
    if not ws:
        raise PermissionError("Workspace not found")
    if actor_user_id != target_user_id and ws["role"] not in ("owner", "admin"):
        raise PermissionError("Only workspace owners or admins can remove members")
    if target_user_id == ws["owner_id"]:
        raise ValueError("The workspace owner cannot be removed")

    conn = _conn()
    try:
        conn.execute(
            "DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
            (workspace_id, target_user_id),
        )
        conn.commit()
    finally:
        conn.close()


def regenerate_join_code(workspace_id: str, actor_user_id: str) -> str:
    ws = get_workspace_for_user(workspace_id, actor_user_id)
    if not ws or ws["role"] not in ("owner", "admin"):
        raise PermissionError("Only workspace owners or admins can rotate the join code")
    new_code = _generate_join_code()
    conn = _conn()
    try:
        conn.execute(
            "UPDATE workspaces SET join_code = ?, updated_at = ? WHERE id = ?",
            (new_code, _now(), workspace_id),
        )
        conn.commit()
    finally:
        conn.close()
    return new_code
