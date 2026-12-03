/**
 * Daily Reporter V3 — Shared Team Workspace & Join Code Modal
 *
 * Lets a workspace owner/admin:
 *   - Toggle shared team access and copy/rotate the 8-character Join Code
 *   - Invite fellow Resident Engineers / Field Inspectors by email with a role
 *   - View and manage team members
 * And lets any operator paste an 8-character Join Code to join another project team.
 *
 * NO click-outside-to-close (West Discipline Law).
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Copy,
  Check,
  RefreshCw,
  UserPlus,
  Trash2,
  X,
  LogIn,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { workspaceApi, type WorkspaceMember } from '@/lib/workspaceClient';
import { authErrorMessage, type WorkspaceSummary } from '@/lib/authClient';
import { useAuth } from '@/lib/authContext';

interface WorkspaceMembersDialogProps {
  isOpen: boolean;
  workspace: WorkspaceSummary | null;
  initialTab?: 'team' | 'join';
  onClose: () => void;
  onWorkspaceChanged: () => Promise<void> | void;
}

export function WorkspaceMembersDialog({
  isOpen,
  workspace,
  initialTab = 'team',
  onClose,
  onWorkspaceChanged,
}: WorkspaceMembersDialogProps) {
  const { user, refreshUser } = useAuth();
  const [tab, setTab] = useState<'team' | 'join'>(initialTab);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [isShared, setIsShared] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'inspector' | 'admin' | 'viewer'>('inspector');
  const [inviting, setInviting] = useState(false);

  const [enterJoinCode, setEnterJoinCode] = useState('');
  const [joining, setJoining] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setErrorMsg('');
      setStatusMsg('');
    }
  }, [isOpen, initialTab]);

  const loadMembers = useCallback(async () => {
    if (!workspace?.id) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await workspaceApi.listMembers(workspace.id);
      setMembers(data.members || []);
      setJoinCode(data.join_code || '');
      setIsShared(Boolean(data.is_shared));
    } catch (err) {
      console.error('[WorkspaceMembersDialog] Failed to load team members:', err);
      setErrorMsg(authErrorMessage(err, 'Could not load workspace team members.'));
    } finally {
      setLoading(false);
    }
  }, [workspace?.id]);

  useEffect(() => {
    if (isOpen && workspace?.id && tab === 'team') {
      void loadMembers();
    }
  }, [isOpen, workspace?.id, tab, loadMembers]);

  if (!isOpen) return null;

  const canManage = workspace?.role === 'owner' || workspace?.role === 'admin';

  async function handleToggleShared(nextShared: boolean) {
    if (!workspace?.id || !canManage) return;
    setErrorMsg('');
    try {
      await workspaceApi.update(workspace.id, { is_shared: nextShared });
      setIsShared(nextShared);
      await loadMembers();
      await onWorkspaceChanged();
    } catch (err) {
      setErrorMsg(authErrorMessage(err, 'Could not update workspace sharing state.'));
    }
  }

  async function handleCopyCode() {
    if (!joinCode) return;
    try {
      await navigator.clipboard.writeText(joinCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.warn('[WorkspaceMembersDialog] Clipboard write failed:', err);
    }
  }

  async function handleRotateCode() {
    if (!workspace?.id || !canManage) return;
    setErrorMsg('');
    try {
      const res = await workspaceApi.rotateCode(workspace.id);
      setJoinCode(res.join_code);
      setStatusMsg('Generated a fresh Join Code. Previous code is no longer valid.');
    } catch (err) {
      setErrorMsg(authErrorMessage(err, 'Could not rotate join code.'));
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace?.id || !inviteEmail.trim()) return;
    setInviting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await workspaceApi.inviteMember(workspace.id, inviteEmail.trim(), inviteRole);
      setInviteEmail('');
      setStatusMsg(`Added ${res.member.name} (${res.member.email}) as ${res.member.role}.`);
      await loadMembers();
      await onWorkspaceChanged();
    } catch (err) {
      setErrorMsg(authErrorMessage(err, 'Could not add team member. Confirm they have registered an account first, or share the Join Code with them.'));
    } finally {
      setInviting(false);
    }
  }

  async function handleRemoveMember(targetUserId: string, name: string) {
    if (!workspace?.id) return;
    setErrorMsg('');
    try {
      await workspaceApi.removeMember(workspace.id, targetUserId);
      setStatusMsg(`Removed ${name} from this workspace.`);
      await loadMembers();
    } catch (err) {
      setErrorMsg(authErrorMessage(err, 'Could not remove team member.'));
    }
  }

  async function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    if (!enterJoinCode.trim()) return;
    setJoining(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await workspaceApi.joinByCode(enterJoinCode.trim());
      await refreshUser();
      await onWorkspaceChanged();
      setEnterJoinCode('');
      setStatusMsg(`Joined workspace "${res.workspace.name}" and switched to it.`);
      setTimeout(() => onClose(), 700);
    } catch (err) {
      setErrorMsg(authErrorMessage(err, 'Invalid Join Code or workspace not found.'));
    } finally {
      setJoining(false);
    }
  }

  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-labelledby="team-ws-title">
      <div className="sheet" style={{ maxWidth: '620px' }}>
        <div className="sheet-header">
          <Users size={18} style={{ color: 'var(--color-accent)', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id="team-ws-title" className="sheet-title">
              Team Workspace & Inspector Access
            </h2>
            <p className="sheet-subtitle">
              {workspace ? `${workspace.name}${workspace.project_number ? ` (${workspace.project_number})` : ''}` : 'Collaborate with fellow field inspectors on one project'}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Mode Switcher */}
          <div className="wb-rocker">
            <button
              type="button"
              className={tab === 'team' ? 'is-selected' : ''}
              onClick={() => {
                setTab('team');
                setErrorMsg('');
                setStatusMsg('');
              }}
            >
              Current Workspace Team ({members.length || 1})
            </button>
            <button
              type="button"
              className={tab === 'join' ? 'is-selected' : ''}
              onClick={() => {
                setTab('join');
                setErrorMsg('');
                setStatusMsg('');
              }}
            >
              Join Another Team via Code
            </button>
          </div>

          {errorMsg && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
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

          {statusMsg && (
            <div
              style={{
                padding: '10px 12px',
                background: 'var(--color-success-light)',
                border: '1px solid var(--color-success-border)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--color-success)',
                fontSize: '0.8125rem',
              }}
            >
              {statusMsg}
            </div>
          )}

          {tab === 'team' && workspace && (
            <>
              {/* Join Code Box */}
              <div
                style={{
                  padding: '14px',
                  background: 'var(--color-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                  <div>
                    <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      Shared Team Project Mode
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                      Reports saved in a shared workspace stamp each inspector's name and keep extension picks separate per user.
                    </div>
                  </div>
                  {canManage && (
                    <input
                      type="checkbox"
                      checked={isShared}
                      onChange={(e) => void handleToggleShared(e.target.checked)}
                      style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                    />
                  )}
                </div>

                {joinCode && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '10px 12px',
                      background: 'var(--color-surface)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <div>
                      <div className="wb-micro-label" style={{ marginBottom: '2px' }}>
                        <span>8-CHARACTER TEAM JOIN CODE</span>
                      </div>
                      <div className="mono" style={{ fontSize: '1.125rem', fontWeight: 700, letterSpacing: '0.12em' }}>
                        {joinCode}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyCode}>
                        {copied ? <Check size={14} /> : <Copy size={14} />}
                        {copied ? 'Copied' : 'Copy Code'}
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={handleRotateCode}
                          title="Generate a new Join Code"
                        >
                          <RefreshCw size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Invite by Email */}
              {canManage && (
                <form
                  onSubmit={handleInvite}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '8px',
                    alignItems: 'flex-end',
                  }}
                >
                  <div style={{ flex: '1 1 220px' }}>
                    <label className="label">Add Registered Team Member by Email</label>
                    <input
                      type="email"
                      className="input"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="inspector@agency.gov"
                    />
                  </div>
                  <div style={{ width: '140px' }}>
                    <label className="label">Role</label>
                    <select
                      className="select"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as 'inspector' | 'admin' | 'viewer')}
                    >
                      <option value="inspector">Inspector</option>
                      <option value="admin">Admin</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={inviting || !inviteEmail.trim()}>
                    {inviting ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />}
                    Add
                  </button>
                </form>
              )}

              {/* Roster */}
              <div>
                <div className="wb-micro-label">
                  <span>WORKSPACE MEMBERS</span>
                </div>
                {loading ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
                    Loading members...
                  </div>
                ) : (
                  <div
                    style={{
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                      overflow: 'hidden',
                    }}
                  >
                    {members.map((m) => (
                      <div
                        key={m.user_id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '10px 12px',
                          background: 'var(--color-surface)',
                          borderBottom: '1px solid var(--color-border)',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                            {m.name}{' '}
                            {m.initials && (
                              <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                                [{m.initials}]
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>{m.email}</div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className="badge badge-info" style={{ textTransform: 'uppercase' }}>
                            {m.role}
                          </span>
                          {canManage && m.role !== 'owner' && m.user_id !== user?.id && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              onClick={() => void handleRemoveMember(m.user_id, m.name)}
                              title={`Remove ${m.name}`}
                            >
                              <Trash2 size={14} style={{ color: 'var(--color-danger)' }} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'join' && (
            <form
              onSubmit={handleJoinByCode}
              style={{
                padding: '18px',
                background: 'var(--color-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  Enter 8-Character Team Join Code
                </div>
                <p style={{ fontSize: '0.8125rem', marginTop: '4px' }}>
                  Paste the Join Code shared by your Resident Engineer or Lead Inspector to add that project workspace to your switcher.
                </p>
              </div>
              <input
                type="text"
                className="input mono"
                value={enterJoinCode}
                onChange={(e) => setEnterJoinCode(e.target.value.toUpperCase())}
                placeholder="ABCD-1234"
                style={{ fontSize: '1.125rem', letterSpacing: '0.1em', textTransform: 'uppercase' }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" disabled={joining || !enterJoinCode.trim()}>
                  {joining ? <Loader2 size={15} className="spin" /> : <LogIn size={15} />}
                  Join Project Workspace
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="sheet-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
