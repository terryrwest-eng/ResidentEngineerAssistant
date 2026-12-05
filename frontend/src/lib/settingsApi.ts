/**
 * Daily Reporter V3 — Settings API client
 *
 * All settings calls go to /api/settings/*.
 * The Gemini API key is write-only from the frontend — status only is returned.
 */

import { BASE_URL, createAuthedClient } from '@/lib/authClient';

const api = createAuthedClient({
  baseURL: `${BASE_URL}/api/settings`,
  timeout: 15000,
});

// ── Types ──────────────────────────────────────────────────────────────────────

export interface MasterLists {
  manpower: string[];
  equipment: string[];
}

export interface UserTemplate {
  id: string;
  name: string;
  body: string;
}

export interface CustomResourceCodes {
  labor: string[];
  equipment: string[];
}

/** House style: write `right`, never `wrong`. */
export interface PreferredTerm {
  wrong: string;
  right: string;
}

/** A word that must not appear, and the reason shown when it does. */
export interface BannedTerm {
  term: string;
  why: string;
}

/**
 * The words this project uses. Injected into every prompt that writes or checks
 * report prose, so the AI stops flagging real trade names as misspellings and
 * stops rewording terms the owner expects verbatim.
 */
export interface Vocabulary {
  protected_terms: string[];
  known_acronyms: string[];
  preferred_terms: PreferredTerm[];
  banned_terms: BannedTerm[];
}

export interface AppSettings {
  default_project: string;
  default_resident_engineer: string;
  projects: string[];
  default_start_time: string;
  default_stop_time: string;
  companies: string[];
  /** Report header defaults — seeded onto every new report by Quick Create */
  default_project_number: string;
  default_project_location: string;
  default_inspector_name: string;
  default_company: string;
  /** Used for weather lookup when GPS is unavailable, and by the Backfill wizard. */
  default_zip_code: string;
  master_lists: MasterLists;
  custom_resource_codes: CustomResourceCodes;
  vocabulary: Vocabulary;
  user_templates: UserTemplate[];
  /** Backfill's own copies of the header defaults — see SettingsPage. */
  project_number: string;
  project_location: string;
  word_filename_prefix: string;
  /** Workspace / Project Defaults Wizard fields */
  filename_format?: string;
  inspector_initials?: string;
  inspector_role?: string;
  prime_contractor?: string;
  include_pmweb_resources?: boolean;
  inspector_start_time?: string;
  inspector_stop_time?: string;
  contractor_start_time?: string;
  contractor_stop_time?: string;
  export_save_folder_label?: string;
  auto_deduct_lunch?: boolean;
  overtime_threshold_hours?: number;
  key_streets?: string[];
  report_profile?: string;
  use_carbon_for_deep_tasks?: boolean;
  updated_at?: string;
}

export interface GeminiKeyStatus {
  has_key: boolean;
  source: 'environment' | 'settings' | 'user' | 'none';
  masked_preview?: string;
  required?: boolean;
}

export interface PmwebCatalogResponse {
  companies: string[];
  labor_count: number;
  equipment_count: number;
  labor: string[];
  equipment: string[];
  default_key_streets: string[];
}

// ── API methods ────────────────────────────────────────────────────────────────

export const settingsApi = {
  /** Load all settings (API key is excluded) */
  get: async (): Promise<AppSettings> => {
    const res = await api.get('');
    return res.data as AppSettings;
  },

  /** Full settings update */
  update: async (payload: AppSettings): Promise<{ status: string; settings: AppSettings }> => {
    const res = await api.put('', payload);
    return res.data;
  },

  /** Update only master lists (manpower trades + equipment types) */
  updateMasterLists: async (lists: MasterLists): Promise<{ status: string; master_lists: MasterLists }> => {
    const res = await api.put('/master-lists', lists);
    return res.data;
  },

  /** Add a custom activity template */
  addTemplate: async (template: Omit<UserTemplate, 'id'> & { id?: string }): Promise<{ status: string; template: UserTemplate }> => {
    const res = await api.post('/templates', template);
    return res.data;
  },

  /** Delete a custom activity template by ID */
  deleteTemplate: async (templateId: string): Promise<{ status: string }> => {
    const res = await api.delete(`/templates/${templateId}`);
    return res.data;
  },

  /** Get built-in (non-editable) activity templates */
  getBuiltinTemplates: async (): Promise<{ templates: UserTemplate[] }> => {
    const res = await api.get('/templates/builtin');
    return res.data;
  },

  /** Save Gemini API key (write-only — key is never returned) */
  saveGeminiKey: async (apiKey: string): Promise<{ status: string; has_key: boolean; source?: string }> => {
    const res = await api.post('/gemini-key', { api_key: apiKey });
    return res.data;
  },

  /** Clear personal Gemini API key */
  clearGeminiKey: async (): Promise<GeminiKeyStatus & { status: string }> => {
    const res = await api.delete('/gemini-key');
    return res.data;
  },

  /** Live-verify a candidate Gemini API key (and optionally save encrypted if valid) */
  verifyGeminiKey: async (
    apiKey: string,
    saveIfValid: boolean = false,
  ): Promise<{ status: string; saved: boolean; masked_preview: string }> => {
    const res = await api.post('/gemini-key/verify', {
      api_key: apiKey,
      save_if_valid: saveIfValid,
    });
    return res.data;
  },

  /** Check if a Gemini API key is stored (does not return the key) */
  getKeyStatus: async (): Promise<GeminiKeyStatus> => {
    const res = await api.get('/gemini-key/status');
    return res.data as GeminiKeyStatus;
  },

  /** Load canonical PMWeb companies, labor codes, equipment codes, and streets */
  getPmwebCatalog: async (): Promise<PmwebCatalogResponse> => {
    const res = await api.get('/pmweb-catalog');
    return res.data as PmwebCatalogResponse;
  },

  /** Save resource alias mappings (merges into existing) */
  saveResourceAliases: async (
    aliases: { equipment?: Record<string, string>; manpower?: Record<string, string> }
  ): Promise<{ status: string; resource_aliases: { equipment: Record<string, string>; manpower: Record<string, string> } }> => {
    const res = await api.put('/resource-aliases', aliases);
    return res.data;
  },
};
