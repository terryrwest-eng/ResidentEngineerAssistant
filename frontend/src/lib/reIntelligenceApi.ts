/**
 * Daily Reporter V3 — Station Index & Resident Engineer Intelligence API Client
 *
 * Strictly typed interfaces and Axios calls for:
 *   - `/api/station-index/*` (Drawing & Landmark Station Index + Gemini 4 Carbon Plan PDF Upload)
 *   - `/api/re/*` (Continuity Carry-Over, Field Photo Analysis, Senior RE & DRB Audit,
 *     Drop-In Test/Ticket Merge, and Project Tracker Quantity Sync)
 *
 * Landmine #4: All FormData uploads pass `headers: { 'Content-Type': null as unknown as string }`
 * so Axios strips its `application/json` default and sets the multipart boundary cleanly.
 */

import { BASE_URL, createAuthedClient } from '@/lib/authClient';
import type { Activity, ManpowerRow, EquipmentRow, Report } from '@/types';

const stationClient = createAuthedClient({
  baseURL: `${BASE_URL}/api/station-index`,
  timeout: 300000, // 5 min for multi-sheet Plan PDF Carbon indexing
});

const reClient = createAuthedClient({
  baseURL: `${BASE_URL}/api/re`,
  timeout: 240000, // 4 min for multi-photo batch scans & PDF drops
});

// ── Station Index Types ───────────────────────────────────────────────────────

export type StationCategory =
  | 'park_tunnel'
  | 'street_segment'
  | 'intersection'
  | 'vault'
  | 'manway'
  | 'cp_station'
  | 'curb_ramp'
  | 'traffic_loops'
  | 'custom';

export interface StationEntry {
  id: string;
  name: string;
  category: StationCategory | string;
  sta_from: string;
  sta_to: string;
  brine_from: string;
  brine_to: string;
  street: string;
  cross_from: string;
  cross_to: string;
  sheets: string;
  aliases: string[];
  notes: string;
  builtin?: boolean;
}

export interface UploadedPlanRecord {
  filename: string;
  pages_scanned: string;
  entries_added: number;
  model_used: string;
  uploaded_at: string;
}

export interface StationIndexListResponse {
  entries: StationEntry[];
  total: number;
  all_total: number;
  custom_count: number;
  builtin_count: number;
  mcn_available_count: number;
  use_mcn_builtin: boolean;
  uploaded_plans: UploadedPlanRecord[];
}

export interface StationEntryInput {
  name: string;
  category: string;
  sta_from: string;
  sta_to: string;
  brine_from: string;
  brine_to: string;
  street: string;
  cross_from: string;
  cross_to: string;
  sheets: string;
  aliases: string[];
  notes: string;
}

export interface ResolvedStationMatch extends StationEntry {
  resolved_stations: string;
  narrative_phrase: string;
  pipe_label: string;
}

export interface CorridorCandidate {
  id: string;
  name: string;
  sta_from: string;
  sta_to: string;
  brine_from: string;
  brine_to: string;
  sheets: string;
}

export interface AmbiguousCorridor {
  street: string;
  segments_hint: string;
  candidates: CorridorCandidate[];
}

export interface StationResolveResponse {
  pipe_series: 'forcemain' | 'brine';
  matches: ResolvedStationMatch[];
  ambiguous_corridors: AmbiguousCorridor[];
}

export interface UploadPlansResponse {
  status: string;
  filename: string;
  pages_scanned: number;
  total_pdf_pages: number;
  entries_added: number;
  model_used: string;
  added: StationEntry[];
}

// ── RE Intelligence Types ─────────────────────────────────────────────────────

export interface ContinuityLocation {
  date: string;
  work_area: string;
  stations: string;
  companies: string[];
  crew_count: number;
  equipment_count: number;
}

export interface ContinuityOpenItem {
  date: string;
  location: string;
  stations: string;
  item: string;
}

export interface ContinuityFollowup {
  date: string;
  location: string;
  detail: string;
}

export interface CarryOverActivitySkeleton {
  work_area: string;
  stations: string;
  summary: string;
  manpower: ManpowerRow[];
  equipment: EquipmentRow[];
  extra_work_manpower: ManpowerRow[];
  extra_work_equipment: EquipmentRow[];
  consultant_manpower: ManpowerRow[];
}

export interface ContinuityResponse {
  has_prior: boolean;
  latest_date: string;
  recent_dates: string[];
  active_locations: ContinuityLocation[];
  open_field_items: ContinuityOpenItem[];
  pending_followups: ContinuityFollowup[];
  carry_over_activities: CarryOverActivitySkeleton[];
}

export interface PhotoObservation {
  filename: string;
  stamp_time: string;
  stamp_location: string;
  watermark_warning: boolean;
  work_observed: string;
  contractors_equipment: string;
  tickets_or_gauges: string;
  matched_stations: string;
  already_in_report: boolean;
}

export interface MissedWorkItem {
  location: string;
  stations: string;
  target_activity_id: string;
  photo_filenames: string[];
  suggested_bullet: string;
}

export interface TicketGaugeReading {
  filename: string;
  reading: string;
}

export interface AnalyzePhotosResponse {
  report_date: string;
  photos_scanned: number;
  model_used: string;
  photo_observations: PhotoObservation[];
  missed_work_items: MissedWorkItem[];
  ticket_and_gauge_readings: TicketGaugeReading[];
}

export interface AuditFinding {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: string;
  activity_id: string;
  suggested_stations?: string;
  title: string;
  detail: string;
}

export interface ClaimShieldAlert {
  activity_id: string;
  work_area: string;
  trigger_phrase: string;
  missing_drb_facts: string[];
  has_extra_work_rows_flagged: boolean;
  can_flag_rows: boolean;
}

