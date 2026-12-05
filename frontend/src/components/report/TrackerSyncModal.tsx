/**
 * Daily Reporter V3 — Auto-Sync Report Quantities Into Project Trackers (`TrackerSyncModal.tsx`)
 *
 * RE Upgrade #7:
 *   Extracts measurable trench/excavation runs, installed pay-item quantities
 *   (pipe LF, asphalt tons, concrete CY/SF, curb ramps, traffic loops), punch list
 *   deficiencies, and field redlines from the current daily report, lets the RE
 *   review/check each row, and commits them to Project Trackers with `source_report_id`
 *   deduplication so the same report is never double-counted.
 *
 * Explicit Close button only — never dismisses on outside click.
 */

import { useState, useEffect } from 'react';
import {
  TrendingUp,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  Check,
} from 'lucide-react';
import {
  reIntelligenceApi,
  type ExtractTrackersResponse,
} from '@/lib/reIntelligenceApi';
import { useReportStore } from '@/stores/reportStore';
import { authErrorMessage } from '@/lib/authClient';

interface TrackerSyncModalProps {
  onClose: () => void;
}

export function TrackerSyncModal({ onClose }: TrackerSyncModalProps) {
  const { report, isSaved, saveReport } = useReportStore();
  const [loading, setLoading] = useState(true);
  const [committing, setCommitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [extracted, setExtracted] = useState<ExtractTrackersResponse | null>(null);
  const [committedSummary, setCommittedSummary] = useState<string>('');

  const [selExc, setSelExc] = useState<Set<number>>(new Set());
  const [selPay, setSelPay] = useState<Set<number>>(new Set());
  const [selPunch, setSelPunch] = useState<Set<number>>(new Set());
  const [selRed, setSelRed] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!report) return;
    let active = true;
    setLoading(true);
    reIntelligenceApi
      .extractTrackers(report)
      .then((res) => {
        if (!active) return;
        setExtracted(res);
        setSelExc(new Set((res.excavation || []).map((_, i) => i)));
        setSelPay(new Set((res.pay_items || []).map((_, i) => i)));
        setSelPunch(new Set((res.punch_list || []).map((_, i) => i)));
        setSelRed(new Set((res.redlines || []).map((_, i) => i)));
      })
      .catch((err) => {
        if (!active) return;
        console.error('[TrackerSyncModal] Extract error:', err);
        setErrorMsg(authErrorMessage(err, 'Failed to extract quantities from this report.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [report]);

  function toggleSet(setter: React.Dispatch<React.SetStateAction<Set<number>>>, idx: number) {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  async function handleCommit() {
    if (!report || !extracted) return;
    setCommitting(true);
    setErrorMsg('');
    try {
      let reportId = report.id || '';
      if (!reportId || !isSaved) {
        reportId = (await saveReport()) || '';
      }
      const res = await reIntelligenceApi.commitTrackers({
        report_id: reportId,
        report_date: report.general?.report_date || '',
        excavation: extracted.excavation.filter((_, i) => selExc.has(i)),
        pay_items: extracted.pay_items.filter((_, i) => selPay.has(i)),
        punch_list: extracted.punch_list.filter((_, i) => selPunch.has(i)),
        redlines: extracted.redlines.filter((_, i) => selRed.has(i)),
      });
      const c = res.added_counts;
      setCommittedSummary(
        `Logged ${c.pay_items} pay item update(s), ${c.excavation} excavation run(s), ${c.punch_list} punch item(s), and ${c.redlines} redline(s) into Project Trackers.`,
      );
    } catch (err) {
      console.error('[TrackerSyncModal] Commit failed:', err);
      setErrorMsg(authErrorMessage(err, 'Failed to save items into Project Trackers.'));
    } finally {
      setCommitting(false);
    }
  }

  const totalCandidates =
    (extracted?.excavation.length || 0) +
    (extracted?.pay_items.length || 0) +
    (extracted?.punch_list.length || 0) +
    (extracted?.redlines.length || 0);

  const totalSelected = selExc.size + selPay.size + selPunch.size + selRed.size;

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
          maxWidth: '720px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <TrendingUp size={18} style={{ color: 'var(--color-accent)' }} />
            <h3 style={{ margin: 0, fontSize: '1rem' }}>
              Sync Report Quantities Into Project Trackers
            </h3>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="card-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {loading && (
            <div style={{ padding: '28px', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
              <Loader2 size={24} className="spin" style={{ margin: '0 auto 8px', color: 'var(--color-accent)' }} />
              Reading measurable quantities, curb ramps, loops, punch items, and redlines...
            </div>
          )}

          {errorMsg && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', background: 'var(--color-danger-light)', border: '1px solid var(--color-danger-border)', borderRadius: 'var(--radius-sm)', color: 'var(--color-danger)', fontSize: '0.82rem' }}>
              <AlertCircle size={15} />
              <span>{errorMsg}</span>
            </div>
          )}

          {committedSummary && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px', background: 'var(--color-success-light)', border: '1px solid var(--color-success)', borderRadius: 'var(--radius-md)', color: 'var(--color-success)', fontSize: '0.86rem', fontWeight: 600 }}>
              <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
              <span>{committedSummary}</span>
            </div>
          )}

          {!loading && extracted?.already_synced && !committedSummary && (
            <div style={{ padding: '10px 12px', background: 'var(--color-warning-light)', borderRadius: 'var(--radius-sm)', fontSize: '0.8rem', color: 'var(--color-text-primary)' }}>
              Note: Items from this report were already synced earlier. Duplicate rows from the same report ID are skipped automatically so quantities never double-count.
            </div>
          )}

          {!loading && extracted && totalCandidates === 0 && (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: '0.85rem' }}>
              No measurable pay-item quantities, excavation dimensions, punch items, or drawing redlines were found in this report.
            </div>
          )}

          {!loading && extracted && !committedSummary && (
            <>
              {extracted.pay_items.length > 0 && (
                <div>
                  <div className="label">Pay Items & Installed Quantities ({extracted.pay_items.length})</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {extracted.pay_items.map((item, idx) => (
                      <label
                        key={`pay-${idx}`}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontSize: '0.82rem' }}
                      >
                        <input
                          type="checkbox"
                          checked={selPay.has(idx)}
                          onChange={() => toggleSet(setSelPay, idx)}
                        />
                        <span style={{ flex: 1 }}>
                          <strong>{item.description}</strong> — <span className="mono">{item.installed_today} {item.unit}</span>
                          {item.notes ? ` (${item.notes})` : ''}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {extracted.excavation.length > 0 && (
                <div>
                  <div className="label">Excavation Log Runs ({extracted.excavation.length})</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {extracted.excavation.map((item, idx) => (
                      <label
                        key={`exc-${idx}`}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontSize: '0.82rem' }}
                      >
                        <input
                          type="checkbox"
                          checked={selExc.has(idx)}
                          onChange={() => toggleSet(setSelExc, idx)}
                        />
                        <span style={{ flex: 1 }}>
                          <strong>{item.location}</strong> ({item.station_from} to {item.station_to}) — {item.length_lf} LF
                          {item.notes ? ` · ${item.notes}` : ''}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {extracted.punch_list.length > 0 && (
                <div>
                  <div className="label">Punch List Items ({extracted.punch_list.length})</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {extracted.punch_list.map((item, idx) => (
                      <label
                        key={`punch-${idx}`}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontSize: '0.82rem' }}
                      >
                        <input
                          type="checkbox"
                          checked={selPunch.has(idx)}
                          onChange={() => toggleSet(setSelPunch, idx)}
                        />
                        <span style={{ flex: 1 }}>
                          <strong>{item.location}:</strong> {item.description} {item.assigned_to ? `(${item.assigned_to})` : ''}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {extracted.redlines.length > 0 && (
                <div>
                  <div className="label">As-Built Drawing Redlines ({extracted.redlines.length})</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {extracted.redlines.map((item, idx) => (
                      <label
                        key={`red-${idx}`}
                        style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 10px', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontSize: '0.82rem' }}
                      >
                        <input
                          type="checkbox"
                          checked={selRed.has(idx)}
                          onChange={() => toggleSet(setSelRed, idx)}
                        />
                        <span style={{ flex: 1 }}>
                          <strong>{item.location} {item.station}:</strong> {item.description}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </>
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
            {committedSummary ? 'Close' : 'Cancel'}
          </button>
          {!loading && !committedSummary && totalSelected > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={committing}
              onClick={() => void handleCommit()}
            >
              {committing ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
              {committing ? 'Saving to Trackers...' : `Log ${totalSelected} Selected Item(s)`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
