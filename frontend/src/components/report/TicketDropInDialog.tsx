/**
 * Daily Reporter V3 — Drop-In Test Reports & Material Tickets (`TicketDropInDialog.tsx`)
 *
 * RE Upgrade #5:
 *   Reads Kleinfelder compaction PDFs, CWI weld reports, Cal Portland ready-mix
 *   batch tickets, RJ Noble asphalt plant tickets, or subcontractor daily emails
 *   in two passes and merges clean Resident Engineer bullets + consultant manpower
 *   into either a matched existing activity or a new activity.
 *
 * Explicit Close button only — never dismisses on outside click.
 */

import { useState, useRef } from 'react';
import {
  FileCheck2,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  Plus,
} from 'lucide-react';
import { reIntelligenceApi, type MergeDocumentResponse } from '@/lib/reIntelligenceApi';
import { useReportStore } from '@/stores/reportStore';
import { getResourceMatcher } from '@/lib/resourceMatcher';
import { authErrorMessage } from '@/lib/authClient';
import type { Activity, ManpowerRow, EquipmentRow } from '@/types';

interface TicketDropInDialogProps {
  onClose: () => void;
}

const DOC_KIND_LABELS: Record<string, string> = {
  kleinfelder_compaction: 'Compaction / Nuclear Density Report',
  concrete_ticket_or_test: 'Concrete Batch Ticket / Field Test',
  weld_inspection: 'Pipe Weld / CWI Inspection Report',
  asphalt_ticket: 'Asphalt / HMA Plant Ticket',
  sub_report_or_email: 'Subcontractor Field Report / Email',
};

