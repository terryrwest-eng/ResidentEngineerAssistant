"""
Daily Reporter — the identity store.

The one database that is not per-user. It answers "who are the users and what
are they allowed to do", which by definition cannot live inside any one user's
directory.

It holds nothing else. No reports, no settings, no trackers — those live in the
asking user's own database, which is what keeps them apart.
"""

import base64
import hashlib
import logging
import os
import secrets
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

import bcrypt
from cryptography.fernet import Fernet, InvalidToken

from app.core.paths import AUTH_DB_PATH, ensure_root_dirs

logger = logging.getLogger(__name__)

# Bcrypt truncates silently at 72 bytes. Reject longer rather than accept a
# password where only the first 72 bytes are actually checked.
MAX_PASSWORD_BYTES = 72
MIN_PASSWORD_LENGTH = 8


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


_schema_ready = False


def get_auth_connection() -> sqlite3.Connection:
    """
    Open the identity store, creating its schema the first time.

    Lazily rather than relying on the startup hook having run: the schema is
    what every query here depends on, and a connection that assumes somebody
    else created it fails confusingly (and differently under a test client,
    which does not run the lifespan). CREATE TABLE IF NOT EXISTS is idempotent,
    so the flag is only there to keep it off the hot path.
    """
    global _schema_ready
    if not _schema_ready:
        init_auth_database()
    conn = sqlite3.connect(AUTH_DB_PATH)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=5000")
    conn.row_factory = sqlite3.Row
    return conn


def init_auth_database() -> None:
    """Create the identity store. Called on startup and on first use."""
    global _schema_ready
    ensure_root_dirs()
    conn = sqlite3.connect(AUTH_DB_PATH)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=5000")
    conn.row_factory = sqlite3.Row
    try:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                is_approved INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            -- Email is the login handle, matched case-insensitively so
            -- "Terry@..." and "terry@..." cannot become two accounts.
            CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email
                ON users(lower(email));

            -- Signing secret for session tokens, generated once and kept so
            -- tokens survive a restart.
            CREATE TABLE IF NOT EXISTS auth_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
        """)
        existing_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(users)").fetchall()
        }
        migrations = [
            ("initials", "TEXT NOT NULL DEFAULT ''"),
            ("gemini_api_key_enc", "TEXT NOT NULL DEFAULT ''"),
            ("active_workspace_id", "TEXT NOT NULL DEFAULT ''"),
            ("onboarding_completed", "INTEGER NOT NULL DEFAULT 0"),
        ]
        for col_name, col_def in migrations:
            if col_name not in existing_cols:
                conn.execute(f"ALTER TABLE users ADD COLUMN {col_name} {col_def}")
                logger.info(f"Migrated users table: added {col_name}")
        conn.commit()
        _schema_ready = True
        logger.info(f"Auth database initialized at {AUTH_DB_PATH}")
    finally:
        conn.close()


def get_or_create_secret() -> str:
    """
    The token signing key.

    Read from JWT_SECRET when set — on Railway that keeps tokens valid across
    redeploys even if the volume is replaced. Otherwise generated once and
    stored, so a restart does not log everybody out.
    """
    env_secret = os.environ.get("JWT_SECRET", "").strip()
    if env_secret:
        return env_secret

    conn = get_auth_connection()
    try:
        row = conn.execute("SELECT value FROM auth_config WHERE key = 'jwt_secret'").fetchone()
        if row:
            return row["value"]
        secret = secrets.token_urlsafe(48)
        conn.execute(
            "INSERT INTO auth_config (key, value) VALUES ('jwt_secret', ?)", (secret,)
        )
        conn.commit()
        logger.info("Generated a new token signing secret")
        return secret
    finally:
        conn.close()


# ============================================
# PASSWORDS
# ============================================

def hash_password(password: str) -> str:
    """
    Hash with bcrypt.

    Used directly rather than through passlib: passlib 1.7.4 reads
    bcrypt.__about__.__version__, which bcrypt 4.x removed, so every call logs
    an AttributeError traceback before recovering. Both are pinned in
    requirements; going straight to bcrypt drops a layer and the noise with it.
    """
    encoded = password.encode('utf-8')
    if len(encoded) > MAX_PASSWORD_BYTES:
        raise ValueError(f'Password must be at most {MAX_PASSWORD_BYTES} bytes')
    return bcrypt.hashpw(encoded, bcrypt.gensalt()).decode('utf-8')


def verify_password(password: str, password_hash: str) -> bool:
    """Check a password. False on any malformed hash rather than raising."""
    try:
        encoded = password.encode('utf-8')
        if len(encoded) > MAX_PASSWORD_BYTES:
            return False
        return bcrypt.checkpw(encoded, password_hash.encode('utf-8'))
    except (ValueError, TypeError) as exc:
        logger.warning(f"Password check failed against a malformed hash: {exc}")
        return False


def validate_password(password: str) -> Optional[str]:
    """Return a complaint about the password, or None if it is acceptable."""
    if len(password) < MIN_PASSWORD_LENGTH:
        return f'Password must be at least {MIN_PASSWORD_LENGTH} characters'
    if len(password.encode('utf-8')) > MAX_PASSWORD_BYTES:
        return f'Password must be at most {MAX_PASSWORD_BYTES} bytes'
    return None


def derive_initials(name: str) -> str:
    """Derive 1-4 uppercase initials from a person's full name."""
    parts = [p for p in (name or '').strip().split() if p]
    if not parts:
        return ''
    return ''.join(p[0].upper() for p in parts[:4] if p[0].isalnum())


