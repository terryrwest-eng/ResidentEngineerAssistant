/**
 * Daily Reporter V3 — Email Assistant & Connection Page
 *
 * Connects to your email workflow to draft and launch emails from:
 *   1. Custom instructions / voice prompt
 *   2. Any Task or Meeting (recap, quantities, outcome, follow-up checklist)
 *   3. Any Daily Report (narrative summary of activities)
 *
 * Handoff methods:
 *   - Open in Outlook Desktop (.eml unsent draft with X-Unsent: 1)
 *   - Open in Outlook 365 Web (TWest@sandiego.gov deep link)
 *   - Open in Phone / Default Mail App (mailto: deep link)
 *   - Open in Gmail Web
 *   - Copy to Clipboard & Save Drafts
 */

import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Mail,
  Sparkles,
  Send,
  Download,
  ExternalLink,
  Copy,
  Check,
  Save,
  Trash2,
  UserPlus,
  Users,
  FileText,
  CalendarClock,
  Loader2,
  ArrowLeft,
  AlertCircle,
} from 'lucide-react';
import { emailApi, tasksApi, reportApi } from '@/lib/api';
import type { EmailContact, EmailDraft, TaskItem } from '@/types';

const MAX_MAILTO_BODY_CHARS = 1800;

interface ReportSummaryRow {
  id: string;
  project_name: string;
  report_date: string;
  activity_count: number;
}

export interface EmailComposerPanelProps {
  initialTaskId?: string;
  initialReportId?: string;
  initialTo?: string;
  initialSubject?: string;
  initialBody?: string;
  compact?: boolean;
  onClose?: () => void;
}