function makeId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function TicketDropInDialog({ onClose }: TicketDropInDialogProps) {
  const { report, updateActivity, addActivity } = useReportStore();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<MergeDocumentResponse | null>(null);
  const [targetId, setTargetId] = useState<string>('');
  const [editedBullets, setEditedBullets] = useState('');
  const [editedWorkArea, setEditedWorkArea] = useState('');
  const [editedStations, setEditedStations] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const activities = report?.activities || [];

  async function handleReadDocument() {
    if (!selectedFile) return;
    setReading(true);
    setErrorMsg('');
    try {
      const res = await reIntelligenceApi.mergeDocument(selectedFile, activities);
      setResult(res);
      setTargetId(res.target_activity_id || '');
      setEditedBullets(res.bullets || '');
      setEditedWorkArea(res.proposed_work_area || '');
      setEditedStations(res.proposed_stations || '');
      console.debug('[TicketDropIn] Extracted:', res.doc_kind, 'target=', res.target_activity_id);
    } catch (err) {
      console.error('[TicketDropIn] Document parse error:', err);
      setErrorMsg(authErrorMessage(err, 'Could not read this document. Try a clearer scan or PDF.'));
    } finally {
      setReading(false);
    }
  }

  function handleApplyToReport() {
    if (!result) return;
    const matcher = getResourceMatcher();

    const consultantRows: ManpowerRow[] = (result.consultant_manpower || []).map((c) => ({
      ...c,
      id: makeId(),
      is_consultant: true,
    }));
    const mpRows: ManpowerRow[] = result.manpower?.length
      ? (matcher.processManpower(result.manpower as unknown as Record<string, unknown>[]).rows as unknown as ManpowerRow[]).map((r) => ({
          ...r,
          id: makeId(),
        }))
      : [];
    const eqRows: EquipmentRow[] = result.equipment?.length
      ? (matcher.processEquipment(result.equipment as unknown as Record<string, unknown>[]).rows as unknown as EquipmentRow[]).map((r) => ({
          ...r,
          id: makeId(),
        }))
      : [];

    const existing = activities.find((a) => a.id === targetId);
    if (existing) {
      const curSummary = (existing.summary || '').trim();
      const nextSummary = curSummary
        ? `${curSummary}\n${editedBullets.trim()}`
        : editedBullets.trim();
      updateActivity(existing.id, {
        summary: nextSummary,
        stations: existing.stations || editedStations.trim(),
        consultant_manpower: [...(existing.consultant_manpower || []), ...consultantRows],
        manpower: [...(existing.manpower || []), ...mpRows],
        equipment: [...(existing.equipment || []), ...eqRows],
      });
    } else {
      const created: Activity = {
        id: makeId(),
        work_area: editedWorkArea.trim() || 'Field Testing & Inspection',
        stations: editedStations.trim(),
        summary: editedBullets.trim(),
        manpower: mpRows,
        equipment: eqRows,
        extra_work_manpower: [],
        extra_work_equipment: [],
        consultant_manpower: consultantRows,
      };
      addActivity(created);
    }
    onClose();
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '680px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileCheck2 size={18} style={{ color: 'var(--color-accent)' }} />
            <h3 style={{ margin: 0, fontSize: '1rem' }}>
              Drop In Test Report, Batch Ticket, or Sub Email
            </h3>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="card-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-text-secondary)' }}>
            Upload a Kleinfelder compaction report, CWI weld report, Cal Portland ready-mix ticket, RJ Noble asphalt ticket, or subcontractor summary PDF/photo. The AI reads every test density, mix ID, load/tonnage figure, and arrival time in two passes and writes Resident Engineer bullets ready to merge.
          </p>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,image/*,.heic,.heif"
              className="input"
              style={{ flex: 1, minWidth: '220px' }}
              onChange={(e) => {
                setSelectedFile(e.target.files?.[0] || null);
                setResult(null);
                setErrorMsg('');
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={!selectedFile || reading}
              onClick={() => void handleReadDocument()}
            >
              {reading ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
              {reading ? 'Reading Document...' : 'Read Ticket / Report'}
            </button>
          </div>

          {errorMsg && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', background: 'var(--color-danger-light)', border: '1px solid var(--color-danger-border)', borderRadius: 'var(--radius-sm)', color: 'var(--color-danger)', fontSize: '0.82rem' }}>
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {result && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <span className="badge badge-submitted" style={{ fontSize: '0.74rem' }}>
                  <CheckCircle2 size={12} style={{ marginRight: '4px' }} />
                  {DOC_KIND_LABELS[result.doc_kind] || result.doc_kind}
                </span>
                <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--color-text-tertiary)' }}>
                  {result.filename}
                </span>
              </div>

              {result.document_summary && (
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  {result.document_summary}
                </div>
              )}

              <div>
                <label className="label">Merge Target</label>
                <select
                  className="input"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                >
                  <option value="">+ Create New Activity</option>
                  {activities.map((act, idx) => (
                    <option key={act.id} value={act.id}>
                      Append to Activity {idx + 1}: {act.work_area || 'Untitled'} {act.stations ? `(${act.stations})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {!targetId && (
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px' }}>
                  <div>
                    <label className="label">New Activity Work Area</label>
                    <input
                      className="input"
                      value={editedWorkArea}
                      onChange={(e) => setEditedWorkArea(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label">Stations</label>
                    <input
                      className="input mono"
                      value={editedStations}
                      onChange={(e) => setEditedStations(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="label">Extracted Resident Engineer Bullets (Editable before merging)</label>
                <textarea
                  className="input"
                  rows={5}
                  value={editedBullets}
                  onChange={(e) => setEditedBullets(e.target.value)}
                />
              </div>

              {result.consultant_manpower?.length > 0 && (
                <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                  <strong>Outside Inspector / Consultant Rows Ready ({result.consultant_manpower.length}):</strong>{' '}
                  {result.consultant_manpower
                    .map((c) => `${c.company || 'Consultant'} — ${c.trade || 'Inspector'} (${c.hours || 0} hrs)`)
                    .join('; ')}
                </div>
              )}
            </div>
          )}
        </div>

        <div
          style={{
            padding: '12px 16px',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '8px',
          }}
        >
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          {result && (
            <button type="button" className="btn btn-primary" onClick={handleApplyToReport}>
              <Plus size={15} /> {targetId ? 'Merge Into Selected Activity' : 'Add as New Activity'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
