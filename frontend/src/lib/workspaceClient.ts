/**
 * Daily Reporter V3 — Workspaces, Cloud Report Photos & Chrome Extension Client
 *
 * Typed API client for:
 *   - /api/workspaces (multi-project switcher + shared team workspaces)
 *   - /api/photos     (per-workspace daily report photos synced to PMWeb)
 *   - /api/extension  (origin-stamped Chrome extension ZIP + pairing check)
 */

import {
  authApi,
  BASE_URL,
  createAuthedClient,
  setActiveWorkspaceId,
  type WorkspaceSummary,
} from '@/lib/authClient';

const api = createAuthedClient({
  baseURL: `${BASE_URL}/api`,
  timeout: 60000,
});

export interface WorkspaceMember {
  user_id: string;
  name: string;
  initials: string;
  email: string;
  role: 'owner' | 'admin' | 'inspector' | 'viewer';
  joined_at: string;
}

export interface CreateWorkspacePayload {
  name: string;
  project_number?: string;
  prime_contractor?: string;
  report_profile?: string;
  is_shared?: boolean;
  initial_settings?: Record<string, unknown>;
}

export interface UpdateWorkspacePayload {
  name?: string;
  project_number?: string;
  prime_contractor?: string;
  report_profile?: string;
  is_shared?: boolean;
}

export interface CloudReportPhoto {
  name: string;
  size: number;
  content_type: string;
  uploaded_by: string;
  created_at: string;
}

export interface ExtensionStatusResponse {
  connected: boolean;
  user: {
    id: string;
    name: string;
    initials: string;
    email: string;
    role: string;
  };
  active_workspace_id: string;
  active_workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  key_streets: string[];
}

export const workspaceApi = {
  list: async (): Promise<{ workspaces: WorkspaceSummary[]; active_workspace_id: string }> => {
    const res = await api.get('/workspaces');
    return res.data as { workspaces: WorkspaceSummary[]; active_workspace_id: string };
  },

  create: async (payload: CreateWorkspacePayload): Promise<{ workspace: WorkspaceSummary }> => {
    console.debug('[workspaceApi] Creating workspace:', payload.name);
    const res = await api.post('/workspaces', payload);
    const created = res.data as { workspace: WorkspaceSummary };
    if (created.workspace?.id) {
      setActiveWorkspaceId(created.workspace.id);
    }
    return created;
  },

  update: async (
    workspaceId: string,
    payload: UpdateWorkspacePayload,
  ): Promise<{ workspace: WorkspaceSummary }> => {
    const res = await api.put(`/workspaces/${workspaceId}`, payload);
    return res.data as { workspace: WorkspaceSummary };
  },

  switchWorkspace: async (workspaceId: string): Promise<{ workspace: WorkspaceSummary }> => {
    console.debug('[workspaceApi] Switching active workspace to:', workspaceId);
    const res = await api.post(`/workspaces/${workspaceId}/switch`, {});
    const data = res.data as { workspace: WorkspaceSummary };
    if (data.workspace?.id) {
      setActiveWorkspaceId(data.workspace.id);
    }
    return data;
  },

  joinByCode: async (joinCode: string): Promise<{ workspace: WorkspaceSummary }> => {
    console.debug('[workspaceApi] Joining workspace via join code');
    const res = await api.post('/workspaces/join', { join_code: joinCode.trim() });
    const data = res.data as { workspace: WorkspaceSummary };
    if (data.workspace?.id) {
      setActiveWorkspaceId(data.workspace.id);
    }
    return data;
  },

  listMembers: async (
    workspaceId: string,
  ): Promise<{ members: WorkspaceMember[]; join_code: string; is_shared: boolean }> => {
    const res = await api.get(`/workspaces/${workspaceId}/members`);
    return res.data as { members: WorkspaceMember[]; join_code: string; is_shared: boolean };
  },

  inviteMember: async (
    workspaceId: string,
    email: string,
    role: 'admin' | 'inspector' | 'viewer' = 'inspector',
  ): Promise<{ member: WorkspaceMember }> => {
    const res = await api.post(`/workspaces/${workspaceId}/members`, { email, role });
    return res.data as { member: WorkspaceMember };
  },

  removeMember: async (workspaceId: string, targetUserId: string): Promise<{ status: string }> => {
    const res = await api.delete(`/workspaces/${workspaceId}/members/${targetUserId}`);
    return res.data as { status: string };
  },

  rotateCode: async (workspaceId: string): Promise<{ join_code: string }> => {
    const res = await api.post(`/workspaces/${workspaceId}/rotate-code`, {});
    return res.data as { join_code: string };
  },
};

export const photosApi = {
  list: async (
    reportDate: string,
  ): Promise<{ report_date: string; items: CloudReportPhoto[]; count: number }> => {
    const res = await api.get(`/photos/${encodeURIComponent(reportDate)}`);
    return res.data as { report_date: string; items: CloudReportPhoto[]; count: number };
  },

  upload: async (
    reportDate: string,
    files: File[],
  ): Promise<{ report_date: string; items: CloudReportPhoto[]; count: number }> => {
    console.debug('[photosApi] Uploading', files.length, 'photos for date', reportDate);
    const formData = new FormData();
    files.forEach((f) => formData.append('files', f));
    const res = await api.post(`/photos/${encodeURIComponent(reportDate)}`, formData, {
      headers: { 'Content-Type': null as unknown as string },
      timeout: 300000,
    });
    return res.data as { report_date: string; items: CloudReportPhoto[]; count: number };
  },

  delete: async (
    reportDate: string,
    filename: string,
  ): Promise<{ status: string; name: string }> => {
    const res = await api.delete(
      `/photos/${encodeURIComponent(reportDate)}/${encodeURIComponent(filename)}`,
    );
    return res.data as { status: string; name: string };
  },

  fetchPhotoObjectUrl: async (reportDate: string, filename: string): Promise<string> => {
    const res = await api.get(
      `/photos/${encodeURIComponent(reportDate)}/${encodeURIComponent(filename)}`,
      { responseType: 'blob' },
    );
    const blob =
      res.data instanceof Blob
        ? res.data
        : new Blob([res.data], { type: 'image/jpeg' });
    return URL.createObjectURL(blob);
  },
};

export const extensionApi = {
  status: async (): Promise<ExtensionStatusResponse> => {
    const res = await api.get('/extension/status');
    return res.data as ExtensionStatusResponse;
  },

  downloadZip: async (): Promise<void> => {
    const token = await authApi.downloadToken();
    const url = `${BASE_URL}/api/extension/download?t=${encodeURIComponent(token)}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = 'PMWeb-AutoFill-Extension.zip';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
    }, 5000);
  },
};