def _fernet_cipher() -> Fernet:
    """Symmetric cipher derived from the persistent auth secret."""
    digest = hashlib.sha256(get_or_create_secret().encode('utf-8')).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(plain_text: str) -> str:
    clean = (plain_text or '').strip()
    if not clean:
        return ''
    return _fernet_cipher().encrypt(clean.encode('utf-8')).decode('utf-8')


def decrypt_secret(cipher_text: str) -> str:
    raw = (cipher_text or '').strip()
    if not raw:
        return ''
    try:
        return _fernet_cipher().decrypt(raw.encode('utf-8')).decode('utf-8')
    except (InvalidToken, ValueError) as exc:
        logger.warning(f"Stored encrypted secret could not be decrypted: {exc}")
        return ''


# ============================================
# USERS
# ============================================

def _row_to_user(row: sqlite3.Row) -> dict[str, Any]:
    """Shape a row for the API. Never includes password hashes or raw API keys."""
    keys = row.keys()
    raw_initials = (row['initials'] if 'initials' in keys else '') or ''
    enc_key = (row['gemini_api_key_enc'] if 'gemini_api_key_enc' in keys else '') or ''
    return {
        'id': row['id'],
        'name': row['name'],
        'initials': raw_initials or derive_initials(row['name']),
        'email': row['email'],
        'role': row['role'],
        'is_approved': bool(row['is_approved']),
        'has_gemini_key': bool(enc_key and decrypt_secret(enc_key)),
        'active_workspace_id': (row['active_workspace_id'] if 'active_workspace_id' in keys else '') or '',
        'onboarding_completed': bool(row['onboarding_completed']) if 'onboarding_completed' in keys else False,
        'created_at': row['created_at'],
    }


def count_users() -> int:
    conn = get_auth_connection()
    try:
        return conn.execute("SELECT COUNT(*) AS n FROM users").fetchone()['n']
    finally:
        conn.close()


