/**
 * Daily Reporter — the signed-in HTTP client, and where the session lives.
 *
 * WHY EVERY CALLER SHARES THIS
 *
 * There were four separate axios instances (api, settingsApi, trackerApi and
 * the AI client) and only one of them attached the auth token. That was
 * harmless while nothing checked, but now that every data route requires a
 * signed-in user, three of the four would have failed with 401 — settings and
 * trackers among them.
 *
 * createAuthedClient is the single place a request learns who is making it, so
 * a new API module cannot forget.
 */

import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios';

const TOKEN_KEY = 'auth_token';
const USER_KEY = 'auth_user';
const WORKSPACE_KEY = 'active_workspace_id';

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug?: string;
  owner_user_id: string;
  project_number: string;
  prime_contractor: string;
  report_profile: string;
  is_shared: boolean;
  join_code?: string;
  role: 'owner' | 'admin' | 'inspector' | 'viewer';
  created_at?: string;
  updated_at?: string;
}

export interface AuthUser {
  id: string;
  name: string;
  initials?: string;
  email: string;
  role: 'user' | 'admin';
  is_approved: boolean;
  has_gemini_key?: boolean;
  active_workspace_id?: string;
  active_workspace?: WorkspaceSummary;
  onboarding_completed?: boolean;
  created_at?: string;
}

export interface SetupStateResponse {
  needs_first_user: boolean;
  signup_mode?: 'approval' | 'invite' | 'open';
  requires_invite_code?: boolean;
  requires_user_gemini_key?: boolean;
}

function notifyExtensionSync(): void {
  try {
    if (typeof window !== 'undefined') {
      window.postMessage({ type: 'PMWEB_EXT_FORCE_SYNC' }, window.location.origin);
    }
  } catch (e) {
    console.debug('[auth] Extension sync postMessage skipped:', e);
  }
}

// ── Session storage ──────────────────────────────────────────────────────────

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getActiveWorkspaceId(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_KEY);
  } catch {
    return null;
  }
}

export function setActiveWorkspaceId(workspaceId: string | null): void {
  try {
    if (workspaceId) {
      localStorage.setItem(WORKSPACE_KEY, workspaceId);
    } else {
      localStorage.removeItem(WORKSPACE_KEY);
    }
  } catch (e) {
    console.warn('[auth] Could not persist active_workspace_id', e);
  }
  notifyExtensionSync();
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function storeSession(token: string, user: AuthUser): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    if (user.active_workspace_id) {
      localStorage.setItem(WORKSPACE_KEY, user.active_workspace_id);
    }
  } catch (e) {
    console.warn('[auth] Could not persist the session', e);
  }
  notifyExtensionSync();
}

export function updateStoredUser(user: AuthUser): void {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    if (user.active_workspace_id) {
      localStorage.setItem(WORKSPACE_KEY, user.active_workspace_id);
    }
  } catch (e) {
    console.warn('[auth] Could not update stored user', e);
  }
  notifyExtensionSync();
}

export function clearSession(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(WORKSPACE_KEY);
  } catch (e) {
    console.warn('[auth] Could not clear session keys', e);
  }
  // Chat history is the one other thing keyed to a person rather than a report.
  // Leaving it behind would show the next person to sign in on this device the
  // previous one's conversation.
  try {
    localStorage.removeItem('reportAssistantChatHistory');
  } catch (e) {
    console.warn('[auth] Could not clear chat history', e);
  }
  notifyExtensionSync();
}

// ── Reacting to the session ending ───────────────────────────────────────────

type SessionEndedHandler = () => void;
const sessionEndedHandlers = new Set<SessionEndedHandler>();

/**
 * Register a callback for "the server says this session is over".
 *
 * The app uses this to drop back to the sign-in screen. It is a subscription
 * rather than a hard-coded redirect because the HTTP layer should not know
 * about routing.
 */
export function onSessionEnded(handler: SessionEndedHandler): () => void {
  sessionEndedHandlers.add(handler);
  return () => sessionEndedHandlers.delete(handler);
}

function sessionEnded(): void {
  clearSession();
  sessionEndedHandlers.forEach(h => {
    try {
      h();
    } catch (e) {
      console.warn('[auth] A session-ended handler threw', e);
    }
  });
}

export const BASE_URL = import.meta.env.VITE_API_URL || '';

/**
 * An axios instance that signs its requests and reacts to being signed out.
 *
 * A 401 means the token is gone or expired — the session is over, so it is
 * cleared and the app returns to sign-in. A 403 is deliberately NOT treated
 * that way: it means "you are signed in but not allowed", which covers an
 * account awaiting approval and a non-admin opening an admin screen. Signing
 * those users out would be wrong and, for the pending-approval case, would make
 * the app impossible to sit and wait in.
 */
