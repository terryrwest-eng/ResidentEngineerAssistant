"""
Daily Reporter — Authentication Router

Registration is open, but a new account cannot sign in until an administrator
approves it. The first account to register becomes that administrator — there
has to be a way in before anyone exists to grant it.
"""

import hmac
import logging
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.auth import (
    create_access_token, create_download_token, require_admin, require_user,
)
from app.core.auth import DOWNLOAD_TOKEN_TTL_MINUTES
from app.core.gemini_client import is_user_gemini_key_required
from app.services import auth_db, workspaces_db
from app.services.migrate_to_multiuser import migrate_legacy_data_to

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["auth"])


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)
    initials: str = ""
    invite_code: str = ""


class UpdateProfileRequest(BaseModel):
    name: Optional[str] = None
    initials: Optional[str] = None
    onboarding_completed: Optional[bool] = None


class SignupConfigRequest(BaseModel):
    mode: str = "approval"
    invite_code: str = ""


class LoginRequest(BaseModel):
    email: str
    password: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


class RoleRequest(BaseModel):
    role: str


@router.post("/auth/register", status_code=status.HTTP_201_CREATED)
async def register(request: RegisterRequest) -> dict[str, Any]:
    """
    Create an account.

    First user becomes administrator automatically. Subsequent accounts are
    auto-approved when signup mode is 'open' or when a valid invite code is
    supplied in 'invite' mode; otherwise they land in the admin approval queue.
    """
    is_first = auth_db.count_users() == 0
    auto_approve = False
    if not is_first:
        signup_cfg = auth_db.get_signup_config()
        mode = signup_cfg["mode"]
        expected_code = signup_cfg["invite_code"].strip()
        given_code = (request.invite_code or "").strip()
        if mode == "open":
            auto_approve = True
        elif mode == "invite" and expected_code:
            if hmac.compare_digest(given_code.upper(), expected_code.upper()):
                auto_approve = True
            elif given_code:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invite code is not valid",
                )

    try:
        user = auth_db.create_user(
            name=request.name,
            email=request.email,
            password=request.password,
            is_approved=auto_approve,
            initials=request.initials,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    if user['is_approved']:
        migrated_items: list[str] = []
        skipped_items: list[str] = []
        if is_first:
            migration = migrate_legacy_data_to(user['id'])
            migrated_items = migration['moved']
            skipped_items = migration['skipped'] + migration['failed']
            if migrated_items:
                logger.info(
                    f"Adopted {len(migrated_items)} existing items into {user['id']}"
                )
        ws = workspaces_db.ensure_default_workspace_for_user(user)
        refreshed = auth_db.get_user(user['id']) or user
        refreshed['active_workspace'] = {
            k: v for k, v in ws.items() if k != 'storage_abs_path'
        }
        return {
            'user': refreshed,
            'token': create_access_token(user['id']),
            'message': (
                'Welcome — your account is the administrator for this app.'
                if is_first
                else 'Account created and ready.'
            ),
            'migrated': migrated_items,
            'migration_skipped': skipped_items,
        }

    return {
        'user': user,
        'token': None,
        'message': 'Account created. An administrator needs to approve it before you can sign in.',
    }


@router.post("/auth/login")
async def login(request: LoginRequest) -> dict[str, Any]:
    row = auth_db.get_user_by_email(request.email)

    # Same message whether the email is unknown or the password is wrong, so
    # the response cannot be used to discover which emails have accounts.
    invalid = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail='Email or password is incorrect',
    )
    if row is None:
        raise invalid
    if not auth_db.verify_password(request.password, row['password_hash']):
        logger.info(f"Failed login for {request.email}")
        raise invalid

    if not row['is_approved']:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail='Your account is waiting for an administrator to approve it',
        )

    user = auth_db.get_user(row['id'])
    if user:
        ws = workspaces_db.ensure_default_workspace_for_user(user)
        user = auth_db.get_user(row['id']) or user
        user['active_workspace'] = {
            k: v for k, v in ws.items() if k != 'storage_abs_path'
        }
    logger.info(f"Login: {row['email']}")
    return {'user': user, 'token': create_access_token(row['id'])}


