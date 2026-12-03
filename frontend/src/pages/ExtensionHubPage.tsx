/**
 * Daily Reporter V3 — Chrome PMWeb Auto-Fill Extension Hub (`/extension`)
 *
 * Gives every user a 1-click download of `PMWeb-AutoFill-Extension.zip`
 * pre-stamped with this deployment's live URL, walks through loading it in
 * Google Chrome, and verifies live token + workspace pairing via postMessage.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Download,
  RefreshCw,
  CheckCircle2,
  Puzzle,
  Copy,
  Check,
  ShieldCheck,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { extensionApi, type ExtensionStatusResponse } from '@/lib/workspaceClient';
import { authErrorMessage } from '@/lib/authClient';

export function ExtensionHubPage() {
  const [serverStatus, setServerStatus] = useState<ExtensionStatusResponse | null>(null);
  const [extDetected, setExtDetected] = useState(false);
  const [extPaired, setExtPaired] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const pingExtension = useCallback(() => {
    setChecking(true);
    try {
      window.postMessage({ type: 'PMWEB_EXT_PING' }, window.location.origin);
    } catch (err) {
      console.warn('[ExtensionHubPage] postMessage ping skipped:', err);
    }
    setTimeout(() => setChecking(false), 700);
  }, []);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.source !== window || !event.data) return;
      if (event.data.type === 'PMWEB_EXT_STATUS') {
        setExtDetected(Boolean(event.data.installed));
        setExtPaired(Boolean(event.data.paired));
      }
    }
    window.addEventListener('message', handleMessage);

    extensionApi
      .status()
      .then((res) => setServerStatus(res))
      .catch((err) => {
        console.error('[ExtensionHubPage] Failed to load extension status:', err);
        setErrorMsg(authErrorMessage(err, 'Could not fetch extension status from server.'));
      });

    pingExtension();
    return () => window.removeEventListener('message', handleMessage);
  }, [pingExtension]);

  async function handleDownloadZip() {
    setDownloading(true);
    setErrorMsg('');
    try {
      await extensionApi.downloadZip();
    } catch (err) {
      setErrorMsg(authErrorMessage(err, 'Could not download Chrome extension package.'));
    } finally {
      setDownloading(false);
    }
  }

  async function handleCopyChromeUrl() {
    try {
      await navigator.clipboard.writeText('chrome://extensions');
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch (err) {
      console.warn('[ExtensionHubPage] Clipboard copy failed:', err);
    }
  }

  return (
    <div className="doc">
      <header className="doc-masthead">
        <div className="doc-header" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div
              className="mono"
              style={{
                fontSize: '0.6875rem',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: 'var(--amber-bright)',
                marginBottom: '6px',
              }}
            >
              MODULE 10 // CHROME PMWEB BRIDGE
            </div>
            <h1 className="doc-title" style={{ fontSize: '2rem' }}>
              PMWeb Auto-Fill & Photo Sync Extension
            </h1>
            <div className="doc-meta">
              <span>Pre-stamped with this app's server URL</span>
              <span className="doc-meta-sep" />
              <span>Zero manual token entry</span>
              <span className="doc-meta-sep" />
              <span>Multi-workspace isolated</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={handleDownloadZip}
            disabled={downloading}
          >
            {downloading ? <Loader2 size={18} className="spin" /> : <Download size={18} />}
            Download Extension (.zip)
          </button>
        </div>

        <div className="doc-figures">
          <div className="doc-figure">
            <span className={`doc-figure-value ${extDetected ? 'is-accent' : ''}`}>
              {extDetected ? 'DETECTED' : 'NOT LOADED'}
            </span>
            <span className="doc-figure-label">Chrome Extension Status</span>
          </div>
          <div className="doc-figure">
            <span className="doc-figure-value">
              {extPaired ? 'PAIRED' : extDetected ? 'SYNCING' : 'WAITING'}
            </span>
            <span className="doc-figure-label">Account & Workspace Link</span>
          </div>
          <div className="doc-figure">
            <span className="doc-figure-value" style={{ fontSize: '1.25rem', paddingTop: '6px' }}>
              {serverStatus?.active_workspace?.name || 'Active Workspace'}
            </span>
            <span className="doc-figure-label">Target PMWeb Workspace</span>
          </div>
        </div>
      </header>

      {errorMsg && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 14px',
            marginBottom: '20px',
            background: 'var(--color-danger-light)',
            border: '1px solid var(--color-danger-border)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--color-danger)',
            fontSize: '0.875rem',
          }}
        >
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Live Pairing Check Bar */}
      <div
        className="wb-plate"
        style={{
          marginBottom: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span className={`wb-led ${extPaired ? 'is-ok' : extDetected ? 'is-warn' : ''}`} />
          <div>
            <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              {extPaired
                ? `Extension Paired to ${serverStatus?.user?.name || 'Your Account'} (${serverStatus?.user?.email || ''})`
                : extDetected
                  ? 'Extension Installed — Syncing Session Token...'
                  : 'Chrome Extension Not Detected in This Browser Yet'}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
              Whenever you have this app open in Chrome, the extension automatically syncs your sign-in token and active workspace.
            </div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={pingExtension}
          disabled={checking}
        >
          <RefreshCw size={14} className={checking ? 'spin' : ''} />
          Verify Pairing Now
        </button>
      </div>

      {/* 4-Step Installation Guide */}
      <section className="doc-section">
        <div className="doc-section-head">
          <span className="doc-section-label">Installation Steps (Google Chrome / Microsoft Edge)</span>
          <span className="doc-section-rule" />
        </div>

        <div style={{ display: 'grid', gap: '12px' }}>
          <div className="wb-plate" style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
            <span className="doc-activity-index" style={{ background: 'var(--color-accent)', color: '#fff' }}>
              01
            </span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                Download and Extract the Extension Package
              </div>
              <p style={{ fontSize: '0.84rem', marginTop: '4px' }}>
                Click <strong>Download Extension (.zip)</strong> above, then right-click the downloaded{' '}
                <code className="mono">PMWeb-AutoFill-Extension.zip</code> file and select <strong>Extract All...</strong> so you have an unzipped folder on your computer.
              </p>
            </div>
          </div>

          <div className="wb-plate" style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
            <span className="doc-activity-index">02</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                Open Chrome Extensions and Turn On "Developer mode"
              </div>
              <p style={{ fontSize: '0.84rem', marginTop: '4px' }}>
                Copy <code className="mono">chrome://extensions</code> below, paste it into a new Chrome address bar, and flip the <strong>Developer mode</strong> switch in the top-right corner to ON.
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ marginTop: '8px' }}
                onClick={handleCopyChromeUrl}
              >
                {copiedUrl ? <Check size={14} /> : <Copy size={14} />}
                {copiedUrl ? 'Copied chrome://extensions' : 'Copy chrome://extensions'}
              </button>
            </div>
          </div>

          <div className="wb-plate" style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
            <span className="doc-activity-index">03</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                Click "Load unpacked" and Select the Extracted Folder
              </div>
              <p style={{ fontSize: '0.84rem', marginTop: '4px' }}>
                Click the <strong>Load unpacked</strong> button in the top-left corner of Chrome Extensions and select the extracted{' '}
                <code className="mono">PMWeb-AutoFill-Extension</code> folder (the folder containing <code className="mono">manifest.json</code>). Pin the puzzle-piece icon in your Chrome toolbar.
              </p>
            </div>
          </div>

          <div className="wb-plate" style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
            <span className="doc-activity-index">04</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                Refresh This Tab to Pair Automatically, Then Open PMWeb
              </div>
              <p style={{ fontSize: '0.84rem', marginTop: '4px' }}>
                Click <strong>Verify Pairing Now</strong> above (or refresh this page once). Your account and active workspace will turn green immediately. Inside PMWeb Daily Reports, use the right-hand side panel to <strong>Auto-Fill</strong> all 5 phases (Weather, Shift, Safety, Activities, Combined Manpower & Equipment, and General Notes) and <strong>Attach photos</strong> straight from your report's cloud photos.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* What Syncs Per Workspace */}
      <section className="doc-section">
        <div className="doc-section-head">
          <span className="doc-section-label">What Syncs Automatically With Your Workspace</span>
          <span className="doc-section-rule" />
        </div>

        <div className="doc-grid">
          <div className="wb-plate">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '0.875rem' }}>
              <Puzzle size={16} style={{ color: 'var(--color-accent)' }} />
              5-Phase PMWeb Auto-Fill
            </div>
            <p style={{ fontSize: '0.8rem', marginTop: '6px' }}>
              Fills Main tab weather & shift hours, Safety tab defaults, On-Site Contractors, Combined 11-column Manpower & Equipment codes, City Day-Type rules, and General Notes.
            </p>
          </div>
          <div className="wb-plate">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '0.875rem' }}>
              <CheckCircle2 size={16} style={{ color: 'var(--color-success)' }} />
              Cloud Photo Attachment Sync
            </div>
            <p style={{ fontSize: '0.8rem', marginTop: '6px' }}>
              Any photos uploaded into a report's Daily Field Photos strip are pulled over HTTPS when you press "Attach photos" on that date's PMWeb record.
            </p>
          </div>
          <div className="wb-plate">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '0.875rem' }}>
              <ShieldCheck size={16} style={{ color: 'var(--color-info)' }} />
              Workspace Switcher Inside Extension
            </div>
            <p style={{ fontSize: '0.8rem', marginTop: '6px' }}>
              Switch projects either in the left rail of this app or directly inside the Chrome Extension popup — both stay locked to the same active workspace.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