def create_user(name: str, email: str, password: str,
                role: str = 'user', is_approved: bool = False,
                initials: str = '') -> dict[str, Any]:
    """
    Register a user. Raises ValueError if the email is taken.

    The FIRST user to register becomes an approved admin — somebody has to be
    able to approve everyone else, and there is no other way in. Every account
    after that starts unapproved unless `is_approved=True` is passed (e.g. valid
    invite code).
    """
    complaint = validate_password(password)
    if complaint:
        raise ValueError(complaint)

    email = email.strip()
    if not email:
        raise ValueError('Email is required')
    if not name.strip():
        raise ValueError('Name is required')

    first_user = count_users() == 0
    if first_user:
        role, is_approved = 'admin', True

    resolved_initials = (initials or '').strip().upper()[:6] or derive_initials(name)
    user_id = str(uuid.uuid4())
    now = _now()
    conn = get_auth_connection()
    try:
        conn.execute(
            """INSERT INTO users
               (id, name, initials, email, password_hash, role, is_approved, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (user_id, name.strip(), resolved_initials, email, hash_password(password),
             role, 1 if is_approved else 0, now, now),
        )
        conn.commit()
    except sqlite3.IntegrityError as exc:
        raise ValueError('An account with that email already exists') from exc
    finally:
        conn.close()

    logger.info(f"Created user {user_id} ({email}) role={role} approved={is_approved}")
    return get_user(user_id)  # type: ignore[return-value]


def get_user(user_id: str) -> Optional[dict[str, Any]]:
    conn = get_auth_connection()
    try:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _row_to_user(row) if row else None
    finally:
        conn.close()


def get_user_by_email(email: str) -> Optional[sqlite3.Row]:
    """The raw row, password hash included — for the login check only."""
    conn = get_auth_connection()
    try:
        return conn.execute(
            "SELECT * FROM users WHERE lower(email) = lower(?)", (email.strip(),)
        ).fetchone()
    finally:
        conn.close()


def list_users() -> list[dict[str, Any]]:
    conn = get_auth_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM users ORDER BY is_approved ASC, created_at ASC"
        ).fetchall()
        return [_row_to_user(r) for r in rows]
    finally:
        conn.close()


def set_user_approval(user_id: str, approved: bool) -> Optional[dict[str, Any]]:
    conn = get_auth_connection()
    try:
        cur = conn.execute(
            "UPDATE users SET is_approved = ?, updated_at = ? WHERE id = ?",
            (1 if approved else 0, _now(), user_id),
        )
        conn.commit()
        if cur.rowcount == 0:
            return None
    finally:
        conn.close()
    logger.info(f"User {user_id} approval set to {approved}")
    return get_user(user_id)


def set_user_role(user_id: str, role: str) -> Optional[dict[str, Any]]:
    if role not in ('user', 'admin'):
        raise ValueError("Role must be 'user' or 'admin'")
    conn = get_auth_connection()
    try:
        cur = conn.execute(
            "UPDATE users SET role = ?, updated_at = ? WHERE id = ?",
            (role, _now(), user_id),
        )
        conn.commit()
        if cur.rowcount == 0:
            return None
    finally:
        conn.close()
    return get_user(user_id)


def count_admins(exclude_user_id: str = '') -> int:
    """Approved admins, optionally ignoring one — used to refuse self-lockout."""
    conn = get_auth_connection()
    try:
        return conn.execute(
            "SELECT COUNT(*) AS n FROM users "
            "WHERE role = 'admin' AND is_approved = 1 AND id != ?",
            (exclude_user_id,),
        ).fetchone()['n']
    finally:
        conn.close()


def change_password(user_id: str, new_password: str) -> bool:
    complaint = validate_password(new_password)
    if complaint:
        raise ValueError(complaint)
    conn = get_auth_connection()
    try:
        cur = conn.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            (hash_password(new_password), _now(), user_id),
        )
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def delete_user(user_id: str) -> bool:
    """
    Remove an account. Their data directory is deliberately left on disk — an
    accidental delete should not destroy somebody's reports, and the directory
    can be reattached or removed by hand.
    """
    conn = get_auth_connection()
    try:
        cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()
        if cur.rowcount:
            logger.info(f"Deleted user {user_id} (data directory left in place)")
        return cur.rowcount > 0
    finally:
        conn.close()


# ============================================
# PER-USER PERSISTENT PROFILE & GEMINI KEY
# ============================================

def set_user_gemini_key(user_id: str, plain_key: str) -> bool:
    """Persist an encrypted Gemini API key in auth.db on the server volume."""
    encrypted = encrypt_secret(plain_key)
    conn = get_auth_connection()
    try:
        cur = conn.execute(
            "UPDATE users SET gemini_api_key_enc = ?, updated_at = ? WHERE id = ?",
            (encrypted, _now(), user_id),
        )
        conn.commit()
        if cur.rowcount:
            logger.info(f"Updated persistent Gemini API key for user {user_id}")
        return cur.rowcount > 0
    finally:
        conn.close()


def get_user_gemini_key(user_id: str) -> str:
    """Decrypt and return the user's personal Gemini API key, or empty string."""
    if not user_id:
        return ''
    conn = get_auth_connection()
    try:
        row = conn.execute(
            "SELECT gemini_api_key_enc FROM users WHERE id = ?", (user_id,)
        ).fetchone()
        if not row or not row['gemini_api_key_enc']:
            return ''
        return decrypt_secret(row['gemini_api_key_enc'])
    finally:
        conn.close()


def update_user_profile(
    user_id: str,
    *,
    name: Optional[str] = None,
    initials: Optional[str] = None,
    active_workspace_id: Optional[str] = None,
    onboarding_completed: Optional[bool] = None,
) -> Optional[dict[str, Any]]:
    """Update non-credential user profile fields atomically."""
    updates: list[str] = []
    params: list[Any] = []
    if name is not None and name.strip():
        updates.append("name = ?")
        params.append(name.strip())
    if initials is not None:
        updates.append("initials = ?")
        params.append(initials.strip().upper()[:6])
    if active_workspace_id is not None:
        updates.append("active_workspace_id = ?")
        params.append(active_workspace_id.strip())
    if onboarding_completed is not None:
        updates.append("onboarding_completed = ?")
        params.append(1 if onboarding_completed else 0)
    if not updates:
        return get_user(user_id)

    updates.append("updated_at = ?")
    params.append(_now())
    params.append(user_id)

    conn = get_auth_connection()
    try:
        conn.execute(
            f"UPDATE users SET {', '.join(updates)} WHERE id = ?",
            tuple(params),
        )
        conn.commit()
    finally:
        conn.close()
    return get_user(user_id)


def get_signup_config() -> dict[str, str]:
    """
    How new accounts join:
      - 'approval' (default): admin approves in People tab
      - 'invite': instant sign-in if matching invite code is entered (otherwise falls back to approval queue)
      - 'open': instant sign-in for all new registrations
    """
    default_mode = os.environ.get("SIGNUP_MODE", "approval").strip().lower()
    if default_mode not in ("approval", "invite", "open"):
        default_mode = "approval"
    default_code = os.environ.get("SIGNUP_INVITE_CODE", "").strip()

    conn = get_auth_connection()
    try:
        rows = {
            r["key"]: r["value"]
            for r in conn.execute(
                "SELECT key, value FROM auth_config WHERE key IN ('signup_mode', 'signup_invite_code')"
            ).fetchall()
        }
    finally:
        conn.close()

    mode = rows.get("signup_mode") or default_mode
    invite_code = rows.get("signup_invite_code")
    if invite_code is None:
        invite_code = default_code
    return {"mode": mode, "invite_code": invite_code}


def set_signup_config(mode: str, invite_code: str = "") -> dict[str, str]:
    clean_mode = (mode or "approval").strip().lower()
    if clean_mode not in ("approval", "invite", "open"):
        raise ValueError("Signup mode must be 'approval', 'invite', or 'open'")
    clean_code = (invite_code or "").strip()
    conn = get_auth_connection()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO auth_config (key, value) VALUES ('signup_mode', ?)",
            (clean_mode,),
        )
        conn.execute(
            "INSERT OR REPLACE INTO auth_config (key, value) VALUES ('signup_invite_code', ?)",
            (clean_code,),
        )
        conn.commit()
    finally:
        conn.close()
    logger.info(f"Updated signup config: mode={clean_mode} has_code={bool(clean_code)}")
    return get_signup_config()