export interface AuditReportResponse {
  passed: boolean;
  model_used: string;
  finding_count: number;
  findings: AuditFinding[];
  claim_shields: ClaimShieldAlert[];
}

export interface MergeDocumentResponse {
  doc_kind: string;
  document_summary: string;
  target_activity_id: string;
  proposed_work_area: string;
  proposed_stations: string;
  bullets: string;
  consultant_manpower: ManpowerRow[];
  manpower: ManpowerRow[];
  equipment: EquipmentRow[];
  filename: string;
  model_used: string;
}

export interface TrackerExcavationCandidate {
  date: string;
  location: string;
  station_from: string;
  station_to: string;
  length_lf: number;
  width_ft: number;
  depth_ft: number;
  soil_type: string;
  notes: string;
}

export interface TrackerPayItemCandidate {
  bid_item: string;
  description: string;
  unit: string;
  installed_today: number;
  notes: string;
}

export interface TrackerPunchCandidate {
  date_opened: string;
  location: string;
  description: string;
  assigned_to: string;
  priority: string;
  notes: string;
}

export interface TrackerRedlineCandidate {
  date: string;
  sheet_number: string;
  description: string;
  location: string;
  station: string;
  change_type: string;
  submitted_by: string;
  notes: string;
}

export interface ExtractTrackersResponse {
  already_synced: boolean;
  model_used?: string;
  excavation: TrackerExcavationCandidate[];
  pay_items: TrackerPayItemCandidate[];
  punch_list: TrackerPunchCandidate[];
  redlines: TrackerRedlineCandidate[];
}

export interface CommitTrackersPayload {
  report_id: string;
  report_date: string;
  excavation: TrackerExcavationCandidate[];
  pay_items: TrackerPayItemCandidate[];
  punch_list: TrackerPunchCandidate[];
  redlines: TrackerRedlineCandidate[];
}

export interface CommitTrackersResponse {
  status: string;
  added_counts: {
    excavation: number;
    pay_items: number;
    punch_list: number;
    redlines: number;
  };
}

// ── API Clients ───────────────────────────────────────────────────────────────

export const stationIndexApi = {
  list: async (q = '', category = ''): Promise<StationIndexListResponse> => {
    const res = await stationClient.get('', { params: { q, category } });
    return res.data as StationIndexListResponse;
  },

  updateSettings: async (useMcnBuiltin: boolean): Promise<StationIndexListResponse> => {
    const res = await stationClient.put('/settings', { use_mcn_builtin: useMcnBuiltin });
    return res.data as StationIndexListResponse;
  },

  createEntry: async (payload: StationEntryInput): Promise<{ status: string; entry: StationEntry }> => {
    const res = await stationClient.post('/entries', payload);
    return res.data as { status: string; entry: StationEntry };
  },

  updateEntry: async (id: string, payload: StationEntryInput): Promise<{ status: string; entry: StationEntry }> => {
    const res = await stationClient.put(`/entries/${encodeURIComponent(id)}`, payload);
    return res.data as { status: string; entry: StationEntry };
  },

  deleteEntry: async (id: string): Promise<{ status: string; id: string }> => {
    const res = await stationClient.delete(`/entries/${encodeURIComponent(id)}`);
    return res.data as { status: string; id: string };
  },

  resolve: async (text: string, pipeHint = ''): Promise<StationResolveResponse> => {
    const res = await stationClient.post('/resolve', { text, pipe_hint: pipeHint });
    return res.data as StationResolveResponse;
  },

  uploadPlans: async (file: File, pageFrom = 1, pageTo = 0): Promise<UploadPlansResponse> => {
    const form = new FormData();
    form.append('file', file);
    form.append('page_from', String(pageFrom));
    form.append('page_to', String(pageTo));
    const res = await stationClient.post('/upload-plans', form, {
      headers: { 'Content-Type': null as unknown as string },
    });
    return res.data as UploadPlansResponse;
  },
};

export const reIntelligenceApi = {
  getContinuity: async (reportDate: string, limitDays = 5): Promise<ContinuityResponse> => {
    const res = await reClient.get('/continuity', {
      params: { report_date: reportDate, limit_days: limitDays },
    });
    return res.data as ContinuityResponse;
  },

  analyzePhotos: async (reportDate: string, activities: Activity[]): Promise<AnalyzePhotosResponse> => {
    const res = await reClient.post(`/analyze-photos/${encodeURIComponent(reportDate)}`, {
      activities,
    });
    return res.data as AnalyzePhotosResponse;
  },

  auditReport: async (report: Report, runDeepAi = true): Promise<AuditReportResponse> => {
    const res = await reClient.post('/audit-report', {
      report,
      run_deep_ai: runDeepAi,
    });
    return res.data as AuditReportResponse;
  },

  mergeDocument: async (file: File, activities: Activity[]): Promise<MergeDocumentResponse> => {
    const form = new FormData();
    form.append('file', file);
    form.append('activities_json', JSON.stringify(activities));
    const res = await reClient.post('/merge-document', form, {
      headers: { 'Content-Type': null as unknown as string },
    });
    return res.data as MergeDocumentResponse;
  },

  extractTrackers: async (report: Report): Promise<ExtractTrackersResponse> => {
    const res = await reClient.post('/extract-trackers', { report });
    return res.data as ExtractTrackersResponse;
  },

  commitTrackers: async (payload: CommitTrackersPayload): Promise<CommitTrackersResponse> => {
    const res = await reClient.post('/commit-trackers', payload);
    return res.data as CommitTrackersResponse;
  },
};
