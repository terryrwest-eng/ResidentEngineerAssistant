/**
 * Daily Reporter V3 — Pre-Submit Senior RE & DRB Audit + Claim Shield (`REAuditPanel.tsx`)
 *
 * RE Upgrades #4 & #6:
 *   Runs deterministic MCN/City rule checks PLUS a Gemini 4 Carbon Senior RE & DRB
 *   review before submitting or exporting:
 *     - Missing Start/End times or 0-hour resource rows
 *     - Blank stations (with 1-click Apply Station when matched in Drawing Index)
 *     - Ambiguous multi-mile street corridors missing cross streets
 *     - Backfill / paving / concrete missing test or mix details
 *     - MCN Concrete Scope Split (AR Concrete = curb ramps & cross gutters; Brino Builders = flatwork/curb & gutter)
 *     - Claim Shield: flags the 4 DRB evidence facts when extra work / utility strike / standby appears,
 *       with 1-click "Flag Rows as Extra Work"
 *
 * Explicit Close button only — never dismisses on outside click.
 */

import { useState, useEffect } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  X,
  RefreshCw,
} from 'lucide-react';
import {
  reIntelligenceApi,
  type AuditReportResponse,
  type AuditFinding,
  type ClaimShieldAlert,
} from '@/lib/reIntelligenceApi';
import { useReportStore } from '@/stores/reportStore';
import { authErrorMessage } from '@/lib/authClient';

interface REAuditPanelProps {
  onClose: () => void;
}

const SEVERITY_STYLE: Record<string, { border: string; bg: string; label: string }> = {
  high: {
    border: 'var(--color-danger)',
    bg: 'var(--color-danger-light)',
    label: 'HIGH',
  },
  medium: {
    border: 'var(--color-warning)',
    bg: 'var(--color-warning-light)',
    label: 'MEDIUM',
  },
  low: {
    border: 'var(--color-border-hover)',
    bg: 'var(--color-bg)',
    label: 'LOW',
  },
};

