/**
 * Daily Reporter V3 — Yesterday-to-Today Continuity & Carry-Over Strip (`ContinuityBanner.tsx`)
 *
 * RE Upgrade #2:
 *   Reads the most recent reports before today's date in this workspace and shows:
 *     - Active crews, contractors, and stopping stations from the prior shift
 *     - Open field items left on site (steel plates, temporary cold mix, standing TC)
 *     - Pending failed tests / re-tests needing follow-up
 *     - 1-Click "Carry Over Crews & Locations" button (copies work areas, stations,
 *       manpower, and equipment skeletons with fresh empty summaries)
 */

import { useState, useEffect } from 'react';
import {
  History,
  CopyPlus,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  MapPin,
  CheckCircle2,
} from 'lucide-react';
import { reIntelligenceApi, type ContinuityResponse } from '@/lib/reIntelligenceApi';
import { useReportStore } from '@/stores/reportStore';
import type { Activity } from '@/types';

interface ContinuityBannerProps {
  reportDate: string;
}

function makeId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function ContinuityBanner({ reportDate }: ContinuityBannerProps) {
  const { report, addActivity } = useReportStore();
  const [data, setData] = useState<ContinuityResponse | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [carriedCount, setCarriedCount] = useState(0);

  useEffect(() => {
    const cleanDate = (reportDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      setData(null);
      return;
    }
    let active = true;
    reIntelligenceApi
      .getContinuity(cleanDate, 5)
      .then((res) => {
        if (active) {
          setData(res);
          setCarriedCount(0);
        }
      })
      .catch((err) => {
        console.debug('[ContinuityBanner] Prior shift lookup skipped:', err);
      });
    return () => {
      active = false;
    };
  }, [reportDate]);

  if (!data || !data.has_prior) return null;

  const hasAlerts = data.open_field_items.length > 0 || data.pending_followups.length > 0;
  const existingAreas = new Set(
    (report?.activities || []).map((a) => (a.work_area || '').trim().toLowerCase()).filter(Boolean),
  );

  function handleCarryOverAll() {
    if (!data?.carry_over_activities?.length) return;
    let added = 0;
    for (const skel of data.carry_over_activities) {
      const key = (skel.work_area || '').trim().toLowerCase();
      if (key && existingAreas.has(key)) continue;
      const act: Activity = {
        id: makeId(),
        work_area: skel.work_area || '',
        stations: skel.stations || '',
        summary: '',
        manpower: (skel.manpower || []).map((r) => ({ ...r, id: makeId() })),
        equipment: (skel.equipment || []).map((r) => ({ ...r, id: makeId() })),
        extra_work_manpower: [],
        extra_work_equipment: [],
        consultant_manpower: (skel.consultant_manpower || []).map((r) => ({ ...r, id: makeId() })),
      };
      addActivity(act);
      if (key) existingAreas.add(key);
      added += 1;
    }
    setCarriedCount(added);
    console.debug('[ContinuityBanner] Carried over', added, 'activities from', data.latest_date);
  }

  return (
    <div
      className="wb-plate"
      style={{
        marginBottom: 'var(--space-md)',
        borderLeft: `3px solid ${hasAlerts ? 'var(--color-warning)' : 'var(--color-accent)'}`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', flex: 1, minWidth: '220px' }}
          onClick={() => setExpanded((prev) => !prev)}
        >
          <History size={16} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--color-text-primary)' }}>
              Prior Shift Continuity ({data.latest_date}) — {data.active_locations.length}{' '}
              {data.active_locations.length === 1 ? 'Active Location' : 'Active Locations'}
              {hasAlerts && (
                <span style={{ marginLeft: '8px', color: 'var(--color-warning)', fontWeight: 600 }}>
                  · {data.open_field_items.length + data.pending_followups.length} Open Site Watch Item(s)
                </span>
              )}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
              Click to view stopping stations, steel plates / cold mix left on site, or carry crews over in one click.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {data.carry_over_activities.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCarryOverAll}
              title="Copy prior shift locations, stations, manpower, and equipment into today's report with blank summaries"
            >
              {carriedCount > 0 ? (
                <>
                  <CheckCircle2 size={14} style={{ color: 'var(--color-success)' }} /> Carried Over ({carriedCount})
                </>
              ) : (
                <>
                  <CopyPlus size={14} /> Carry Over Crews & Locations
                </>
              )}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            style={{ width: '28px', height: '28px' }}
            onClick={() => setExpanded((prev) => !prev)}
            aria-label="Toggle continuity details"
          >
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>

      {expanded && (
        <div
          style={{
            marginTop: '12px',
            paddingTop: '12px',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            fontSize: '0.8rem',
          }}
        >
          {data.active_locations.length > 0 && (
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.74rem', textTransform: 'uppercase', color: 'var(--color-text-tertiary)', marginBottom: '4px' }}>
                Last Shift Locations & Stopping Stations ({data.latest_date})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {data.active_locations.map((loc, idx) => (
                  <div
                    key={`${loc.work_area}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '8px',
                      padding: '6px 8px',
                      background: 'var(--color-bg)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                      <MapPin size={13} style={{ color: 'var(--color-accent)' }} />
                      {loc.work_area}
                      {loc.stations && (
                        <span className="mono" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>
                          ({loc.stations})
                        </span>
                      )}
                    </span>
                    <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.75rem' }}>
                      {loc.companies.join(', ') || 'Crew'} · {loc.crew_count} crew · {loc.equipment_count} equip
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(data.open_field_items.length > 0 || data.pending_followups.length > 0) && (
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.74rem', textTransform: 'uppercase', color: 'var(--color-warning)', marginBottom: '4px' }}>
                Open Field Items & Re-Tests From Recent Shifts
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {data.open_field_items.map((item, idx) => (
                  <div
                    key={`open-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 8px',
                      background: 'var(--color-warning-light)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <AlertTriangle size={13} style={{ color: 'var(--color-warning)', flexShrink: 0 }} />
                    <span>
                      <strong>{item.item}</strong> logged on {item.date} at {item.location}
                      {item.stations ? ` (${item.stations})` : ''} — note if removed, paved, or still in place today.
                    </span>
                  </div>
                ))}
                {data.pending_followups.map((fup, idx) => (
                  <div
                    key={`fup-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 8px',
                      background: 'var(--color-danger-light)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <AlertTriangle size={13} style={{ color: 'var(--color-danger)', flexShrink: 0 }} />
                    <span>
                      <strong>{fup.date} ({fup.location}):</strong> {fup.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
