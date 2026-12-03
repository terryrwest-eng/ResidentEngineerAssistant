/**
 * Daily Reporter V3 — Step-by-Step Gemini API Key Guide & Encrypted Vault Modal
 *
 * Guides each inspector step-by-step through creating a Google AI Studio API key,
 * live-tests the key against Gemini, and saves it Fernet-encrypted on the server's
 * persistent auth.db volume so clearing browser cache/history never loses it.
 *
 * NO click-outside-to-close (West Discipline Law).
 */

import { useState, useEffect } from 'react';
import { ExternalLink, Eye, EyeOff, KeyRound, CheckCircle2, AlertCircle, ShieldCheck, X, Loader2 } from 'lucide-react';
import { settingsApi, type GeminiKeyStatus } from '@/lib/settingsApi';
import { authErrorMessage } from '@/lib/authClient';
import { useAuth } from '@/lib/authContext';

interface GeminiKeyGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
  canDismiss?: boolean;
}

export function GeminiKeyGuideModal({
  isOpen,
  onClose,
  onSaved,
  canDismiss = true,
}: GeminiKeyGuideModalProps) {
  const { refreshUser } = useAuth();
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState<GeminiKeyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setSuccessMsg('');
    settingsApi
      .getKeyStatus()
      .then((res) => setStatus(res))
      .catch((err) => console.warn('[GeminiKeyGuideModal] Could not load key status:', err));
  }, [isOpen]);

  if (!isOpen) return null;

  async function handleVerifyAndSave() {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setErrorMsg('Paste your Gemini API key into the field below first.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const result = await settingsApi.verifyGeminiKey(trimmed, true);
      setApiKey('');
      const refreshedStatus = await settingsApi.getKeyStatus();
      setStatus(refreshedStatus);
      await refreshUser();
      setSuccessMsg(
        `Verified and encrypted on server (${result.masked_preview || 'active'}). Clearing browser cache or history will never erase your key.`,
      );
      onSaved?.();
    } catch (err) {
      console.error('[GeminiKeyGuideModal] Key verification failed:', err);
      setErrorMsg(authErrorMessage(err, 'API key verification failed. Check that you copied the full AIza... key.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-labelledby="gemini-guide-title">
      <div className="sheet" style={{ maxWidth: '660px' }}>
        <div className="sheet-header">
          <KeyRound size={18} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id="gemini-guide-title" className="sheet-title">
              Personal Gemini API Key Setup Guide
            </h2>
            <p className="sheet-subtitle">
              Encrypted server-side storage — survives clearing browser history, cache, or switching devices
            </p>
          </div>
          {(canDismiss || status?.has_key) && (
            <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          )}
        </div>

        <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Current Status Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '12px 14px',
              borderRadius: 'var(--radius-sm)',
              border: `1px solid ${status?.has_key ? 'var(--color-success-border)' : 'var(--color-warning-border)'}`,
              background: status?.has_key ? 'var(--color-success-light)' : 'var(--color-warning-light)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span className={`wb-led ${status?.has_key ? 'is-ok' : 'is-warn'}`} />
              <div>
                <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  {status?.has_key
                    ? status.source === 'user'
                      ? `Personal API Key Active (${status.masked_preview || 'Encrypted'})`
                      : 'Workspace / Server Default Key Active'
                    : 'No Gemini API Key Saved on Your Account Yet'}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                  Used for voice dictation, field note scanning, dispatch parsing, and report drafting.
                </div>
              </div>
            </div>
          </div>

          {/* Step-by-Step Instructions */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              padding: '14px 16px',
              background: 'var(--color-bg)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <div className="wb-micro-label" style={{ marginBottom: '2px' }}>
              <span>STEP-BY-STEP INSTRUCTIONS (TAKES 60 SECONDS)</span>
            </div>

            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <span className="doc-activity-index" style={{ background: 'var(--color-accent)', color: '#fff' }}>
                01
              </span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  Open Google AI Studio and sign in with your Google account
                </div>
                <p style={{ fontSize: '0.8125rem', marginTop: '2px' }}>
                  Click the button below to open Google's official API key page in a new browser tab.
                </p>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: '8px', display: 'inline-flex', textDecoration: 'none' }}
                >
                  Open Google AI Studio (aistudio.google.com/apikey)
                  <ExternalLink size={13} />
                </a>
              </div>
            </div>

            <div style={{ height: '1px', background: 'var(--color-border)' }} />

            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <span className="doc-activity-index">02</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  Click "Create API key"
                </div>
                <p style={{ fontSize: '0.8125rem', marginTop: '2px' }}>
                  Accept the terms if prompted, click the blue <strong>Create API key</strong> button in the top-right corner, and choose <strong>Create API key in new project</strong> (or pick an existing project).
                </p>
              </div>
            </div>

            <div style={{ height: '1px', background: 'var(--color-border)' }} />

            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <span className="doc-activity-index">03</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  Copy the key (starts with <code className="mono">AIza...</code>) and paste it below
                </div>
                <p style={{ fontSize: '0.8125rem', marginTop: '2px' }}>
                  Click <strong>Copy</strong> on Google's popup, paste it into the box below, and press <strong>Test & Save Key</strong>.
                </p>
              </div>
            </div>
          </div>

          {/* Key Entry Box */}
          <div>
            <label className="label" htmlFor="gemini-api-key-input">
              Paste Your Gemini API Key
            </label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <input
                  id="gemini-api-key-input"
                  type={showKey ? 'text' : 'password'}
                  className="input mono"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  autoComplete="off"
                  spellCheck={false}
                  style={{ paddingRight: '42px' }}
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  style={{
                    position: 'absolute',
                    right: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'none',
                    color: 'var(--color-text-tertiary)',
                    cursor: 'pointer',
                    padding: '4px',
                  }}
                >
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                marginTop: '8px',
                fontSize: '0.75rem',
                color: 'var(--color-text-tertiary)',
              }}
            >
              <ShieldCheck size={14} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
              <span>
                Stored encrypted inside your server account database — never saved in browser cookies or cache.
              </span>
            </div>
          </div>

          {errorMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                padding: '10px 12px',
                background: 'var(--color-danger-light)',
                border: '1px solid var(--color-danger-border)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--color-danger)',
                fontSize: '0.8125rem',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                padding: '10px 12px',
                background: 'var(--color-success-light)',
                border: '1px solid var(--color-success-border)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--color-success)',
                fontSize: '0.8125rem',
              }}
            >
              <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        <div className="sheet-footer">
          {(canDismiss || status?.has_key) && (
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
              {status?.has_key ? 'Done' : 'Skip for Now'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleVerifyAndSave}
            disabled={busy || !apiKey.trim()}
          >
            {busy ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
            {busy ? 'Testing with Google Gemini...' : 'Test & Save Key'}
          </button>
        </div>
      </div>
    </div>
  );
}