@router.get("/auth/me")
async def get_me(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    """The signed-in user. Doubles as the token validity check on app start."""
    return user


@router.put("/auth/profile")
async def update_profile(
    request: UpdateProfileRequest,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    updated = auth_db.update_user_profile(
        user['id'],
        name=request.name,
        initials=request.initials,
        onboarding_completed=request.onboarding_completed,
    )
    if not updated:
        raise HTTPException(status_code=404, detail='No such user')
    ws = workspaces_db.ensure_default_workspace_for_user(updated)
    updated['active_workspace'] = {
        k: v for k, v in ws.items() if k != 'storage_abs_path'
    }
    return {'user': updated}


@router.get("/auth/setup-state")
async def setup_state() -> dict[str, Any]:
    """
    Whether anybody has registered yet, and which signup mode is active.
    """
    cfg = auth_db.get_signup_config()
    return {
        'needs_first_user': auth_db.count_users() == 0,
        'signup_mode': cfg['mode'],
        'requires_invite_code': cfg['mode'] == 'invite' and bool(cfg['invite_code'].strip()),
        'requires_user_gemini_key': is_user_gemini_key_required(),
    }


@router.get("/auth/download-token")
async def download_token(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    """
    A short-lived token for a download that cannot send headers.

    Android opens the export URL in the system browser — a different app, with
    no access to this one's session — so the credential has to travel in the
    URL. This token expires in minutes and opens nothing but a file download.
    """
    return {
        'token': create_download_token(user['id']),
        'expires_in_minutes': DOWNLOAD_TOKEN_TTL_MINUTES,
    }


@router.post("/auth/change-password")
async def change_password(
    request: ChangePasswordRequest,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, str]:
    row = auth_db.get_user_by_email(user['email'])
    if row is None or not auth_db.verify_password(request.current_password, row['password_hash']):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='Your current password is incorrect',
        )
    try:
        auth_db.change_password(user['id'], request.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return {'message': 'Password changed'}


# ============================================
# ADMIN
# ============================================

@router.get("/auth/users")
async def list_users(_: dict[str, Any] = Depends(require_admin)) -> list[dict[str, Any]]:
    """Everyone, unapproved first — the approval queue is the point of it."""
    return auth_db.list_users()


@router.post("/auth/users/{user_id}/approve")
async def approve_user(
    user_id: str, _: dict[str, Any] = Depends(require_admin)
) -> dict[str, Any]:
    user = auth_db.set_user_approval(user_id, True)
    if user is None:
        raise HTTPException(status_code=404, detail='No such user')
    return user


@router.post("/auth/users/{user_id}/revoke")
async def revoke_user(
    user_id: str, admin: dict[str, Any] = Depends(require_admin)
) -> dict[str, Any]:
    """
    Withdraw access. Takes effect on the user's next request, not whenever
    their token expires, because approval is re-checked every time.
    """
    if user_id == admin['id']:
        raise HTTPException(status_code=400, detail='You cannot revoke your own access')
    if auth_db.count_admins(exclude_user_id=user_id) == 0:
        raise HTTPException(
            status_code=400,
            detail='That is the last administrator — promote someone else first',
        )
    user = auth_db.set_user_approval(user_id, False)
    if user is None:
        raise HTTPException(status_code=404, detail='No such user')
    return user


@router.post("/auth/users/{user_id}/role")
async def set_role(
    user_id: str, request: RoleRequest, admin: dict[str, Any] = Depends(require_admin)
) -> dict[str, Any]:
    if user_id == admin['id'] and request.role != 'admin':
        raise HTTPException(status_code=400, detail='You cannot demote yourself')
    try:
        user = auth_db.set_user_role(user_id, request.role)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if user is None:
        raise HTTPException(status_code=404, detail='No such user')
    return user


@router.delete("/auth/users/{user_id}")
async def delete_user(
    user_id: str, admin: dict[str, Any] = Depends(require_admin)
) -> dict[str, str]:
    """
    Delete an account. Their reports stay on disk — an accidental click here
    should not destroy someone's work.
    """
    if user_id == admin['id']:
        raise HTTPException(status_code=400, detail='You cannot delete your own account')
    if auth_db.count_admins(exclude_user_id=user_id) == 0:
        raise HTTPException(
            status_code=400,
            detail='That is the last administrator — promote someone else first',
        )
    if not auth_db.delete_user(user_id):
        raise HTTPException(status_code=404, detail='No such user')
    return {'message': 'Account deleted. Their data directory was left in place.'}


@router.get("/auth/signup-config")
async def get_signup_config(_: dict[str, Any] = Depends(require_admin)) -> dict[str, str]:
    return auth_db.get_signup_config()


@router.put("/auth/signup-config")
async def update_signup_config(
    request: SignupConfigRequest,
    _: dict[str, Any] = Depends(require_admin),
) -> dict[str, str]:
    try:
        return auth_db.set_signup_config(request.mode, request.invite_code)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
