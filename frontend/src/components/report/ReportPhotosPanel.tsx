/**
 * Daily Reporter V3 — Cloud Report Photos Panel (PMWeb 1-Click Sync)
 *
 * Uploads field photos directly into the active workspace's cloud folder for the
 * report's date (`/api/photos/{report_date}`). When the inspector opens PMWeb and
 * clicks "Attach photos" in the Chrome Extension side panel, the extension pulls
 * these exact photos over HTTPS in batches of up to 6 and attaches them to the
 * PMWeb Attachments tab — no local Python server needed.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Camera,
  Upload,
  Trash2,
  Loader2,
  Image as ImageIcon,
  AlertCircle,
  Sparkles,
  Plus,
  AlertTriangle,
  CheckCircle2,
  X,
} from 'lucide-react';
import { photosApi, type CloudReportPhoto } from '@/lib/workspaceClient';
import { authErrorMessage } from '@/lib/authClient';
import {
  reIntelligenceApi,
  type AnalyzePhotosResponse,
  type MissedWorkItem,
} from '@/lib/reIntelligenceApi';
import { useReportStore } from '@/stores/reportStore';
import type { Activity } from '@/types';

interface ReportPhotosPanelProps {
  reportDate: string;
  onCountChange?: (count: number) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ReportPhotosPanel({ reportDate, onCountChange }: ReportPhotosPanelProps) {
  const { report, addActivity, updateActivity } = useReportStore();
  const [items, setItems] = useState<CloudReportPhoto[]>([]);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AnalyzePhotosResponse | null>(null);
  const [addedMissedIdxs, setAddedMissedIdxs] = useState<Set<number>>(new Set());
  const [dragOver, setDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(reportDate || '');

  const loadPhotos = useCallback(async () => {
    if (!validDate) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await photosApi.list(reportDate);
      const list = res.items || [];
      setItems(list);
      onCountChange?.(list.length);
    } catch (err) {
      console.error('[ReportPhotosPanel] Failed to list photos:', err);
      setErrorMsg(authErrorMessage(err, 'Could not load cloud report photos for this date.'));
    } finally {
      setLoading(false);
    }
  }, [reportDate, validDate, onCountChange]);

  useEffect(() => {
    void loadPhotos();
  }, [loadPhotos]);

  // Lazy-fetch authenticated blob URLs for thumbnails
  useEffect(() => {
    if (!validDate || items.length === 0) return;
    let cancelled = false;
    const createdUrls: string[] = [];

    items.forEach((photo) => {
      if (thumbUrls[photo.name]) return;
      photosApi
        .fetchPhotoObjectUrl(reportDate, photo.name)
        .then((objUrl) => {
          if (cancelled) {
            URL.revokeObjectURL(objUrl);
            return;
          }
          createdUrls.push(objUrl);
          setThumbUrls((prev) => ({ ...prev, [photo.name]: objUrl }));
        })
        .catch((err) => {
          console.warn('[ReportPhotosPanel] Thumbnail load skipped for', photo.name, err);
        });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, reportDate, validDate]);

  async function handleFiles(fileList: FileList | File[]) {
    if (!validDate) {
      setErrorMsg('Set a valid Report Date (YYYY-MM-DD) above before uploading photos.');
      return;
    }
    const files = Array.from(fileList).filter((f) => f.size > 0);
    if (files.length === 0) return;

    setUploading(true);
    setErrorMsg('');
    try {
      const res = await photosApi.upload(reportDate, files);
      const list = res.items || [];
      setItems(list);
      onCountChange?.(list.length);
    } catch (err) {
      console.error('[ReportPhotosPanel] Upload failed:', err);
      setErrorMsg(authErrorMessage(err, 'Failed to upload field photos.'));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleDelete(filename: string) {
    if (!validDate) return;
    setErrorMsg('');
    try {
      await photosApi.delete(reportDate, filename);
      setItems((prev) => {
        const next = prev.filter((p) => p.name !== filename);
        onCountChange?.(next.length);
        return next;
      });
    } catch (err) {
      setErrorMsg(authErrorMessage(err, 'Failed to delete photo.'));
    }
  }

  async function handleAnalyzePhotos() {
    if (!validDate || items.length === 0) return;
    setAnalyzing(true);
    setErrorMsg('');
    try {
      const res = await reIntelligenceApi.analyzePhotos(reportDate, report?.activities || []);
      setAnalysis(res);
      setAddedMissedIdxs(new Set());
      console.debug('[ReportPhotosPanel] Analyzed', res.photos_scanned, 'photos');
    } catch (err) {
      console.error('[ReportPhotosPanel] Photo analysis failed:', err);
      setErrorMsg(authErrorMessage(err, 'Failed to analyze shift photos.'));
    } finally {
      setAnalyzing(false);
    }
  }

  function handleApplyMissedWork(item: MissedWorkItem, idx: number) {
    const acts = report?.activities || [];
    const target = acts.find((a) => a.id === item.target_activity_id);
    if (target) {
      const cur = (target.summary || '').trim();
      updateActivity(target.id, {
        summary: cur ? `${cur}\n${item.suggested_bullet}` : item.suggested_bullet,
        stations: target.stations || item.stations || '',
      });
    } else {
      const newAct: Activity = {
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${idx}`,
        work_area: item.location || 'Site Observation',
        stations: item.stations || '',
        summary: item.suggested_bullet,
        manpower: [],
        equipment: [],
        extra_work_manpower: [],
        extra_work_equipment: [],
        consultant_manpower: [],
      };
      addActivity(newAct);
    }
    setAddedMissedIdxs((prev) => new Set(prev).add(idx));
  }

  return (
    <section id="section-photos" className="doc-section">
      <div className="doc-section-head">
        <span className="doc-section-label">
          Daily Field Photos — PMWeb Cloud Sync ({items.length})
        </span>
        <span className="doc-section-rule" />
        {items.length > 0 && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleAnalyzePhotos()}
            disabled={analyzing || uploading || !validDate}
            title="Read burned-in Timemark stamps, tickets, gauges, and site work across all uploaded photos"
          >
            {analyzing ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
            {analyzing ? `Scanning ${items.length} Photos...` : 'Scan Photos Into Report'}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || !validDate}
        >
          {uploading ? <Loader2 size={14} className="spin" /> : <Camera size={14} />}
          {uploading ? 'Uploading...' : 'Add Photos'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.heic,.gif,.bmp,image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files) void handleFiles(e.target.files);
          }}
        />
      </div>

      {errorMsg && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 12px',
            marginBottom: '12px',
            background: 'var(--color-danger-light)',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--color-danger)',
            fontSize: '0.8125rem',
          }}
        >
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) {
            void handleFiles(e.dataTransfer.files);
          }
        }}
        onClick={() => fileInputRef.current?.click()}
        style={{
          padding: items.length > 0 ? '14px 16px' : '24px 18px',
          background: dragOver ? 'var(--color-accent-light)' : 'var(--color-surface)',
          border: `1px dashed ${dragOver ? 'var(--color-accent)' : 'var(--color-border-hover)'}`,
          borderRadius: 'var(--radius-md)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Upload size={18} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              Drop shift photos here or tap to upload from phone / PC ({reportDate || 'select date'})
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
              Synced to your active workspace — click "Attach photos" in the PMWeb Chrome Extension to upload them straight into PMWeb's Attachments tab.
            </div>
          </div>
        </div>
      </div>

      {/* Unified Photo Scan Results (RE Upgrade #3) */}
      {analysis && (
        <div
          className="wb-plate"
          style={{
            marginTop: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            borderLeft: '4px solid var(--color-accent)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--color-text-primary)' }}>
                Field Photo Scan Complete — {analysis.photos_scanned} Photo(s) Read from Burned-In Visual Stamps
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                {analysis.missed_work_items.length === 0
                  ? 'Every location and operation visible in your photos is already covered in the report.'
                  : `${analysis.missed_work_items.length} observation(s) in your photos are not yet in the report — add any item below in one click.`}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => setAnalysis(null)}
              aria-label="Close photo scan results"
            >
              <X size={16} />
            </button>
          </div>

          {/* Watermark Warnings */}
          {analysis.photo_observations
            .filter((p) => p.watermark_warning)
            .map((p) => (
              <div
                key={`wm-${p.filename}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  background: 'var(--color-danger-light)',
                  border: '1px solid var(--color-danger-border)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--color-danger)',
                  fontSize: '0.78rem',
                }}
              >
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                <span>
                  <strong>{p.filename}:</strong> Google Photos "AI-generated content" watermark or corrupted stamp detected — replace with the unenhanced original photo before filing as evidence.
                </span>
              </div>
            ))}

          {/* Missed Work Items with Side-by-Side Photo Thumbnail */}
          {analysis.missed_work_items.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {analysis.missed_work_items.map((m, idx) => {
                const isAdded = addedMissedIdxs.has(idx);
                const firstFile = m.photo_filenames?.[0] || '';
                return (
                  <div
                    key={`missed-${idx}`}
                    style={{
                      display: 'flex',
                      gap: '12px',
                      alignItems: 'flex-start',
                      flexWrap: 'wrap',
                      padding: '10px 12px',
                      background: 'var(--color-bg)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    {firstFile && thumbUrls[firstFile] && (
                      <img
                        src={thumbUrls[firstFile]}
                        alt={firstFile}
                        style={{
                          width: '84px',
                          height: '64px',
                          objectFit: 'cover',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--color-border)',
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>
                        {m.location}
                        {m.stations ? ` (${m.stations})` : ''}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginTop: '3px', whiteSpace: 'pre-line' }}>
                        {m.suggested_bullet}
                      </div>
                      {m.photo_filenames?.length > 0 && (
                        <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--color-text-tertiary)', marginTop: '4px' }}>
                          Photos: {m.photo_filenames.join(', ')}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isAdded}
                      onClick={() => handleApplyMissedWork(m, idx)}
                    >
                      {isAdded ? (
                        <>
                          <CheckCircle2 size={13} /> Added
                        </>
                      ) : (
                        <>
                          <Plus size={13} /> {m.target_activity_id ? 'Add Bullet' : 'Create Activity'}
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Ticket & Gauge Readings */}
          {analysis.ticket_and_gauge_readings.length > 0 && (
            <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
              <strong>Ticket & Gauge Readings Read From Photos:</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                {analysis.ticket_and_gauge_readings.map((t, idx) => (
                  <li key={`tg-${idx}`}>
                    <span className="mono">{t.filename}</span>: {t.reading}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Thumbnail Grid */}
      {loading ? (
        <div style={{ padding: '14px 0', fontSize: '0.8125rem', color: 'var(--color-text-tertiary)' }}>
          Loading photos for {reportDate}...
        </div>
      ) : (
        items.length > 0 && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))',
              gap: '10px',
              marginTop: '12px',
            }}
          >
            {items.map((photo) => (
              <div
                key={photo.name}
                style={{
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div
                  style={{
                    height: '108px',
                    background: 'var(--color-bg)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {thumbUrls[photo.name] ? (
                    <img
                      src={thumbUrls[photo.name]}
                      alt={photo.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <ImageIcon size={22} style={{ color: 'var(--color-text-placeholder)' }} />
                  )}
                </div>
                <div
                  style={{
                    padding: '6px 8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      className="truncate mono"
                      title={photo.name}
                      style={{ fontSize: '0.6875rem', fontWeight: 600 }}
                    >
                      {photo.name}
                    </div>
                    <div className="mono" style={{ fontSize: '0.625rem', color: 'var(--color-text-tertiary)' }}>
                      {formatBytes(photo.size)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    style={{ width: '26px', height: '26px', padding: '2px', flexShrink: 0 }}
                    onClick={() => void handleDelete(photo.name)}
                    title={`Delete ${photo.name}`}
                  >
                    <Trash2 size={13} style={{ color: 'var(--color-danger)' }} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}
    </section>
  );
}
