/**
 * Daily Reporter V3 — Main Application Command-Center Dashboard (/)
 *
 * Top-level starting dashboard for the entire application.
 * Displays every capability in the app, and each module card can expand in-place
 * to reveal live insights, summaries, and quick interactive tools:
 *   1. Daily Reporting (/reporting → Reporting Dashboard)
 *   2. Tasks, Reminders & 2-Hour AI Meeting Note-Taker (/tasks)
 *   3. Email Assistant & Outlook Connection (/email)
 *   4. Smart PDF Spec & Plan Search (/pdf-search)
 *   5. Field Calculators (/tools)
 *   6. Project Trackers (/trackers)
 *   7. Settings & Project Defaults (/settings)
 */

import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  CheckSquare,
  Square,
  Mail,
  Search,
  Calculator,
  ClipboardList,
  Settings,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Plus,
  Mic,
  Bell,
  Calendar,
  Clock,
  Droplets,
  Shovel,
  ArrowLeftRight,
  Box,
  MessagesSquare,
  CalendarClock,
  History,
  FilePlus,
  Loader2,
  Send,
  BookOpen,
} from 'lucide-react';
import {
  reportApi,
  tasksApi,
  pdfApi,
  emailApi,
  type PdfDocument,
} from '@/lib/api';
import { trackerApi } from '@/lib/trackerApi';
import { settingsApi, type AppSettings } from '@/lib/settingsApi';
import { useAuth } from '@/lib/authContext';
import { localDateString, formatReportDate } from '@/lib/formatters';
import {
  formatTime12h,
  checkDueTasksInApp,
  syncTaskNotifications,
} from '@/lib/notifications';
import { EmailComposerPanel } from '@/pages/EmailPage';
import type {
  TaskItem,
  ExcavationEntry,
  PayItem,
  PunchItem,
  RedlineEntry,
  EmailDraft,
  EmailContact,
} from '@/types';

interface ReportSummaryRow {
  id: string;
  project_name: string;
  report_date: string;
  status: string;
  activity_count: number;
  updated_at: string;
}

type ModuleId =
  | 'reporting'
  | 'tasks'
  | 'email'
  | 'pdf'
  | 'calculators'
  | 'trackers'
  | 'settings';

const GALLONS_PER_CUBIC_FOOT = 7.48052;
const CUBIC_FEET_PER_CUBIC_YARD = 27;

