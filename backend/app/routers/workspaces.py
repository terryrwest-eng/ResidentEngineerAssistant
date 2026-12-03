"""
Workspaces Router — Multi-Project Switcher & Shared Team Workspaces.

Endpoints:
  GET    /api/workspaces                       → List caller's workspaces + active workspace
  POST   /api/workspaces                       → Create a new project workspace (with optional initial settings)
  PUT    /api/workspaces/{workspace_id}        → Update workspace metadata (name, contract #, prime, profile)
  POST   /api/workspaces/{workspace_id}/switch → Switch caller's active workspace (updates web & Chrome extension)
  POST   /api/workspaces/join                  → Join a shared team workspace using an 8-char Join Code
  GET    /api/workspaces/{workspace_id}/members                → List team members
  POST   /api/workspaces/{workspace_id}/members                → Invite team member by email
  DELETE /api/workspaces/{workspace_id}/members/{target_uid}   → Remove member
  POST   /api/workspaces/{workspace_id}/rotate-code            → Regenerate join code
"""

from __future__ import annotations

import logging
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.auth import require_user
from app.services import workspaces_db

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/workspaces", tags=["workspaces"])


class CreateWorkspaceRequest(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    project_number: str = ""
    prime_contractor: str = ""
    report_profile: str = "morena"
    is_shared: bool = False
    initial_settings: Optional[dict[str, Any]] = None


class UpdateWorkspaceRequest(BaseModel):
    name: Optional[str] = None
    project_number: Optional[str] = None
    prime_contractor: Optional[str] = None
    report_profile: Optional[str] = None
    is_shared: Optional[bool] = None


class InviteMemberRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    role: str = "inspector"


class JoinByCodeRequest(BaseModel):
    join_code: str = Field(min_length=3, max_length=32)


def _strip_internal(ws: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in ws.items() if k != "storage_abs_path"}


@router.get("")
async def list_workspaces(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    items = [_strip_internal(w) for w in workspaces_db.list_user_workspaces(user["id"])]
    return {
        "workspaces": items,
        "active_workspace_id": user.get("active_workspace_id", ""),
    }


@router.post("", status_code=201)
async def create_workspace(
    payload: CreateWorkspaceRequest,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        created = workspaces_db.create_workspace(
            user["id"],
            name=payload.name,
            project_number=payload.project_number,
            prime_contractor=payload.prime_contractor,
            report_profile=payload.report_profile,
            is_shared=payload.is_shared,
            initial_settings=payload.initial_settings,
        )
        return {"workspace": _strip_internal(created)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.put("/{workspace_id}")
async def update_workspace(
    workspace_id: str,
    payload: UpdateWorkspaceRequest,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        updated = workspaces_db.update_workspace_meta(
            workspace_id,
            user["id"],
            name=payload.name,
            project_number=payload.project_number,
            prime_contractor=payload.prime_contractor,
            report_profile=payload.report_profile,
            is_shared=payload.is_shared,
        )
        return {"workspace": _strip_internal(updated)}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{workspace_id}/switch")
async def switch_workspace(
    workspace_id: str,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        switched = workspaces_db.switch_active_workspace(user["id"], workspace_id)
        return {"workspace": _strip_internal(switched)}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.post("/join")
async def join_workspace(
    payload: JoinByCodeRequest,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        joined = workspaces_db.join_workspace_by_code(user["id"], payload.join_code)
        return {"workspace": _strip_internal(joined)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{workspace_id}/members")
async def get_members(
    workspace_id: str,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        members = workspaces_db.list_workspace_members(workspace_id, user["id"])
        ws = workspaces_db.get_workspace_for_user(workspace_id, user["id"])
        return {
            "members": members,
            "join_code": ws["join_code"] if ws else "",
            "is_shared": bool(ws and ws["is_shared"]),
        }
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.post("/{workspace_id}/members")
async def add_member(
    workspace_id: str,
    payload: InviteMemberRequest,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        member = workspaces_db.invite_member_by_email(
            workspace_id, user["id"], payload.email, payload.role
        )
        return {"member": member}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/{workspace_id}/members/{target_user_id}")
async def remove_member(
    workspace_id: str,
    target_user_id: str,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        workspaces_db.remove_workspace_member(workspace_id, user["id"], target_user_id)
        return {"status": "removed"}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{workspace_id}/rotate-code")
async def rotate_join_code(
    workspace_id: str,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        new_code = workspaces_db.regenerate_join_code(workspace_id, user["id"])
        return {"join_code": new_code}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
