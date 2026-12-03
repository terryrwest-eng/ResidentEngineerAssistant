/**
 * Daily Reporter V3 — Operator Sign-In & Account Creation Plate
 *
 * Dieter Rams / Braun Industrial sign-in chassis supporting:
 *   - First-user administrator bootstrap
 *   - Standard sign-in
 *   - Account creation with Inspector Initials + Invite Code (for multi-user deployments)
 */

import { useEffect, useState } from 'react';
import { HardHat, Loader2, LogIn, UserPlus, Clock } from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import { authApi, authErrorMessage, type SetupStateResponse } from '@/lib/authClient';

type Mode = 'signin' | 'register';

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function SignInPage() {
  const { signIn, register } = useAuth();

  const [mode, setMode] = useState<Mode>('signin');
  const [setupInfo, setSetupInfo] = useState<SetupStateResponse | null>(null);

  const [name, setName] = useState('');
  const [initials, setInitials] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [adopted, setAdopted] = useState<number | null>(null);

  useEffect(() => {
    authApi
      .setupState()
      .then((state) => {
        setSetupInfo(state);
        if (state.needs_first_user) setMode('register');
      })
      .catch((err) => {
        console.warn('[SignInPage] setupState fetch failed:', err);
        setSetupInfo({ needs_first_user: false });
      });
  }, []);

  const isFirstUser = setupInfo?.needs_first_user === true;
  const showInviteField =
    mode === 'register' &&
    !isFirstUser &&
    (setupInfo?.signup_mode === 'invite' || setupInfo?.requires_invite_code);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (mode === 'signin') {
        await signIn(email.trim(), password);
      } else {
        const computedInit = initials.trim() || deriveInitials(name);
        const result = await register(name.trim(), email.trim(), password, {
          initials: computedInit,
          inviteCode: inviteCode.trim(),
        });
        if (result.token) {
          setAdopted(result.migrated?.length ?? 0);
        } else {
          setAwaitingApproval(true);
        }
      }
    } catch (err) {
      setError(
        authErrorMessage(
          err,
          mode === 'signin'
            ? 'Could not sign in — check your credentials and connection'
            : 'Could not create the account — check your details and try again',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  if (awaitingApproval) {
    return (
      <Shell>
        <div style={{ textAlign: 'center', padding: '8px 0' }}>
          <Clock size={36} style={{ color: 'var(--color-accent)', margin: '0 auto' }} />
          <h2 style={{ margin: '12px 0 6px', fontSize: '1.2rem' }}>Account Pending Approval</h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem', lineHeight: 1.6 }}>
            Your account has been created. An administrator must approve it before you can sign in.
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ marginTop: '18px', width: '100%' }}
            onClick={() => {
              setAwaitingApproval(false);
              setMode('signin');
              setPassword('');
            }}
          >
            Back to Sign In
          </button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div style={{ marginBottom: '20px', borderBottom: '1px solid var(--color-border)', paddingBottom: '14px' }}>
        <div className="wb-model-code">
          <span>MODEL DR-03 // FIELD INSTRUMENT</span>
          <span className="wb-led is-ok" />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' }}>
          <HardHat size={24} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
          <h1 style={{ fontSize: '1.25rem', margin: 0 }}>Resident Engineer Workbench</h1>
        </div>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.825rem', marginTop: '4px' }}>
          {isFirstUser
            ? 'Initialize first account — becomes system administrator'
            : mode === 'signin'
              ? 'Sign in to open your project workspace and daily reports'
              : 'Create your inspector account & personal workspace'}
        </p>
      </div>

      {adopted !== null && adopted > 0 && (
        <p
          style={{
            fontSize: '0.8rem',
            color: 'var(--color-success)',
            marginBottom: '12px',
          }}
        >
          Adopted {adopted} existing item{adopted === 1 ? '' : 's'} into your workspace.
        </p>
      )}

      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {mode === 'register' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px', gap: '8px' }}>
            <div>
              <label className="label">Full Name</label>
              <input
                className="input"
                type="text"
                value={name}
                autoComplete="name"
                onChange={(e) => {
                  setName(e.target.value);
                  if (!initials) setInitials(deriveInitials(e.target.value));
                }}
                placeholder="John Smith"
                required
                disabled={busy}
              />
            </div>
            <div>
              <label className="label">Initials</label>
              <input
                className="input mono"
                type="text"
                value={initials}
                onChange={(e) => setInitials(e.target.value.toUpperCase())}
                placeholder="JS"
                maxLength={6}
                disabled={busy}
              />
            </div>
          </div>
        )}

        <div>
          <label className="label">Email Address</label>
          <input
            className="input"
            type="email"
            value={email}
            autoComplete="email"
            onChange={(e) => setEmail(e.target.value)}
            placeholder="inspector@agency.gov"
            required
            disabled={busy}
          />
        </div>

        <div>
          <label className="label">Password</label>
          <input
            className="input"
            type="password"
            value={password}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={busy}
          />
          {mode === 'register' && (
            <span style={{ fontSize: '0.72rem', color: 'var(--color-text-tertiary)' }}>
              Minimum 8 characters.
            </span>
          )}
        </div>

        {showInviteField && (
          <div>
            <label className="label">Team Invite Code (instant access)</label>
            <input
              className="input mono"
              type="text"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="Enter invite code if provided"
              disabled={busy}
            />
          </div>
        )}

        {error && (
          <div
            style={{
              padding: '8px 10px',
              background: 'var(--color-danger-light)',
              border: '1px solid var(--color-danger-border)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--color-danger)',
              fontSize: '0.8rem',
            }}
          >
            {error}
          </div>
        )}

        <button
          className="wb-trigger-btn"
          type="submit"
          disabled={busy}
          style={{ marginTop: '4px', padding: '12px 16px' }}
        >
          {busy ? (
            <Loader2 size={16} className="spin" />
          ) : mode === 'signin' ? (
            <LogIn size={16} />
          ) : (
            <UserPlus size={16} />
          )}
          {busy
            ? 'Authenticating...'
            : mode === 'signin'
              ? 'Sign In to Workbench'
              : isFirstUser
                ? 'Initialize Administrator Account'
                : 'Create Account & Start Setup'}
        </button>
      </form>

      {!isFirstUser && (
        <button
          type="button"
          className="btn btn-ghost"
          style={{ marginTop: '12px', width: '100%', fontSize: '0.825rem' }}
          onClick={() => {
            setMode(mode === 'signin' ? 'register' : 'signin');
            setError('');
          }}
          disabled={busy}
        >
          {mode === 'signin' ? 'New inspector? Create an account' : 'Already have an account? Sign in'}
        </button>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        backgroundColor: 'var(--chassis-bg)',
      }}
    >
      <div
        className="wb-plate"
        style={{
          width: '100%',
          maxWidth: '420px',
          padding: '24px',
        }}
      >
        {children}
      </div>
    </div>
  );
}