export function AppDashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  // Which cards are expanded in-place (default: tasks & reporting expanded so immediate insights are visible)
  const [expanded, setExpanded] = useState<Record<ModuleId, boolean>>({
    reporting: true,
    tasks: true,
    email: false,
    pdf: false,
    calculators: false,
    trackers: false,
    settings: false,
  });

  // Loaded insight state across modules
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<ReportSummaryRow[]>([]);
  const [totalReports, setTotalReports] = useState(0);
  const [todayReport, setTodayReport] = useState<ReportSummaryRow | null>(null);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [dueAlert, setDueAlert] = useState<{ task: TaskItem; label: string } | null>(null);
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [quickTaskDate, setQuickTaskDate] = useState('');
  const [quickTaskTime, setQuickTaskTime] = useState('');
  const [isAddingTask, setIsAddingTask] = useState(false);

  const [pdfDocs, setPdfDocs] = useState<PdfDocument[]>([]);
  const [quickPdfQuestion, setQuickPdfQuestion] = useState('');
  const [quickPdfAnswer, setQuickPdfAnswer] = useState('');
  const [isAskingPdf, setIsAskingPdf] = useState(false);

  const [excavationList, setExcavationList] = useState<ExcavationEntry[]>([]);
  const [payItems, setPayItems] = useState<PayItem[]>([]);
  const [punchItems, setPunchItems] = useState<PunchItem[]>([]);
  const [redlines, setRedlines] = useState<RedlineEntry[]>([]);

  const [emailDrafts, setEmailDrafts] = useState<EmailDraft[]>([]);
  const [emailContacts, setEmailContacts] = useState<EmailContact[]>([]);

  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [hasGeminiKey, setHasGeminiKey] = useState(false);

  // Quick inline calculator state
  const [calcLen, setCalcLen] = useState('');
  const [calcWid, setCalcWid] = useState('');
  const [calcDep, setCalcDep] = useState('');
  const [pipeDia, setPipeDia] = useState('');
  const [pipeLen, setPipeLen] = useState('');

  useEffect(() => {
    void loadAllInsights();
  }, [user?.active_workspace_id]);

  // Poll every 30s for due task notifications while app is open
  useEffect(() => {
    if (tasks.length === 0) return;
    checkDueTasksInApp(tasks, (task, label) => {
      setDueAlert({ task, label });
    });
    const timer = window.setInterval(() => {
      checkDueTasksInApp(tasks, (task, label) => {
        setDueAlert({ task, label });
      });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [tasks]);

  async function loadAllInsights() {
    setLoading(true);
    try {
      const today = localDateString();
      const [
        repData,
        taskData,
        pdfData,
        excData,
        payData,
        punchData,
        redData,
        draftData,
        contactData,
        settingsData,
        keyData,
      ] = await Promise.all([
        reportApi.list({ limit: 50 }).catch(() => ({ reports: [], total: 0 })),
        tasksApi.list().catch(() => ({ tasks: [], count: 0 })),
        pdfApi.list().catch(() => ({ documents: [] })),
        trackerApi.listExcavation().catch(() => ({ entries: [] })),
        trackerApi.listPayItems().catch(() => ({ items: [] })),
        trackerApi.listPunchList().catch(() => ({ items: [] })),
        trackerApi.listRedlines().catch(() => ({ entries: [] })),
        emailApi.listDrafts().catch(() => ({ drafts: [], count: 0 })),
        emailApi.listContacts().catch(() => ({ contacts: [] })),
        settingsApi.get().catch(() => null),
        settingsApi.getKeyStatus().catch(() => ({ has_key: false })),
      ]);

      const repList: ReportSummaryRow[] = repData.reports || [];
      setReports(repList);
      setTotalReports(repData.total || repList.length);
      setTodayReport(repList.find(r => r.report_date === today) || null);

      const tList = taskData.tasks || [];
      setTasks(tList);
      syncTaskNotifications(tList).catch(() => {});

      setPdfDocs(Array.isArray(pdfData?.documents) ? pdfData.documents : []);
      setExcavationList(Array.isArray(excData) ? excData : Array.isArray(excData?.entries) ? excData.entries : []);
      setPayItems(Array.isArray(payData) ? payData : Array.isArray(payData?.items) ? payData.items : []);
      setPunchItems(Array.isArray(punchData) ? punchData : Array.isArray(punchData?.items) ? punchData.items : []);
      setRedlines(Array.isArray(redData) ? redData : Array.isArray(redData?.entries) ? redData.entries : []);
      setEmailDrafts(draftData.drafts || []);
      setEmailContacts(contactData.contacts || []);
      setAppSettings(settingsData);
      setHasGeminiKey(Boolean(keyData?.has_key));
    } catch (err) {
      console.error('[AppDashboard] Error loading insights:', err);
    } finally {
      setLoading(false);
    }
  }

  function toggleExpand(id: ModuleId) {
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }));
  }

  function expandAll(open: boolean) {
    setExpanded({
      reporting: open,
      tasks: open,
      email: open,
      pdf: open,
      calculators: open,
      trackers: open,
      settings: open,
    });
  }

  // ── Quick Task Handlers on Dashboard ────────────────────────────────────────

  async function handleQuickAddTask(e: React.FormEvent) {
    e.preventDefault();
    if (!quickTaskTitle.trim()) return;
    setIsAddingTask(true);
    try {
      const created = await tasksApi.create({
        title: quickTaskTitle.trim(),
        category: 'meeting',
        scheduled_date: quickTaskDate,
        scheduled_time: quickTaskTime,
        notify_enabled: true,
        notify_minutes_before: 15,
      });
      const next = [created, ...tasks];
      setTasks(next);
      syncTaskNotifications(next).catch(() => {});
      setQuickTaskTitle('');
      setQuickTaskDate('');
      setQuickTaskTime('');
    } catch (err) {
      console.error('[AppDashboard] Quick add task failed:', err);
    } finally {
      setIsAddingTask(false);
    }
  }

  async function handleToggleTask(task: TaskItem) {
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    try {
      const updated = await tasksApi.update(task.id, { status: nextStatus });
      const next = tasks.map(t => (t.id === updated.id ? updated : t));
      setTasks(next);
      syncTaskNotifications(next).catch(() => {});
    } catch (err) {
      console.error('[AppDashboard] Toggle task failed:', err);
    }
  }

  // ── Quick PDF Ask Handler on Dashboard ──────────────────────────────────────

  async function handleQuickPdfAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!quickPdfQuestion.trim() || pdfDocs.length === 0) return;
    setIsAskingPdf(true);
    setQuickPdfAnswer('');
    try {
      const res = await pdfApi.ask(
        quickPdfQuestion.trim(),
        pdfDocs.map(d => d.id),
      );
      setQuickPdfAnswer(res.answer || 'No answer returned.');
    } catch (err) {
      console.error('[AppDashboard] Quick PDF search error:', err);
      setQuickPdfAnswer('Failed to search PDF documents. Check your connection.');
    } finally {
      setIsAskingPdf(false);
    }
  }

  // ── Derived Metrics ─────────────────────────────────────────────────────────

  const todayStr = localDateString();
  const activeTasks = tasks.filter(t => t.status !== 'completed');
  const todayTasks = activeTasks.filter(t => t.scheduled_date === todayStr);
  const openFollowUps = tasks.flatMap(t =>
    (t.checklist || [])
      .filter(c => !c.completed)
      .map(c => ({ ...c, taskTitle: t.title, taskId: t.id })),
  );

  const openPunchCount = Array.isArray(punchItems)
    ? punchItems.filter(p => p.status !== 'closed').length
    : 0;
  const pendingRedlineCount = Array.isArray(redlines)
    ? redlines.filter(r => r.status === 'pending').length
    : 0;

  // Quick inline calculator math
  const excCY =
    parseFloat(calcLen) > 0 && parseFloat(calcWid) > 0 && parseFloat(calcDep) > 0
      ? (parseFloat(calcLen) * parseFloat(calcWid) * parseFloat(calcDep)) / CUBIC_FEET_PER_CUBIC_YARD
      : 0;
  const pipeRadiusFt = parseFloat(pipeDia) > 0 ? parseFloat(pipeDia) / 24 : 0;
  const pipeGal =
    pipeRadiusFt > 0 && parseFloat(pipeLen) > 0
      ? Math.PI * pipeRadiusFt * pipeRadiusFt * parseFloat(pipeLen) * GALLONS_PER_CUBIC_FOOT
      : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
        <div>
          <h1 style={{ margin: 0 }}>RE Command Center</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
            {formatReportDate(todayStr)} • Expand any module below for live insights or click to open
          </p>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-xs)', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ fontSize: '0.75rem', padding: '5px 10px' }}
            onClick={() => navigate('/guide')}
          >
            <BookOpen size={14} /> App Map & Guide
          </button>
          <button
            type="button"
            className="btn btn-outline"
            style={{ fontSize: '0.75rem', padding: '5px 10px' }}
            onClick={() => expandAll(true)}
          >
            Expand All
          </button>
          <button
            type="button"
            className="btn btn-outline"
            style={{ fontSize: '0.75rem', padding: '5px 10px' }}
            onClick={() => expandAll(false)}
          >
            Collapse All
          </button>
        </div>
      </div>

      {/* Live Due Reminder Alert Banner */}
      {dueAlert && (
        <div
          className="card"
          style={{
            borderLeft: '4px solid var(--color-danger)',
            background: 'var(--color-danger-light)',
          }}
        >
          <div className="card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
              <Bell size={20} style={{ color: 'var(--color-danger)' }} />
              <div>
                <div style={{ fontWeight: 700, color: 'var(--color-danger)' }}>
                  Reminder: {dueAlert.task.title}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                  {dueAlert.label} — Ready to take notes or record up to 2 hours of meeting audio
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-xs)' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/tasks?id=${dueAlert.task.id}`)}
              >
                <Mic size={15} /> Open & Record Meeting
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDueAlert(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 1: DAILY REPORTING (Opens /reporting -> Current Report Dashboard)
         ===================================================================== */}
      <div
        className="card"
        style={{
          borderLeft: `4px solid ${todayReport ? 'var(--color-success)' : 'var(--color-accent)'}`,
        }}
      >
        <div
          className="card-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-sm)',
            cursor: 'pointer',
          }}
          onClick={() => toggleExpand('reporting')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flex: 1, minWidth: '220px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-accent-light)',
              color: 'var(--color-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <FileText size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Daily Reporting</h2>
                <span className={`badge ${todayReport ? 'badge-submitted' : 'badge-draft'}`} style={{ fontSize: '0.7rem' }}>
                  {todayReport
                    ? `Today Started (${todayReport.activity_count} ${todayReport.activity_count === 1 ? 'activity' : 'activities'})`
                    : 'Today Not Started'}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                  • {totalReports} total reports
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                Daily field reports, Talk It Through interview, timesheet scan, dispatches, schedules & backfill
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              onClick={e => {
                e.stopPropagation();
                navigate('/reporting');
              }}
            >
              Open Reporting Dashboard <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={e => {
                e.stopPropagation();
                toggleExpand('reporting');
              }}
              aria-label="Toggle Daily Reporting insights"
            >
              {expanded.reporting ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {expanded.reporting && (
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', background: 'var(--color-bg)' }}>
            {/* Quick Reporting Launch Bar */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 'var(--space-sm)' }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ justifyContent: 'flex-start', padding: '10px 14px' }}
                onClick={() => navigate(todayReport ? `/report/${todayReport.id}` : '/report/new')}
              >
                <FilePlus size={16} />
                {todayReport ? "Resume Today's Report" : "Start Today's Report"}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ justifyContent: 'flex-start', padding: '10px 14px', background: 'var(--color-surface)' }}
                onClick={() => navigate('/report/talk')}
              >
                <MessagesSquare size={16} /> Talk It Through
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ justifyContent: 'flex-start', padding: '10px 14px', background: 'var(--color-surface)' }}
                onClick={() => navigate('/backfill')}
              >
                <CalendarClock size={16} /> Backfill Reports
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ justifyContent: 'flex-start', padding: '10px 14px', background: 'var(--color-surface)' }}
                onClick={() => navigate('/history')}
              >
                <History size={16} /> Report History ({totalReports})
              </button>
            </div>

            {/* Recent Reports Insight Table */}
            {reports.length > 0 && (
              <div style={{
                background: 'var(--color-surface)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                padding: 'var(--space-sm) var(--space-md)',
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  Recent Daily Reports
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '260px', overflowY: 'auto' }}>
                  {reports.map(r => (
                    <div
                      key={r.id}
                      onClick={() => navigate(`/report/${r.id}`)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 8px',
                        borderRadius: 'var(--radius-sm)',
                        cursor: 'pointer',
                        fontSize: '0.825rem',
                        borderBottom: '1px solid var(--color-border)',
                      }}
                    >
                      <div>
                        <span className="mono" style={{ fontWeight: 600 }}>{r.report_date || 'No date'}</span>
                        {' — '}
                        <span>{r.project_name || 'Untitled'}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                          {r.activity_count} {r.activity_count === 1 ? 'activity' : 'activities'}
                        </span>
                        <span className={`badge badge-${r.status === 'submitted' ? 'submitted' : 'draft'}`} style={{ fontSize: '0.68rem' }}>
                          {r.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* =====================================================================
          MODULE 2: TASKS, TO-DO, PHONE REMINDERS & 2-HOUR AI MEETING NOTE-TAKER
         ===================================================================== */}
      <div
        className="card"
        style={{
          borderLeft: '4px solid var(--color-warning)',
        }}
      >
        <div
          className="card-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-sm)',
            cursor: 'pointer',
          }}
          onClick={() => toggleExpand('tasks')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flex: 1, minWidth: '220px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-warning-light)',
              color: 'var(--color-warning)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <CheckSquare size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>
                  Tasks, Reminders & AI Meeting Note-Taker
                </h2>
                <span className="badge badge-draft" style={{ fontSize: '0.7rem' }}>
                  {activeTasks.length} Active
                </span>
                {todayTasks.length > 0 && (
                  <span className="badge badge-submitted" style={{ fontSize: '0.7rem' }}>
                    {todayTasks.length} Today
                  </span>
                )}
                {openFollowUps.length > 0 && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                    • {openFollowUps.length} open follow-up{openFollowUps.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                Phone notifications at scheduled times, manual notes, 2-hour audio recording & automatic daily report activity creation
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              onClick={e => {
                e.stopPropagation();
                navigate('/tasks');
              }}
            >
              Open Tasks & Meetings <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={e => {
                e.stopPropagation();
                toggleExpand('tasks');
              }}
              aria-label="Toggle Tasks insights"
            >
              {expanded.tasks ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {expanded.tasks && (
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', background: 'var(--color-bg)' }}>
            {/* Inline Quick-Add Scheduled Task / Meeting */}
            <form
              onSubmit={handleQuickAddTask}
              style={{
                display: 'flex',
                gap: 'var(--space-xs)',
                flexWrap: 'wrap',
                background: 'var(--color-surface)',
                padding: 'var(--space-sm)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
              }}
            >
              <input
                type="text"
                className="input"
                placeholder='Quick add: e.g. "Meeting with traffic department tomorrow at 11:00AM"'
                value={quickTaskTitle}
                onChange={e => setQuickTaskTitle(e.target.value)}
                style={{ flex: 1, minWidth: '220px', fontSize: '0.85rem' }}
              />
              <input
                type="date"
                className="input"
                value={quickTaskDate}
                onChange={e => setQuickTaskDate(e.target.value)}
                style={{ width: '140px', fontSize: '0.8rem' }}
              />
              <input
                type="time"
                className="input"
                value={quickTaskTime}
                onChange={e => setQuickTaskTime(e.target.value)}
                style={{ width: '120px', fontSize: '0.8rem' }}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isAddingTask || !quickTaskTitle.trim()}
                style={{ fontSize: '0.8rem' }}
              >
                <Plus size={15} /> {isAddingTask ? 'Adding...' : 'Schedule'}
              </button>
            </form>

            {/* Active Scheduled Meetings & Tasks List */}
            {activeTasks.length === 0 ? (
              <div style={{
                padding: 'var(--space-md)',
                textAlign: 'center',
                background: 'var(--color-surface)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-tertiary)',
                fontSize: '0.85rem',
              }}>
                No active tasks or scheduled meetings. Add one above to set a phone reminder or record a meeting.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '320px', overflowY: 'auto' }}>
                {activeTasks.map(task => (
                  <div
                    key={task.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 'var(--space-sm)',
                      padding: '8px 12px',
                      background: 'var(--color-surface)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                      cursor: 'pointer',
                    }}
                    onClick={() => navigate(`/tasks?id=${task.id}`)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '200px' }}>
                      <button
                        type="button"
                        className="btn-icon"
                        onClick={e => {
                          e.stopPropagation();
                          handleToggleTask(task);
                        }}
                      >
                        <Square size={17} />
                      </button>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{task.title}</div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '0.74rem', color: 'var(--color-text-tertiary)' }}>
                          {task.scheduled_date && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              <Calendar size={11} /> {task.scheduled_date}
                            </span>
                          )}
                          {task.scheduled_time && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: 'var(--color-accent)', fontWeight: 600 }}>
                              <Clock size={11} /> {formatTime12h(task.scheduled_time)}
                            </span>
                          )}
                          {task.report_activity?.sent_to_report_date && (
                            <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>
                              ✓ Sent to {task.report_activity.sent_to_report_date} Report
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                      onClick={e => {
                        e.stopPropagation();
                        navigate(`/tasks?id=${task.id}`);
                      }}
                    >
                      <Mic size={13} /> Notes / Record
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Open Follow-Up Checklist Items Insight */}
            {openFollowUps.length > 0 && (
              <div style={{
                padding: 'var(--space-sm) var(--space-md)',
                background: 'var(--color-surface)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
                  Open Meeting Follow-Up Items ({openFollowUps.length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '240px', overflowY: 'auto' }}>
                  {openFollowUps.map(item => (
                    <div
                      key={item.id}
                      onClick={() => navigate(`/tasks?id=${item.taskId}`)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '0.8rem',
                        padding: '4px 6px',
                        cursor: 'pointer',
                      }}
                    >
                      <span>• {item.text}</span>
                      <span style={{ fontSize: '0.72rem', color: 'var(--color-text-tertiary)' }}>
                        {item.taskTitle}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* =====================================================================
          MODULE 3: EMAIL ASSISTANT & OUTLOOK CONNECTION (/email)
         ===================================================================== */}
      <div className="card" style={{ borderLeft: '4px solid var(--color-accent)' }}>
        <div
          className="card-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-sm)',
            cursor: 'pointer',
          }}
          onClick={() => toggleExpand('email')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flex: 1, minWidth: '220px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-accent-light)',
              color: 'var(--color-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <Mail size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Email Assistant & Outlook Connection</h2>
                <span className="badge badge-draft" style={{ fontSize: '0.7rem' }}>
                  {emailDrafts.length} Saved Draft{emailDrafts.length === 1 ? '' : 's'}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                  • {emailContacts.length} contact{emailContacts.length === 1 ? '' : 's'}
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                Generate emails from meetings, daily reports, or prompts and open directly in Outlook Desktop, Outlook 365 Web, or Phone Mail
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              onClick={e => {
                e.stopPropagation();
                navigate('/email');
              }}
            >
              Open Email Page <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={e => {
                e.stopPropagation();
                toggleExpand('email');
              }}
              aria-label="Toggle Email Assistant"
            >
              {expanded.email ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {expanded.email && (
          <div className="card-body" style={{ background: 'var(--color-bg)' }}>
            <EmailComposerPanel compact />
          </div>
        )}
      </div>

      {/* =====================================================================
          MODULE 4: SMART PDF SPEC & DRAWING SEARCH (/pdf-search)
         ===================================================================== */}
      <div className="card" style={{ borderLeft: '4px solid var(--color-success)' }}>
        <div
          className="card-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-sm)',
            cursor: 'pointer',
          }}
          onClick={() => toggleExpand('pdf')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flex: 1, minWidth: '220px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-success-light)',
              color: 'var(--color-success)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <Search size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Smart PDF Spec & Drawing Search</h2>
                <span className="badge badge-submitted" style={{ fontSize: '0.7rem' }}>
                  {pdfDocs.length} PDF{pdfDocs.length === 1 ? '' : 's'} Indexed
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                Ask AI questions across uploaded spec books, plans, and submittals
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              onClick={e => {
                e.stopPropagation();
                navigate('/pdf-search');
              }}
            >
              Open PDF Search <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={e => {
                e.stopPropagation();
                toggleExpand('pdf');
              }}
              aria-label="Toggle PDF Search insights"
            >
              {expanded.pdf ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {expanded.pdf && (
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', background: 'var(--color-bg)' }}>
            {pdfDocs.length === 0 ? (
              <div style={{
                padding: 'var(--space-md)',
                background: 'var(--color-surface)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 'var(--space-sm)',
              }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                  No spec or drawing PDFs uploaded yet. Upload PDFs to ask questions with AI.
                </span>
                <button type="button" className="btn btn-primary" onClick={() => navigate('/pdf-search')}>
                  Upload PDFs
                </button>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {pdfDocs.map(doc => (
                    <span
                      key={doc.id}
                      style={{
                        fontSize: '0.75rem',
                        padding: '4px 10px',
                        background: 'var(--color-surface)',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-full)',
                      }}
                    >
                      {doc.filename} ({doc.page_count}p)
                    </span>
                  ))}
                </div>

                <form onSubmit={handleQuickPdfAsk} style={{ display: 'flex', gap: 'var(--space-xs)' }}>
                  <input
                    type="text"
                    className="input"
                    placeholder="Ask a question across your uploaded PDFs (e.g. compaction requirements, bedding spec)..."
                    value={quickPdfQuestion}
                    onChange={e => setQuickPdfQuestion(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button type="submit" className="btn btn-primary" disabled={isAskingPdf || !quickPdfQuestion.trim()}>
                    {isAskingPdf ? <Loader2 size={16} style={{ animation: 'spin 0.8s linear infinite' }} /> : <Send size={16} />}
                    Ask AI
                  </button>
                </form>

                {quickPdfAnswer && (
                  <div style={{
                    padding: 'var(--space-md)',
                    background: 'var(--color-surface)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                    fontSize: '0.85rem',
                    lineHeight: 1.6,
                    whiteSpace: 'pre-wrap',
                  }}>
                    {quickPdfAnswer}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* =====================================================================
          MODULE 5: FIELD CALCULATORS (/tools)
         ===================================================================== */}
      <div className="card" style={{ borderLeft: '4px solid var(--color-accent)' }}>
        <div
          className="card-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-sm)',
            cursor: 'pointer',
          }}
          onClick={() => toggleExpand('calculators')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flex: 1, minWidth: '220px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-accent-light)',
              color: 'var(--color-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <Calculator size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Field Calculators</h2>
                <span className="badge badge-draft" style={{ fontSize: '0.7rem' }}>
                  4 Calculators
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                Pipe Water Volume, Excavation CY, Concrete Yards/Bags & Field Unit Converter
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              onClick={e => {
                e.stopPropagation();
                navigate('/tools');
              }}
            >
              Open Calculators <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={e => {
                e.stopPropagation();
                toggleExpand('calculators');
              }}
              aria-label="Toggle Calculators"
            >
              {expanded.calculators ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {expanded.calculators && (
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', background: 'var(--color-bg)' }}>
            {/* Direct Calculator Links */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 'var(--space-sm)' }}>
              <button
                type="button"
                className="btn btn-outline"
                style={{ justifyContent: 'flex-start', background: 'var(--color-surface)', padding: '10px 14px' }}
                onClick={() => navigate('/tools?tab=pipe')}
              >
                <Droplets size={16} style={{ color: 'var(--color-accent)' }} /> Pipe Water Volume
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ justifyContent: 'flex-start', background: 'var(--color-surface)', padding: '10px 14px' }}
                onClick={() => navigate('/tools?tab=excavation')}
              >
                <Shovel size={16} style={{ color: 'var(--color-accent)' }} /> Excavation CY
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ justifyContent: 'flex-start', background: 'var(--color-surface)', padding: '10px 14px' }}
                onClick={() => navigate('/tools?tab=concrete')}
              >
                <Box size={16} style={{ color: 'var(--color-accent)' }} /> Concrete Calculator
              </button>
              <button
                type="button"
                className="btn btn-outline"
                style={{ justifyContent: 'flex-start', background: 'var(--color-surface)', padding: '10px 14px' }}
                onClick={() => navigate('/tools?tab=converter')}
              >
                <ArrowLeftRight size={16} style={{ color: 'var(--color-accent)' }} /> Unit Converter
              </button>
            </div>

            {/* Instant Mini Calculators right on Dashboard */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 'var(--space-sm)' }}>
              <div style={{ padding: 'var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.825rem', marginBottom: '8px' }}>
                  Quick Trench / Excavation Volume (ft → CY)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                  <input type="number" className="input" placeholder="Length (ft)" value={calcLen} onChange={e => setCalcLen(e.target.value)} />
                  <input type="number" className="input" placeholder="Width (ft)" value={calcWid} onChange={e => setCalcWid(e.target.value)} />
                  <input type="number" className="input" placeholder="Depth (ft)" value={calcDep} onChange={e => setCalcDep(e.target.value)} />
                </div>
                {excCY > 0 && (
                  <div style={{ marginTop: '8px', fontWeight: 700, color: 'var(--color-accent)', fontSize: '0.9rem' }}>
                    = {excCY.toFixed(2)} CY ({(excCY * CUBIC_FEET_PER_CUBIC_YARD).toFixed(1)} CF)
                  </div>
                )}
              </div>

              <div style={{ padding: 'var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                <div style={{ fontWeight: 700, fontSize: '0.825rem', marginBottom: '8px' }}>
                  Quick Pipe Water Volume (in × LF → Gal)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  <input type="number" className="input" placeholder="Pipe Dia (in)" value={pipeDia} onChange={e => setPipeDia(e.target.value)} />
                  <input type="number" className="input" placeholder="Length (LF)" value={pipeLen} onChange={e => setPipeLen(e.target.value)} />
                </div>
                {pipeGal > 0 && (
                  <div style={{ marginTop: '8px', fontWeight: 700, color: 'var(--color-accent)', fontSize: '0.9rem' }}>
                    = {pipeGal.toFixed(1)} Gallons
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =====================================================================
          MODULE 6: PROJECT TRACKERS (/trackers)
         ===================================================================== */}
      <div className="card" style={{ borderLeft: '4px solid var(--color-warning)' }}>
        <div
          className="card-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-sm)',
            cursor: 'pointer',
          }}
          onClick={() => toggleExpand('trackers')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flex: 1, minWidth: '220px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-warning-light)',
              color: 'var(--color-warning)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <ClipboardList size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Project Trackers</h2>
                <span className="badge badge-draft" style={{ fontSize: '0.7rem' }}>
                  {openPunchCount} Open Punch • {pendingRedlineCount} Pending Redlines
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                Track Excavation logs, Contract Pay Items, Punch List items, and As-Built Redlines
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              onClick={e => {
                e.stopPropagation();
                navigate('/trackers');
              }}
            >
              Open Trackers <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={e => {
                e.stopPropagation();
                toggleExpand('trackers');
              }}
              aria-label="Toggle Trackers insights"
            >
              {expanded.trackers ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {expanded.trackers && (
          <div className="card-body" style={{ background: 'var(--color-bg)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-sm)' }}>
              <div
                onClick={() => navigate('/trackers')}
                style={{ padding: 'var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', cursor: 'pointer' }}
              >
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>Excavation Entries</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '4px' }}>
                  {Array.isArray(excavationList) ? excavationList.length : 0}
                </div>
              </div>
              <div
                onClick={() => navigate('/trackers')}
                style={{ padding: 'var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', cursor: 'pointer' }}
              >
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>Pay Items Tracked</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '4px' }}>
                  {Array.isArray(payItems) ? payItems.length : 0}
                </div>
              </div>
              <div
                onClick={() => navigate('/trackers')}
                style={{ padding: 'var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', cursor: 'pointer' }}
              >
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>Open Punch List Items</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '4px', color: openPunchCount > 0 ? 'var(--color-warning)' : undefined }}>
                  {openPunchCount}
                </div>
              </div>
              <div
                onClick={() => navigate('/trackers')}
                style={{ padding: 'var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', cursor: 'pointer' }}
              >
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>Pending Redlines</div>
                <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '4px' }}>
                  {pendingRedlineCount}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =====================================================================
          MODULE 7: PROJECT SETTINGS & ACCOUNT (/settings)
         ===================================================================== */}
      <div className="card">
        <div
          className="card-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-sm)',
            cursor: 'pointer',
          }}
          onClick={() => toggleExpand('settings')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flex: 1, minWidth: '220px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--color-bg)',
              color: 'var(--color-text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              border: '1px solid var(--color-border)',
            }}>
              <Settings size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Settings, Vocabulary & Resource Codes</h2>
                <span className={`badge ${hasGeminiKey ? 'badge-submitted' : 'badge-draft'}`} style={{ fontSize: '0.7rem' }}>
                  {hasGeminiKey ? 'AI Connected' : 'Server AI Key'}
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                Default project ({appSettings?.default_project || 'Morena Conveyance North'}), companies, vocabulary & templates
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            <button
              type="button"
              className="btn btn-outline"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              onClick={e => {
                e.stopPropagation();
                navigate('/settings');
              }}
            >
              Open Settings <ArrowRight size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={e => {
                e.stopPropagation();
                toggleExpand('settings');
              }}
              aria-label="Toggle Settings insights"
            >
              {expanded.settings ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {expanded.settings && appSettings && (
          <div className="card-body" style={{ background: 'var(--color-bg)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-sm)', fontSize: '0.825rem' }}>
              <div style={{ padding: 'var(--space-sm) var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                <div style={{ color: 'var(--color-text-tertiary)', fontSize: '0.74rem' }}>Default Project</div>
                <div style={{ fontWeight: 600, marginTop: '2px' }}>{appSettings.default_project || 'Not set'}</div>
              </div>
              <div style={{ padding: 'var(--space-sm) var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                <div style={{ color: 'var(--color-text-tertiary)', fontSize: '0.74rem' }}>Resident Engineer / Inspector</div>
                <div style={{ fontWeight: 600, marginTop: '2px' }}>
                  {appSettings.default_resident_engineer || appSettings.default_inspector_name || 'Not set'}
                </div>
              </div>
              <div style={{ padding: 'var(--space-sm) var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                <div style={{ color: 'var(--color-text-tertiary)', fontSize: '0.74rem' }}>Default Shift Hours</div>
                <div style={{ fontWeight: 600, marginTop: '2px' }}>
                  {appSettings.default_start_time || '7:00 AM'} – {appSettings.default_stop_time || '3:30 PM'}
                </div>
              </div>
              <div style={{ padding: 'var(--space-sm) var(--space-md)', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                <div style={{ color: 'var(--color-text-tertiary)', fontSize: '0.74rem' }}>Protected Vocabulary Terms</div>
                <div style={{ fontWeight: 600, marginTop: '2px' }}>
                  {appSettings.vocabulary?.protected_terms?.length || 0} terms
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {loading && (
        <div style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--color-text-tertiary)' }}>
          Refreshing live module insights...
        </div>
      )}
    </div>
  );
}
