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
import { Camera, Upload, Trash2, Loader2, Image as ImageIcon, AlertCircle } from 'lucide-react';
import { photosApi, type CloudReportPhoto } from '@/lib/workspaceClient';
import { authErrorMessage } from '@/lib/authClient';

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
  const [items, setItems] = useState<CloudReportPhoto[]>([]);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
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

  return (
    <section id="section-photos" className="doc-section">
      <div className="doc-section-head">
        <span className="doc-section-label">
          Daily Field Photos — PMWeb Cloud Sync ({items.length})
        </span>
        <span className="doc-section-rule" />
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