export function EmailComposerPanel({
  initialTaskId = '',
  initialReportId = '',
  initialTo = '',
  initialSubject = '',
  initialBody = '',
  compact = false,
  onClose,
}: EmailComposerPanelProps) {
  const [sourceType, setSourceType] = useState<'custom' | 'task' | 'report'>(
    initialTaskId ? 'task' : initialReportId ? 'report' : 'custom',
  );
  const [selectedTaskId, setSelectedTaskId] = useState(initialTaskId);
  const [selectedReportId, setSelectedReportId] = useState(initialReportId);
  const [tone, setTone] = useState<'direct' | 'formal' | 'brief'>('direct');
  const [prompt, setPrompt] = useState('');

  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [activeDraftId, setActiveDraftId] = useState('');

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [reports, setReports] = useState<ReportSummaryRow[]>([]);
  const [contacts, setContacts] = useState<EmailContact[]>([]);
  const [drafts, setDrafts] = useState<EmailDraft[]>([]);

  const [showContactsManager, setShowContactsManager] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactRole, setNewContactRole] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isExportingEml, setIsExportingEml] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    async function loadSources() {
      try {
        const [taskRes, repRes, contactRes, draftRes] = await Promise.all([
          tasksApi.list().catch(() => ({ tasks: [], count: 0 })),
          reportApi.list({ limit: 25 }).catch(() => ({ reports: [] })),
          emailApi.listContacts().catch(() => ({ contacts: [] })),
          emailApi.listDrafts().catch(() => ({ drafts: [], count: 0 })),
        ]);
        setTasks(taskRes.tasks || []);
        setReports(repRes.reports || []);
        setContacts(contactRes.contacts || []);
        setDrafts(draftRes.drafts || []);
      } catch (err) {
        console.warn('[EmailComposer] Failed loading initial sources:', err);
      }
    }
    loadSources();
  }, []);

  function showMessage(type: 'ok' | 'err', text: string) {
    setStatusBanner({ type, text });
    setTimeout(() => setStatusBanner(null), 4000);
  }

  async function handleGenerate() {
    setIsGenerating(true);
    setStatusBanner(null);
    try {
      const res = await emailApi.generate({
        prompt,
        source_type: sourceType,
        task_id: sourceType === 'task' ? selectedTaskId : '',
        report_id: sourceType === 'report' ? selectedReportId : '',
        to,
        cc,
        tone,
        existing_subject: subject,
        existing_body: body,
      });
      setSubject(res.subject);
      setBody(res.body);
      showMessage('ok', 'Email drafted with AI.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate email';
      console.error('[EmailComposer] Generate failed:', err);
      showMessage('err', msg);
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleSaveDraft() {
    if (!subject.trim() && !body.trim()) {
      showMessage('err', 'Enter a subject or body before saving.');
      return;
    }
    setIsSavingDraft(true);
    try {
      const saved = await emailApi.saveDraft({
        id: activeDraftId || undefined,
        to,
        cc,
        subject,
        body,
        source_type: sourceType,
        source_id: sourceType === 'task' ? selectedTaskId : sourceType === 'report' ? selectedReportId : '',
      });
      setActiveDraftId(saved.id);
      const updated = await emailApi.listDrafts();
      setDrafts(updated.drafts || []);
      showMessage('ok', 'Draft saved.');
    } catch (err) {
      console.error('[EmailComposer] Save draft failed:', err);
      showMessage('err', 'Failed to save draft.');
    } finally {
      setIsSavingDraft(false);
    }
  }

  async function handleDeleteDraft(draftId: string) {
    try {
      await emailApi.deleteDraft(draftId);
      setDrafts(prev => prev.filter(d => d.id !== draftId));
      if (activeDraftId === draftId) setActiveDraftId('');
    } catch (err) {
      console.error('[EmailComposer] Delete draft failed:', err);
      showMessage('err', 'Failed to delete draft.');
    }
  }

  async function handleAddContact() {
    if (!newContactName.trim() || !newContactEmail.trim()) {
      showMessage('err', 'Contact name and email address are required.');
      return;
    }
    const next: EmailContact[] = [
      ...contacts,
      {
        id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        name: newContactName.trim(),
        email: newContactEmail.trim(),
        role: newContactRole.trim(),
        company: '',
      },
    ];
    try {
      const res = await emailApi.saveContacts(next);
      setContacts(res.contacts || next);
      setNewContactName('');
      setNewContactEmail('');
      setNewContactRole('');
      showMessage('ok', 'Contact saved.');
    } catch (err) {
      console.error('[EmailComposer] Save contact failed:', err);
      showMessage('err', 'Failed to save contact.');
    }
  }

  async function handleRemoveContact(id: string) {
    const next = contacts.filter(c => c.id !== id);
    try {
      const res = await emailApi.saveContacts(next);
      setContacts(res.contacts || next);
    } catch (err) {
      console.error('[EmailComposer] Remove contact failed:', err);
    }
  }

  function appendRecipient(emailAddr: string, target: 'to' | 'cc' = 'to') {
    if (target === 'to') {
      const existing = to.split(',').map(s => s.trim()).filter(Boolean);
      if (!existing.includes(emailAddr)) {
        setTo([...existing, emailAddr].join(', '));
      }
    } else {
      const existing = cc.split(',').map(s => s.trim()).filter(Boolean);
      if (!existing.includes(emailAddr)) {
        setCc([...existing, emailAddr].join(', '));
      }
    }
  }

  // ── Email Client Handoff Actions ────────────────────────────────────────────

  async function handleOpenOutlookDesktopEml() {
    setIsExportingEml(true);
    try {
      await emailApi.exportEml({ to, cc, subject, body });
      showMessage('ok', 'Downloaded .eml draft — open the file to launch Outlook Desktop.');
    } catch (err) {
      console.error('[EmailComposer] Export EML failed:', err);
      showMessage('err', 'Failed to generate Outlook .eml file.');
    } finally {
      setIsExportingEml(false);
    }
  }

  function handleOpenOutlookWeb() {
    const params = new URLSearchParams();
    if (to.trim()) params.set('to', to.trim());
    if (cc.trim()) params.set('cc', cc.trim());
    if (subject.trim()) params.set('subject', subject.trim());
    if (body.trim()) params.set('body', body.trim());
    const url = `https://outlook.office.com/mail/deeplink/compose?${params.toString()}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function handleOpenGmailWeb() {
    const params = new URLSearchParams({ view: 'cm', fs: '1' });
    if (to.trim()) params.set('to', to.trim());
    if (cc.trim()) params.set('cc', cc.trim());
    if (subject.trim()) params.set('su', subject.trim());
    if (body.trim()) params.set('body', body.trim());
    const url = `https://mail.google.com/mail/?${params.toString()}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function handleOpenDefaultMailApp() {
    // Copy full body to clipboard automatically in case OS mailto URL length truncates very long bodies
    if (body.length > MAX_MAILTO_BODY_CHARS) {
      try {
        await navigator.clipboard.writeText(body);
        showMessage('ok', 'Full email body copied to clipboard for easy pasting.');
      } catch {
        // Ignore clipboard fallback
      }
    }
    const queryParts: string[] = [];
    if (cc.trim()) queryParts.push(`cc=${encodeURIComponent(cc.trim())}`);
    if (subject.trim()) queryParts.push(`subject=${encodeURIComponent(subject.trim())}`);
    if (body.trim()) queryParts.push(`body=${encodeURIComponent(body.trim())}`);
    const mailtoUrl = `mailto:${encodeURIComponent(to.trim())}${queryParts.length ? '?' + queryParts.join('&') : ''}`;
    window.location.href = mailtoUrl;
  }

  async function handleCopyEmail() {
    const fullText = `To: ${to}\n${cc ? `CC: ${cc}\n` : ''}Subject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = fullText;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
      {statusBanner && (
        <div
          style={{
            padding: 'var(--space-sm) var(--space-md)',
            borderRadius: 'var(--radius-md)',
            fontSize: '0.85rem',
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-sm)',
            background: statusBanner.type === 'ok' ? 'var(--color-success-light)' : 'var(--color-danger-light)',
            color: statusBanner.type === 'ok' ? 'var(--color-success)' : 'var(--color-danger)',
            border: `1px solid ${statusBanner.type === 'ok' ? 'var(--color-success-border)' : 'var(--color-danger-border)'}`,
          }}
        >
          <AlertCircle size={16} />
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Source + AI Generator Card */}
      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
            <Sparkles size={18} style={{ color: 'var(--color-accent)' }} />
            <h3 style={{ margin: 0, fontSize: '0.95rem' }}>AI Email Generator</h3>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(['custom', 'task', 'report'] as const).map(st => (
              <button
                key={st}
                type="button"
                className={`btn ${sourceType === st ? 'btn-primary' : 'btn-outline'}`}
                style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                onClick={() => setSourceType(st)}
              >
                {st === 'custom' && 'Custom / Prompt'}
                {st === 'task' && 'From Meeting / Task'}
                {st === 'report' && 'From Daily Report'}
              </button>
            ))}
          </div>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
          {sourceType === 'task' && (
            <div>
              <label className="label">Select Meeting / Task</label>
              <select
                className="input"
                value={selectedTaskId}
                onChange={e => setSelectedTaskId(e.target.value)}
              >
                <option value="">-- Choose a scheduled meeting or task --</option>
                {tasks.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.title} {t.scheduled_date ? `(${t.scheduled_date}${t.scheduled_time ? ' ' + t.scheduled_time : ''})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {sourceType === 'report' && (
            <div>
              <label className="label">Select Daily Report</label>
              <select
                className="input"
                value={selectedReportId}
                onChange={e => setSelectedReportId(e.target.value)}
              >
                <option value="">-- Choose a daily report --</option>
                {reports.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.report_date || 'No date'} — {r.project_name || 'Untitled'} ({r.activity_count} activities)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'flex', gap: 'var(--space-sm)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div style={{ flex: 1, minWidth: '220px' }}>
              <label className="label">
                {sourceType === 'custom'
                  ? 'What should this email say?'
                  : 'Additional instructions (optional — e.g. emphasize traffic control follow-ups)'}
              </label>
              <input
                type="text"
                className="input"
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                placeholder={
                  sourceType === 'task'
                    ? 'Summarize meeting decisions, quantities, and follow-up checklist...'
                    : sourceType === 'report'
                    ? 'Summarize today’s construction activities for project distribution...'
                    : 'e.g. Confirm tomorrow’s 11:00 AM meeting with Traffic Dept and request TCP review...'
                }
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleGenerate();
                  }
                }}
              />
            </div>

            <div style={{ width: '130px' }}>
              <label className="label">Tone</label>
              <select
                className="input"
                value={tone}
                onChange={e => setTone(e.target.value as 'direct' | 'formal' | 'brief')}
              >
                <option value="direct">Direct</option>
                <option value="formal">Formal</option>
                <option value="brief">Brief</option>
              </select>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={handleGenerate}
              disabled={isGenerating || (sourceType === 'task' && !selectedTaskId && !prompt.trim()) || (sourceType === 'report' && !selectedReportId && !prompt.trim())}
            >
              {isGenerating ? (
                <>
                  <Loader2 size={16} style={{ animation: 'spin 0.8s linear infinite' }} />
                  Drafting...
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  {subject || body ? 'Regenerate / Refine' : 'Generate Email'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Email Compose Card */}
      <div className="card">
        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
            <Mail size={18} style={{ color: 'var(--color-accent)' }} />
            <h3 style={{ margin: 0, fontSize: '0.95rem' }}>Compose & Connect to Email</h3>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            style={{ fontSize: '0.75rem', padding: '4px 10px' }}
            onClick={() => setShowContactsManager(v => !v)}
          >
            <Users size={14} />
            Contacts ({contacts.length})
          </button>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
          {/* Quick Contact Pills */}
          {contacts.length > 0 && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>Quick To:</span>
              {contacts.map(c => (
                <button
                  key={c.id}
                  type="button"
                  className="btn btn-outline"
                  style={{ fontSize: '0.72rem', padding: '2px 8px' }}
                  onClick={() => appendRecipient(c.email, 'to')}
                  title={`Add ${c.email} to To:`}
                >
                  + {c.name}{c.role ? ` (${c.role})` : ''}
                </button>
              ))}
            </div>
          )}

          {/* Contacts Manager Drawer */}
          {showContactsManager && (
            <div style={{
              padding: 'var(--space-md)',
              background: 'var(--color-bg)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-sm)',
            }}>
              <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>Saved Project Contacts</div>
              <div style={{ display: 'flex', gap: 'var(--space-xs)', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="input"
                  placeholder="Name (e.g. Traffic Dept)"
                  value={newContactName}
                  onChange={e => setNewContactName(e.target.value)}
                  style={{ flex: 1, minWidth: '140px' }}
                />
                <input
                  type="email"
                  className="input"
                  placeholder="Email address"
                  value={newContactEmail}
                  onChange={e => setNewContactEmail(e.target.value)}
                  style={{ flex: 1, minWidth: '180px' }}
                />
                <input
                  type="text"
                  className="input"
                  placeholder="Role / Dept (optional)"
                  value={newContactRole}
                  onChange={e => setNewContactRole(e.target.value)}
                  style={{ width: '140px' }}
                />
                <button type="button" className="btn btn-primary" onClick={handleAddContact}>
                  <UserPlus size={15} /> Add
                </button>
              </div>
              {contacts.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
                  {contacts.map(c => (
                    <div
                      key={c.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '0.8rem',
                        padding: '4px 8px',
                        background: 'var(--color-surface)',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div>
                        <strong>{c.name}</strong> — {c.email}
                        {c.role && <span style={{ color: 'var(--color-text-tertiary)' }}> ({c.role})</span>}
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ fontSize: '0.7rem', padding: '2px 6px' }}
                          onClick={() => appendRecipient(c.email, 'cc')}
                        >
                          + CC
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => handleRemoveContact(c.id)}
                          title="Remove contact"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* To & CC */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-sm)' }}>
            <div>
              <label className="label">To</label>
              <input
                type="text"
                className="input"
                placeholder="recipient@sandiego.gov, pm@ohl.com"
                value={to}
                onChange={e => setTo(e.target.value)}
              />
            </div>
            <div>
              <label className="label">CC</label>
              <input
                type="text"
                className="input"
                placeholder="Optional CC recipients"
                value={cc}
                onChange={e => setCc(e.target.value)}
              />
            </div>
          </div>

          {/* Subject */}
          <div>
            <label className="label">Subject</label>
            <input
              type="text"
              className="input"
              placeholder="Email subject line"
              value={subject}
              onChange={e => setSubject(e.target.value)}
            />
          </div>

          {/* Body */}
          <div>
            <label className="label">Message Body</label>
            <textarea
              className="input"
              rows={compact ? 8 : 12}
              placeholder="Write your email or click 'Generate Email' above..."
              value={body}
              onChange={e => setBody(e.target.value)}
              style={{ fontFamily: 'inherit', lineHeight: 1.6, resize: 'vertical' }}
            />
          </div>

          {/* Launch / Handoff Buttons */}
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--space-sm)',
            paddingTop: 'var(--space-sm)',
            borderTop: '1px solid var(--color-border)',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-xs)' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleOpenDefaultMailApp}
                disabled={!subject.trim() && !body.trim()}
                title="Opens your default phone or desktop mail app (Outlook / Mail) with To, CC, Subject, and Body filled in"
              >
                <Send size={15} /> Open in Mail App
              </button>

              <button
                type="button"
                className="btn btn-outline"
                onClick={handleOpenOutlookDesktopEml}
                disabled={isExportingEml || (!subject.trim() && !body.trim())}
                title="Downloads an unsent .eml draft that opens directly in Windows Outlook Desktop as a live compose window"
              >
                <Download size={15} /> Outlook Desktop (.eml)
              </button>

              <button
                type="button"
                className="btn btn-outline"
                onClick={handleOpenOutlookWeb}
                disabled={!subject.trim() && !body.trim()}
                title="Opens Microsoft 365 Outlook Web compose window"
              >
                <ExternalLink size={15} /> Outlook 365 Web
              </button>

              <button
                type="button"
                className="btn btn-outline"
                onClick={handleOpenGmailWeb}
                disabled={!subject.trim() && !body.trim()}
                title="Opens Gmail Web compose window"
              >
                <ExternalLink size={15} /> Gmail Web
              </button>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-xs)' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={handleCopyEmail}
                disabled={!subject.trim() && !body.trim()}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Copied' : 'Copy'}
              </button>

              <button
                type="button"
                className="btn btn-outline"
                onClick={handleSaveDraft}
                disabled={isSavingDraft || (!subject.trim() && !body.trim())}
              >
                <Save size={15} /> Save Draft
              </button>

              {onClose && (
                <button type="button" className="btn btn-ghost" onClick={onClose}>
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Saved Drafts List */}
      {!compact && drafts.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3 style={{ margin: 0, fontSize: '0.95rem' }}>Saved Email Drafts ({drafts.length})</h3>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xs)' }}>
            {drafts.map(d => (
              <div
                key={d.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: 'var(--space-sm) var(--space-md)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                  background: activeDraftId === d.id ? 'var(--color-accent-light)' : 'var(--color-bg)',
                  cursor: 'pointer',
                }}
                onClick={() => {
                  setActiveDraftId(d.id);
                  setTo(d.to || '');
                  setCc(d.cc || '');
                  setSubject(d.subject || '');
                  setBody(d.body || '');
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.875rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.subject || '(No Subject)'}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                    To: {d.to || '(none)'} • {d.source_type === 'task' ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <CalendarClock size={11} /> Meeting/Task
                      </span>
                    ) : d.source_type === 'report' ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <FileText size={11} /> Daily Report
                      </span>
                    ) : 'Custom'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={e => {
                    e.stopPropagation();
                    handleDeleteDraft(d.id);
                  }}
                  title="Delete draft"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function EmailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const taskId = searchParams.get('taskId') || '';
  const reportId = searchParams.get('reportId') || '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => navigate('/')}
            title="Back to App Dashboard"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h2 style={{ margin: 0 }}>Email Assistant</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
              Draft construction emails from meetings, daily reports, or prompts and open directly in Outlook or Mail
            </p>
          </div>
        </div>
      </div>

      <EmailComposerPanel initialTaskId={taskId} initialReportId={reportId} />
    </div>
  );
}
