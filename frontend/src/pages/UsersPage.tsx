/**
 * Daily Reporter V3 — Operators & Registration Policy (Admin Only)
 *
 * Manages:
 *   1. Account approval queue & active inspector roster
 *   2. Registration policy (`approval` | `invite` | `open`) and Invite Code
 *      so new team members with the code are approved immediately on signup.
 */

import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Shield, Trash2, UserX, Users, KeyRound, Save } from 'lucide-react';
import { authApi, authErrorMessage, type AuthUser } from '@/lib/authClient';
import { useAuth } from '@/lib/authContext';
import { useConfirm, useToast } from '@/components/ui/ConfirmProvider';

export function UsersPage() {
  const { user: me } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const [signupMode, setSignupMode] = useState<'approval' | 'invite' | 'open'>('approval');
  const [inviteCode, setInviteCode] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);

  const load = useCallback(
    () =>
      authApi
        .listUsers()
        .then((list) => {
          setUsers(list);
          setError('');
        })
        .catch((err) => setError(authErrorMessage(err, 'Could not load operators'))),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([authApi.listUsers(), authApi.getSignupConfig().catch(() => null)])
      .then(([list, cfg]) => {
        if (cancelled) return;
        setUsers(list);
        if (cfg) {
          setSignupMode(cfg.mode);
          setInviteCode(cfg.invite_code || '');
        }
        setError('');
      })
      .catch((err) => {
        if (!cancelled) setError(authErrorMessage(err, 'Could not load operators'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const act = async (id: string, label: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    try {
      await fn();
      toast(label);
      void load();
    } catch (err) {
      toast(authErrorMessage(err, 'Operation failed'), 'err');
    } finally {
      setBusyId('');
    }
  };

  async function handleSaveSignupPolicy(e: React.FormEvent) {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const updated = await authApi.updateSignupConfig(signupMode, inviteCode.trim());
      setSignupMode(updated.mode);
      setInviteCode(updated.invite_code);
      toast('Registration policy updated');
    } catch (err) {
      toast(authErrorMessage(err, 'Could not save registration policy'), 'err');
    } finally {
      setSavingPolicy(false);
    }
  }

  if (me?.role !== 'admin') {
    return (
      <div className="empty-state" style={{ paddingTop: 'var(--space-2xl)' }}>
        <Shield size={40} style={{ color: 'var(--color-text-tertiary)' }} />
        <h3 style={{ marginTop: 'var(--space-md)' }}>Administrators Only</h3>
        <p>Ask an administrator if you need access to operator management.</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="empty-state" style={{ paddingTop: 'var(--space-2xl)' }}>
        <div className="spinner spinner-lg" style={{ margin: '0 auto' }} />
        <p style={{ marginTop: 'var(--space-md)' }}>Loading operators...</p>
      </div>
    );
  }

  const waiting = users.filter((u) => !u.is_approved);
  const active = users.filter((u) => u.is_approved);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Users size={22} /> Operators & Access Control
        </h1>
        <p>
          Each inspector receives isolated project workspaces, encrypted Gemini API key storage, and independent PMWeb extension sync.
        </p>
      </div>

      {/* Registration & Invite Code Policy */}
      <form onSubmit={handleSaveSignupPolicy} className="wb-plate">
        <div className="wb-micro-label">
          <span>NEW ACCOUNT REGISTRATION POLICY</span>
          <KeyRound size={13} />
        </div>
        <div className="doc-grid" style={{ marginTop: '8px', alignItems: 'flex-end' }}>
          <div className="doc-field">
            <label className="label">Sign-Up Mode</label>
            <select
              className="select"
              value={signupMode}
              onChange={(e) => setSignupMode(e.target.value as 'approval' | 'invite' | 'open')}
            >
              <option value="approval">Admin Approval Queue (Default)</option>
              <option value="invite">Invite Code Auto-Approve (Recommended for Teams)</option>
              <option value="open">Open Registration (Auto-Approve Everyone)</option>
            </select>
          </div>
          {signupMode === 'invite' && (
            <div className="doc-field">
              <label className="label">Shared Team Sign-Up Invite Code</label>
              <input
                className="input mono"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="MCN-2026"
              />
            </div>
          )}
          <div>
            <button type="submit" className="btn btn-primary" disabled={savingPolicy}>
              {savingPolicy ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
              Save Policy
            </button>
          </div>
        </div>
      </form>

      {error && (
        <p style={{ color: 'var(--color-danger)', fontSize: '0.85rem' }}>{error}</p>
      )}

      {waiting.length > 0 && (
        <section>
          <div className="doc-section-head">
            <span className="doc-section-label">Waiting for Approval ({waiting.length})</span>
            <span className="doc-section-rule" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {waiting.map((u) => (
              <Row key={u.id} user={u} busy={busyId === u.id}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyId === u.id}
                  onClick={() => act(u.id, `${u.name} approved`, () => authApi.approve(u.id))}
                >
                  <Check size={14} /> Approve
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busyId === u.id}
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Delete ${u.name}'s account?`,
                      message: 'Their account is removed. Any data they created stays on disk.',
                      confirmLabel: 'Delete',
                      danger: true,
                    });
                    if (ok) void act(u.id, 'Account deleted', () => authApi.remove(u.id));
                  }}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </Row>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="doc-section-head">
          <span className="doc-section-label">Active Operators ({active.length})</span>
          <span className="doc-section-rule" />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {active.map((u) => (
            <Row key={u.id} user={u} busy={busyId === u.id} isMe={u.id === me?.id}>
              {u.id !== me?.id && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === u.id}
                    onClick={() =>
                      act(
                        u.id,
                        u.role === 'admin'
                          ? `${u.name} set to standard operator`
                          : `${u.name} promoted to administrator`,
                        () => authApi.setRole(u.id, u.role === 'admin' ? 'user' : 'admin'),
                      )
                    }
                  >
                    <Shield size={14} /> {u.role === 'admin' ? 'Remove Admin' : 'Make Admin'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === u.id}
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Revoke ${u.name}'s access?`,
                        message:
                          'They are signed out immediately and cannot sign in again until re-approved. Their reports remain intact.',
                        confirmLabel: 'Revoke',
                        danger: true,
                      });
                      if (ok) void act(u.id, 'Access revoked', () => authApi.revoke(u.id));
                    }}
                  >
                    <UserX size={14} /> Revoke
                  </button>
                </>
              )}
            </Row>
          ))}
        </div>
      </section>
    </div>
  );
}

function Row({
  user,
  busy,
  isMe,
  children,
}: {
  user: AuthUser;
  busy: boolean;
  isMe?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      className="wb-plate"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        flexWrap: 'wrap',
        padding: '12px 14px',
      }}
    >
      <div style={{ flex: 1, minWidth: '180px' }}>
        <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>{user.name}</span>
          {user.initials && (
            <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--color-text-tertiary)' }}>
              [{user.initials}]
            </span>
          )}
          {isMe && (
            <span style={{ fontSize: '0.72rem', color: 'var(--color-text-tertiary)' }}>(you)</span>
          )}
          {user.role === 'admin' && <span className="badge badge-warning">ADMIN</span>}
          {user.has_gemini_key && <span className="badge badge-success">GEMINI KEY</span>}
        </div>
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>{user.email}</div>
      </div>
      {busy ? <Loader2 size={16} className="spin" /> : children}
    </div>
  );
}