export function REAuditPanel({ onClose }: REAuditPanelProps) {
  const { report, updateActivity } = useReportStore();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [audit, setAudit] = useState<AuditReportResponse | null>(null);
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());

  async function runAudit(useDeepAi = true) {
    if (!report) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await reIntelligenceApi.auditReport(report, useDeepAi);
      setAudit(res);
      console.debug('[REAuditPanel] Audit complete:', res.finding_count, 'findings via', res.model_used);
    } catch (err) {
      console.error('[REAuditPanel] Audit failed:', err);
      setErrorMsg(authErrorMessage(err, 'Could not complete report audit.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void runAudit(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleApplyStation(finding: AuditFinding) {
    if (!finding.activity_id || !finding.suggested_stations) return;
    updateActivity(finding.activity_id, { stations: finding.suggested_stations });
    setAppliedIds((prev) => new Set(prev).add(finding.id));
  }

  function handleFlagExtraWorkRows(cs: ClaimShieldAlert) {
    if (!report) return;
    const act = (report.activities || []).find((a) => a.id === cs.activity_id);
    if (!act) return;
    updateActivity(act.id, {
      manpower: (act.manpower || []).map((r) => ({ ...r, is_extra_work: true })),
      equipment: (act.equipment || []).map((r) => ({ ...r, is_extra_work: true })),
    });
    setAppliedIds((prev) => new Set(prev).add(`ew-${cs.activity_id}`));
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
          maxWidth: '760px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldAlert size={18} style={{ color: 'var(--color-accent)' }} />
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>
                Pre-Submit Senior RE & DRB Completeness Check
              </h3>
              {audit && (
                <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--color-text-tertiary)' }}>
                  Engine: {audit.model_used}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void runAudit(true)}
              disabled={loading}
            >
              <RefreshCw size={13} className={loading ? 'spin' : ''} /> Re-Check
            </button>
            <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="card-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {loading && (
            <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
              <Loader2 size={24} className="spin" style={{ margin: '0 auto 10px', color: 'var(--color-accent)' }} />
              <div style={{ fontWeight: 600 }}>Running Senior RE & Dispute Review Board Check...</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--color-text-tertiary)', marginTop: '4px' }}>
                Checking shift hours, drawing station spreads, test coverage, MCN contractor rules, and DRB claim exposure.
              </div>
            </div>
          )}

          {errorMsg && (
            <div style={{ padding: '12px', background: 'var(--color-danger-light)', border: '1px solid var(--color-danger-border)', borderRadius: 'var(--radius-sm)', color: 'var(--color-danger)', fontSize: '0.84rem' }}>
              {errorMsg}
            </div>
          )}

          {!loading && audit && audit.passed && (
            <div
              style={{
                padding: '20px',
                background: 'var(--color-success-light)',
                border: '1px solid var(--color-success)',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <ShieldCheck size={28} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
              <div>
                <div style={{ fontWeight: 700, color: 'var(--color-success)', fontSize: '0.95rem' }}>
                  Clean Pass — Ready to Submit & Sync to PMWeb
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                  All activities carry valid shift hours, station references, clean Resident Engineer voice, and zero unresolved DRB claim gaps.
                </div>
              </div>
            </div>
          )}

          {/* Claim Shield Section (RE Upgrade #6) */}
          {!loading && audit && audit.claim_shields.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-danger)' }}>
                DRB Claim Shield — Extra Work, Utility Strike, or Standby Detected ({audit.claim_shields.length})
              </div>
              {audit.claim_shields.map((cs) => {
                const ewDone = cs.has_extra_work_rows_flagged || appliedIds.has(`ew-${cs.activity_id}`);
                return (
                  <div
                    key={cs.activity_id}
                    style={{
                      padding: '12px 14px',
                      borderLeft: '4px solid var(--color-danger)',
                      background: 'var(--color-bg)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        {cs.work_area} — Trigger: "{cs.trigger_phrase}"
                      </div>
                      {cs.can_flag_rows && !ewDone && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleFlagExtraWorkRows(cs)}
                        >
                          Flag Activity Rows as Extra Work
                        </button>
                      )}
                      {ewDone && (
                        <span className="badge badge-submitted" style={{ fontSize: '0.7rem' }}>
                          Extra Work Flagged
                        </span>
                      )}
                    </div>

                    {cs.missing_drb_facts.length === 0 ? (
                      <div style={{ fontSize: '0.8rem', color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <CheckCircle2 size={14} /> All 4 Dispute Review Board facts are documented in this activity.
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                        <div style={{ fontWeight: 600, marginBottom: '4px' }}>
                          Add these objective facts now while today's shift is fresh:
                        </div>
                        <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          {cs.missing_drb_facts.map((fact, idx) => (
                            <li key={idx}>{fact}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Findings List */}
          {!loading && audit && audit.findings.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--color-text-tertiary)' }}>
                Audit Findings ({audit.findings.length})
              </div>
              {audit.findings.map((f) => {
                const st = SEVERITY_STYLE[f.severity] || SEVERITY_STYLE.medium;
                const applied = appliedIds.has(f.id);
                return (
                  <div
                    key={f.id}
                    style={{
                      padding: '10px 12px',
                      borderLeft: `4px solid ${st.border}`,
                      background: st.bg,
                      borderRadius: 'var(--radius-sm)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: '220px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.84rem' }}>
                        <AlertTriangle size={14} style={{ color: st.border, flexShrink: 0 }} />
                        <span className="mono" style={{ fontSize: '0.68rem', color: st.border }}>
                          [{st.label}]
                        </span>
                        <span>{f.title}</span>
                      </div>
                      <div style={{ fontSize: '0.79rem', color: 'var(--color-text-secondary)', marginTop: '3px' }}>
                        {f.detail}
                      </div>
                    </div>

                    {f.suggested_stations && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={applied}
                        onClick={() => handleApplyStation(f)}
                      >
                        <MapPin size={13} />
                        {applied ? 'Station Applied' : `Apply ${f.suggested_stations}`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div
          style={{
            padding: '12px 16px',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