export function createAuthedClient(config: AxiosRequestConfig): AxiosInstance {
  const instance = axios.create({
    headers: { 'Content-Type': 'application/json' },
    ...config,
  });

  instance.interceptors.request.use(cfg => {
    const token = getToken();
    if (token) {
      cfg.headers.Authorization = `Bearer ${token}`;
    }
    const workspaceId = getActiveWorkspaceId();
    if (workspaceId) {
      cfg.headers['X-Workspace-Id'] = workspaceId;
    }
    return cfg;
  });

  instance.interceptors.response.use(
    response => response,
    error => {
      if (error.response?.status === 401) {
        console.warn('[auth] Session rejected by the server:', error.config?.url);
        sessionEnded();
      }
      return Promise.reject(error);
    },
  );

  return instance;
}

// ── The auth endpoints themselves ────────────────────────────────────────────

// Its own client: these calls are what establish a session, so a 401 from
// /auth/login is "wrong password", not "your session ended". Routing it through
// the shared client would fire the signed-out handler on every failed attempt.
const authHttp = axios.create({
  baseURL: `${BASE_URL}/api/auth`,
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
});

export interface AuthResult {
  user: AuthUser;
  token: string | null;
  message?: string;
  migrated?: string[];
  migration_skipped?: string[];
}

export const authApi = {
  /** Whether anybody has registered yet — decides which screen to show. */
  setupState: async (): Promise<SetupStateResponse> =>
    (await authHttp.get('/setup-state')).data,

  login: async (email: string, password: string): Promise<AuthResult> =>
    (await authHttp.post('/login', { email, password })).data,

  register: async (
    name: string,
    email: string,
    password: string,
    options?: { initials?: string; inviteCode?: string },
  ): Promise<AuthResult> =>
    (
      await authHttp.post('/register', {
        name,
        email,
        password,
        initials: options?.initials || '',
        invite_code: options?.inviteCode || '',
      })
    ).data,

  /**
   * A short-lived token for a download that cannot send headers.
   *
   * Android hands the export URL to the system browser — a separate app with
   * no access to this session — so the credential has to ride in the URL.
   */
  downloadToken: async (): Promise<string> => {
    const token = getToken();
    const res = await authHttp.get('/download-token', {
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.data.token as string;
  },

  me: async (): Promise<AuthUser> => {
    const token = getToken();
    const workspaceId = getActiveWorkspaceId();
    return (
      await authHttp.get('/me', {
        headers: {
          Authorization: `Bearer ${token}`,
          ...(workspaceId ? { 'X-Workspace-Id': workspaceId } : {}),
        },
      })
    ).data;
  },

  updateProfile: async (payload: {
    name?: string;
    initials?: string;
    onboarding_completed?: boolean;
  }): Promise<{ user: AuthUser }> => {
    const token = getToken();
    return (
      await authHttp.put('/profile', payload, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).data;
  },

  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    const token = getToken();
    await authHttp.post(
      '/change-password',
      { current_password: currentPassword, new_password: newPassword },
      { headers: { Authorization: `Bearer ${token}` } },
    );
  },

  // ── Admin ──
  listUsers: async (): Promise<AuthUser[]> => {
    const token = getToken();
    return (await authHttp.get('/users', { headers: { Authorization: `Bearer ${token}` } })).data;
  },

  approve: async (userId: string): Promise<AuthUser> => {
    const token = getToken();
    return (
      await authHttp.post(`/users/${userId}/approve`, {}, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).data;
  },

  revoke: async (userId: string): Promise<AuthUser> => {
    const token = getToken();
    return (
      await authHttp.post(`/users/${userId}/revoke`, {}, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).data;
  },

  setRole: async (userId: string, role: 'user' | 'admin'): Promise<AuthUser> => {
    const token = getToken();
    return (
      await authHttp.post(`/users/${userId}/role`, { role }, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).data;
  },

  remove: async (userId: string): Promise<void> => {
    const token = getToken();
    await authHttp.delete(`/users/${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  getSignupConfig: async (): Promise<{ mode: 'approval' | 'invite' | 'open'; invite_code: string }> => {
    const token = getToken();
    return (
      await authHttp.get('/signup-config', {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).data;
  },

  updateSignupConfig: async (
    mode: 'approval' | 'invite' | 'open',
    inviteCode: string,
  ): Promise<{ mode: 'approval' | 'invite' | 'open'; invite_code: string }> => {
    const token = getToken();
    return (
      await authHttp.put(
        '/signup-config',
        { mode, invite_code: inviteCode },
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).data;
  },
};

/** Pull a readable message out of an axios error. */
export function authErrorMessage(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { msg?: string };
    if (first?.msg) return first.msg;
  }
  return fallback;
}
