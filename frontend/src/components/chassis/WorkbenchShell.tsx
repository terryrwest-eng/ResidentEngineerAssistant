/**
 * Daily Reporter V3 — Dieter Rams / Braun Industrial Three-Pane Workbench Shell
 *
 * Topology:
 *   1. Left Anodized Chassis Rail (256px desktop):
 *      - Engraved Model DR-03 nameplate
 *      - Multi-Project Workspace Switcher + [+ NEW], [TEAM], [JOIN] controls
 *      - Numbered instrument navigation (01 COMMAND .. 12 OPERATORS)
 *      - Server Link LED, Gemini AI Key LED, Physical DAY/NIGHT chassis rocker, Operator card
 *   2. Center Instrument Stage:
 *      - Sticky stage bar with active module index, contract/prime badge, Defaults Wizard launcher
 *      - Generous workbench canvas
 *   3. Right Live Telemetry & Spec Inspector (296px desktop, collapsible):
 *      - On `/report/*`: Live Crew Headcount, Total Labor Hours, Equipment Units, Activities,
 *        Cloud Photos count, RE vs Contractor shift readout, Word Export trigger
 *      - Elsewhere: Active Workspace Spec Plate (Contract #, Prime, Format, RE & Crew Shifts,
 *        Filename Rule, Local Save Folder, Chrome Extension Pairing LED) + Quick Triggers
 *   4. Field Phone (< 1024px):
 *      - Compact anodized top bar with Workspace Switcher + Night toggle + Server LED
 *      - Gloved-hand 5-slot bottom instrument dock
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  FileText,
  Plus,
  Clock,
  ScanLine,
  FolderArchive,
  CheckSquare,
  Mail,
  Wrench,
  Puzzle,
  Settings,
  Users,
  KeyRound,
  Sliders,
  Download,
  LogOut,
  PanelRightClose,
  PanelRightOpen,
  UserPlus,
  LogIn,
  BookOpen,
} from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import { type WorkspaceSummary } from '@/lib/authClient';
import { workspaceApi, photosApi } from '@/lib/workspaceClient';
import { settingsApi, type AppSettings, type GeminiKeyStatus } from '@/lib/settingsApi';
import { healthApi, reportApi } from '@/lib/api';
import { getThemeMode, onThemeChange, setThemeMode, type ResolvedTheme } from '@/lib/theme';
import { useReportStore } from '@/stores/reportStore';
import { WorkspaceSetupWizard } from '@/components/workspace/WorkspaceSetupWizard';
import { WorkspaceMembersDialog } from '@/components/workspace/WorkspaceMembersDialog';
import { GeminiKeyGuideModal } from '@/components/settings/GeminiKeyGuideModal';

interface WorkbenchShellProps {
  children: React.ReactNode;
}

export function WorkbenchShell({ children }: WorkbenchShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, refreshUser, signOut } = useAuth();
  const { report, isDirty, isSaving, isSaved, closeReport, saveReport } = useReportStore();

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeSettings, setActiveSettings] = useState<AppSettings | null>(null);
  const [keyStatus, setKeyStatus] = useState<GeminiKeyStatus | null>(null);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);
  const [extPaired, setExtPaired] = useState(false);
  const [reportPhotoCount, setReportPhotoCount] = useState(0);

  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => {
    const mode = getThemeMode();
    if (mode === 'dark') return 'dark';
    if (mode === 'light') return 'light';
    return typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : 'light';
  });

  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<'onboarding' | 'create'>('onboarding');
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [teamModalTab, setTeamModalTab] = useState<'team' | 'join'>('team');
  const [keyGuideOpen, setKeyGuideOpen] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);

  const loadWorkspaceContext = useCallback(async () => {
    try {
      const [wsRes, cfg, gem] = await Promise.all([
        workspaceApi.list(),
        settingsApi.get(),
        settingsApi.getKeyStatus(),
      ]);
      setWorkspaces(wsRes.workspaces || []);
      setActiveSettings(cfg);
      setKeyStatus(gem);

      // Auto-launch Defaults Setup Wizard on brand-new accounts that haven't completed onboarding
      if (user && user.onboarding_completed === false) {
        setWizardMode('onboarding');
        setWizardOpen(true);
      } else if (gem.required && !gem.has_key) {
        setKeyGuideOpen(true);
      }
    } catch (err) {
      console.warn('[WorkbenchShell] Failed to refresh workspace context:', err);
    }
  }, [user]);

  useEffect(() => {
    void loadWorkspaceContext();
  }, [loadWorkspaceContext, user?.active_workspace_id]);

  // Allow SettingsPage or other screens to open the Defaults Wizard or Key Guide via custom DOM events
  useEffect(() => {
    function handleOpenWizard(e: Event) {
      const detail = (e as CustomEvent<{ mode?: 'onboarding' | 'create' }>).detail;
      setWizardMode(detail?.mode === 'create' ? 'create' : 'onboarding');
      setWizardOpen(true);
    }
    function handleOpenKeyGuide() {
      setKeyGuideOpen(true);
    }
    function handleOpenTeam(e: Event) {
      const detail = (e as CustomEvent<{ tab?: 'team' | 'join' }>).detail;
      setTeamModalTab(detail?.tab === 'join' ? 'join' : 'team');
      setTeamModalOpen(true);
    }
    function handleSettingsSaved() {
      void loadWorkspaceContext();
    }

    window.addEventListener('dr:open-defaults-wizard', handleOpenWizard);
    window.addEventListener('dr:open-key-guide', handleOpenKeyGuide);
    window.addEventListener('dr:open-team-modal', handleOpenTeam);
    window.addEventListener('dr:settings-updated', handleSettingsSaved);
    return () => {
      window.removeEventListener('dr:open-defaults-wizard', handleOpenWizard);
      window.removeEventListener('dr:open-key-guide', handleOpenKeyGuide);
      window.removeEventListener('dr:open-team-modal', handleOpenTeam);
      window.removeEventListener('dr:settings-updated', handleSettingsSaved);
    };
  }, [loadWorkspaceContext]);

  // Theme listener
  useEffect(() => {
    return onThemeChange((_mode, resolved) => setResolvedTheme(resolved));
  }, []);

  // Health & Extension Pairing Poll
  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        await healthApi.check();
        if (active) setServerOnline(true);
      } catch {
        if (active) setServerOnline(false);
      }
      try {
        window.postMessage({ type: 'PMWEB_EXT_PING' }, window.location.origin);
      } catch {
        /* ignore */
      }
    };
    function onExtMsg(e: MessageEvent) {
      if (e.source !== window || !e.data) return;
      if (e.data.type === 'PMWEB_EXT_STATUS') {
        setExtPaired(Boolean(e.data.paired));
      }
    }
    window.addEventListener('message', onExtMsg);
    void check();
    const timer = setInterval(check, 30000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('message', onExtMsg);
    };
  }, []);

  const isOnReportEditor =
    location.pathname === '/report/new' ||
    (location.pathname.startsWith('/report/') && location.pathname !== '/report/talk');

  // Track cloud photo count when editing a report
  useEffect(() => {
    const rDate = report?.general?.report_date;
    if (!isOnReportEditor || !rDate || !/^\d{4}-\d{2}-\d{2}$/.test(rDate)) {
      setReportPhotoCount(0);
      return;
    }
    photosApi
      .list(rDate)
      .then((res) => setReportPhotoCount(res.count || 0))
      .catch(() => setReportPhotoCount(0));
  }, [isOnReportEditor, report?.general?.report_date]);

  const activeWorkspace = useMemo(() => {
    const activeId = user?.active_workspace_id;
    return (
      workspaces.find((w) => w.id === activeId) ||
      user?.active_workspace ||
      workspaces[0] ||
      null
    );
  }, [workspaces, user]);

  // Live report telemetry calculations
  const telemetry = useMemo(() => {
    if (!report) {
      return { headcount: 0, laborHours: 0, equipUnits: 0, activities: 0 };
    }
    let headcount = 0;
    let laborHours = 0;
    let equipUnits = 0;
    for (const act of report.activities || []) {
      for (const mp of [...(act.manpower || []), ...(act.extra_work_manpower || []), ...(act.consultant_manpower || [])]) {
        const q = Number(mp.qty) || 0;
        const h = Number(mp.hours) || 0;
        if (mp.trade?.trim() || mp.name?.trim()) {
          headcount += q;
          laborHours += q * h;
        }
      }
      for (const eq of [...(act.equipment || []), ...(act.extra_work_equipment || [])]) {
        const q = Number(eq.qty) || 0;
        if (eq.name?.trim() || eq.description?.trim()) {
          equipUnits += q;
        }
      }
    }
    return {
      headcount,
      laborHours: Math.round(laborHours * 100) / 100,
      equipUnits,
      activities: (report.activities || []).length,
    };
  }, [report]);

  async function handleSwitchWorkspace(nextWorkspaceId: string) {
    if (!nextWorkspaceId || nextWorkspaceId === activeWorkspace?.id) return;
    if (isDirty) {
      await saveReport();
    }
    closeReport();
    try {
      await workspaceApi.switchWorkspace(nextWorkspaceId);
      await refreshUser();
      await loadWorkspaceContext();
      if (isOnReportEditor) {
        navigate('/reporting');
      }
    } catch (err) {
      console.error('[WorkbenchShell] Workspace switch failed:', err);
    }
  }

  async function handleQuickWordExport() {
    if (!report) return;
    setExportingWord(true);
    try {
      let reportId = report.id;
      if (!reportId || isDirty || !isSaved) {
        reportId = (await saveReport()) || '';
      }
      if (reportId) {
        await reportApi.downloadWord(
          reportId,
          `${report.general.project_name || 'Daily Report'} - ${report.general.report_date || 'Report'}.docx`,
        );
      }
    } catch (err) {
      console.error('[WorkbenchShell] Quick Word export failed:', err);
    } finally {
      setExportingWord(false);
    }
  }

  const navItems = [
    { idx: '01', label: 'Command Deck', path: '/', icon: LayoutGrid, group: 'OPERATIONS' },
    { idx: '02', label: 'Daily Reports', path: '/reporting', icon: FileText, group: 'OPERATIONS' },
    { idx: '04', label: 'Report Log', path: '/history', icon: Clock, group: 'OPERATIONS' },
    { idx: '05', label: 'Scan & Dictate', path: '/scan', icon: ScanLine, group: 'CAPTURE & AI' },
    { idx: '06', label: 'Makeup Backfill', path: '/backfill', icon: FolderArchive, group: 'CAPTURE & AI' },
    { idx: '07', label: 'Tasks & Meetings', path: '/tasks', icon: CheckSquare, group: 'OFFICE & TOOLS' },
    { idx: '08', label: 'Email Studio', path: '/email', icon: Mail, group: 'OFFICE & TOOLS' },
    { idx: '09', label: 'Specs & Calculators', path: '/tools', icon: Wrench, group: 'OFFICE & TOOLS' },
    { idx: '10', label: 'PMWeb Extension', path: '/extension', icon: Puzzle, group: 'SYSTEM' },
    { idx: '11', label: 'Workspace Settings', path: '/settings', icon: Settings, group: 'SYSTEM' },
    ...(user?.role === 'admin'
      ? [{ idx: '12', label: 'Operators & Access', path: '/users', icon: Users, group: 'SYSTEM' }]
      : []),
    { idx: '13', label: 'App Map & Guide', path: '/guide', icon: BookOpen, group: 'SYSTEM' },
  ];

  const activeNav = navItems.find(
    (n) => n.path === location.pathname || (n.path !== '/' && location.pathname.startsWith(n.path)),
  );

  return (
    <>
      <div className={`wb-shell${inspectorCollapsed ? ' is-inspector-collapsed' : ''}`}>
        {/* ── PANE 1: LEFT ANODIZED CHASSIS RAIL ─────────────────────────── */}
        <aside className="wb-rail">
          <div className="wb-nameplate">
            <div className="wb-model-code">
              <span>DR-03 // WORKBENCH</span>
              <span>{user?.initials || 'RE'}</span>
            </div>
            <div className="wb-brand-title">Resident Engineer</div>
          </div>

          {/* Workspace Switcher */}
          <div className="wb-ws-box">
            <div className="wb-micro-label">
              <span>ACTIVE WORKSPACE</span>
              {activeWorkspace?.is_shared && <span style={{ color: 'var(--color-accent)' }}>TEAM</span>}
            </div>
            <select
              className="wb-ws-select"
              aria-label="Switch Project Workspace"
              value={activeWorkspace?.id || ''}
              onChange={(e) => void handleSwitchWorkspace(e.target.value)}
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                  {ws.project_number ? ` (${ws.project_number})` : ''}
                </option>
              ))}
            </select>

            <div className="wb-ws-actions">
              <button
                type="button"
                className="wb-chip-btn"
                onClick={() => {
                  setWizardMode('create');
                  setWizardOpen(true);
                }}
                title="Create a new project workspace with its own defaults"
              >
                <Plus size={11} /> New
              </button>
              <button
                type="button"
                className="wb-chip-btn"
                onClick={() => {
                  setTeamModalTab('team');
                  setTeamModalOpen(true);
                }}
                title="Invite team inspectors or view Join Code"
              >
                <UserPlus size={11} /> Team
              </button>
              <button
                type="button"
                className="wb-chip-btn"
                onClick={() => {
                  setTeamModalTab('join');
                  setTeamModalOpen(true);
                }}
                title="Join another project workspace using an 8-character code"
              >
                <LogIn size={11} /> Join
              </button>
            </div>
          </div>

          {/* Instrument Navigation */}
          <nav className="wb-nav" aria-label="Workbench Modules">
            <button
              type="button"
              className="wb-trigger-btn"
              onClick={() => navigate('/report/new')}
            >
              <Plus size={15} strokeWidth={2.5} />
              03 New Daily Report
            </button>

            {['OPERATIONS', 'CAPTURE & AI', 'OFFICE & TOOLS', 'SYSTEM'].map((groupName) => {
              const itemsInGroup = navItems.filter((i) => i.group === groupName);
              if (itemsInGroup.length === 0) return null;
              return (
                <div key={groupName}>
                  <div className="wb-nav-group-label">{groupName}</div>
                  {itemsInGroup.map((item) => {
                    const Icon = item.icon;
                    const isActive =
                      item.path === '/'
                        ? location.pathname === '/'
                        : location.pathname.startsWith(item.path);
                    return (
                      <button
                        key={item.path}
                        type="button"
                        className={`wb-nav-item${isActive ? ' is-active' : ''}`}
                        onClick={() => navigate(item.path)}
                      >
                        <span className="wb-nav-index">{item.idx}</span>
                        <Icon size={15} style={{ flexShrink: 0 }} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Bottom Chassis Telemetry & Physical Rocker */}
          <div className="wb-rail-footer">
            <div className="wb-led-row">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span
                  className={`wb-led ${
                    serverOnline === true ? 'is-ok' : serverOnline === false ? 'is-err' : 'is-warn'
                  }`}
                />
                SERVER LINK
              </span>
              <span>{serverOnline === true ? 'ONLINE' : serverOnline === false ? 'OFFLINE' : 'SYNC'}</span>
            </div>

            <button
              type="button"
              onClick={() => setKeyGuideOpen(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: 0,
                border: 'none',
                background: 'none',
                cursor: 'pointer',
              }}
              className="wb-led-row"
              title="Configure or test your personal Gemini API key"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className={`wb-led ${keyStatus?.has_key ? 'is-ok' : 'is-warn'}`} />
                GEMINI AI KEY
              </span>
              <span style={{ textDecoration: 'underline' }}>
                {keyStatus?.has_key ? 'READY' : 'SETUP'}
              </span>
            </button>

            <div className="wb-rocker" role="group" aria-label="Chassis Surface Mode">
              <button
                type="button"
                className={resolvedTheme === 'light' ? 'is-selected' : ''}
                onClick={() => setThemeMode('light')}
              >
                Day Stone
              </button>
              <button
                type="button"
                className={resolvedTheme === 'dark' ? 'is-selected' : ''}
                onClick={() => setThemeMode('dark')}
              >
                Night Shift
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                paddingTop: '6px',
                borderTop: '1px solid var(--chassis-seam)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="truncate" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                  {user?.name}
                </div>
                <div className="truncate mono" style={{ fontSize: '0.625rem', color: 'var(--color-text-tertiary)' }}>
                  {activeSettings?.inspector_role || (user?.role === 'admin' ? 'Administrator' : 'Inspector')}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                style={{ width: '28px', height: '28px' }}
                onClick={signOut}
                title="Sign out"
              >
                <LogOut size={14} />
              </button>
            </div>
          </div>
        </aside>

        {/* ── MOBILE BAR (< 1024px) ──────────────────────────────────────── */}
        <header className="wb-mobile-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
            <span
              className={`wb-led ${
                serverOnline === true ? 'is-ok' : serverOnline === false ? 'is-err' : 'is-warn'
              }`}
            />
            <select
              className="wb-ws-select"
              style={{ padding: '6px 26px 6px 8px', fontSize: '0.78rem' }}
              value={activeWorkspace?.id || ''}
              onChange={(e) => void handleSwitchWorkspace(e.target.value)}
              aria-label="Active Workspace"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className="wb-chip-btn"
              onClick={() => {
                setWizardMode('onboarding');
                setWizardOpen(true);
              }}
            >
              Defaults
            </button>
            <button
              type="button"
              className="wb-chip-btn"
              onClick={() => setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark')}
            >
              {resolvedTheme === 'dark' ? 'Day' : 'Night'}
            </button>
          </div>
        </header>

        {/* ── PANE 2: CENTER INSTRUMENT STAGE ────────────────────────────── */}
        <div className="wb-center">
          <div className="wb-stage-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <span className="mono" style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--color-accent)' }}>
                {isOnReportEditor ? '03' : activeNav?.idx || '01'}
              </span>
              <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                {isOnReportEditor ? 'Daily Field Report Instrument' : activeNav?.label || 'Command Deck'}
              </span>
              {activeSettings?.default_project_number && (
                <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--color-text-tertiary)' }}>
                  // {activeSettings.default_project_number}
                </span>
              )}
              {activeSettings?.prime_contractor && (
                <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--color-text-tertiary)' }}>
                  // PRIME: {activeSettings.prime_contractor}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {isOnReportEditor && report && (
                <span
                  className={`doc-status ${
                    isSaving
                      ? 'doc-status-warn'
                      : isDirty
                        ? 'doc-status-warn'
                        : isSaved
                          ? 'doc-status-ok'
                          : 'doc-status-muted'
                  }`}
                >
                  {isSaving ? 'SAVING...' : isDirty ? 'UNSAVED EDITS' : isSaved ? 'SAVED' : 'NEW DRAFT'}
                </span>
              )}
              <button
                type="button"
                className="wb-chip-btn"
                onClick={() => navigate('/guide')}
                title="Open the complete App Map & Step-by-Step Field User Guide"
              >
                <BookOpen size={11} /> Guide
              </button>
              <button
                type="button"
                className="wb-chip-btn"
                onClick={() => {
                  setWizardMode('onboarding');
                  setWizardOpen(true);
                }}
              >
                <Sliders size={11} /> Defaults Wizard
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                style={{ width: '30px', height: '30px' }}
                onClick={() => setInspectorCollapsed((c) => !c)}
                title={inspectorCollapsed ? 'Open Telemetry Inspector' : 'Collapse Telemetry Inspector'}
              >
                {inspectorCollapsed ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
              </button>
            </div>
          </div>

          <main className="wb-stage-main">{children}</main>
        </div>

        {/* ── PANE 3: RIGHT LIVE TELEMETRY & SPEC INSPECTOR ──────────────── */}
        {!inspectorCollapsed && (
          <aside className="wb-inspector" aria-label="Live Telemetry Inspector">
            {isOnReportEditor && report ? (
              <>
                <div className="wb-plate">
                  <div className="wb-micro-label">
                    <span>LIVE REPORT TELEMETRY</span>
                    <span>{report.general.report_date || 'TODAY'}</span>
                  </div>
                  <div className="wb-readout-grid">
                    <div className="wb-readout">
                      <div className="wb-readout-val is-accent">{telemetry.headcount}</div>
                      <div className="wb-readout-lbl">Crew Count</div>
                    </div>
                    <div className="wb-readout">
                      <div className="wb-readout-val">{telemetry.laborHours}</div>
                      <div className="wb-readout-lbl">Labor Hours</div>
                    </div>
                    <div className="wb-readout">
                      <div className="wb-readout-val">{telemetry.equipUnits}</div>
                      <div className="wb-readout-lbl">Equip Units</div>
                    </div>
                    <div className="wb-readout">
                      <div className="wb-readout-val">{telemetry.activities}</div>
                      <div className="wb-readout-lbl">Activities</div>
                    </div>
                  </div>
                </div>

                <div className="wb-plate">
                  <div className="wb-micro-label">
                    <span>SHIFT & SYNC SPEC</span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Your Shift</span>
                    <span className="wb-spec-val">
                      {activeSettings?.inspector_start_time || '7:00 AM'} –{' '}
                      {activeSettings?.inspector_stop_time || '3:30 PM'}
                    </span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Crew Shift</span>
                    <span className="wb-spec-val">
                      {activeSettings?.contractor_start_time || '7:00 AM'} –{' '}
                      {activeSettings?.contractor_stop_time || '3:30 PM'}
                    </span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Prime</span>
                    <span className="wb-spec-val">{activeSettings?.prime_contractor || 'OHL NA'}</span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Cloud Photos</span>
                    <span className="wb-spec-val">{reportPhotoCount} ready for PMWeb</span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Save Folder</span>
                    <span className="wb-spec-val">
                      {activeSettings?.export_save_folder_label || 'Browser Prompt'}
                    </span>
                  </div>
                </div>

                <div className="wb-plate" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="wb-micro-label">
                    <span>OUTPUT & PMWEB ACTIONS</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ width: '100%' }}
                    onClick={handleQuickWordExport}
                    disabled={exportingWord}
                  >
                    <Download size={14} />
                    {exportingWord ? 'Building .docx...' : 'Export Word (.docx)'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => {
                      const el = document.getElementById('section-photos');
                      el?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  >
                    Jump to Cloud Photos ({reportPhotoCount})
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => navigate('/extension')}
                  >
                    <Puzzle size={14} />
                    PMWeb Extension ({extPaired ? 'Paired' : 'Setup'})
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="wb-plate">
                  <div className="wb-micro-label">
                    <span>WORKSPACE SPEC PLATE</span>
                    <span>{activeWorkspace?.role?.toUpperCase() || 'OWNER'}</span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Project</span>
                    <span className="wb-spec-val">
                      {activeSettings?.default_project || activeWorkspace?.name || 'Unset'}
                    </span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Contract #</span>
                    <span className="wb-spec-val">
                      {activeSettings?.default_project_number || activeWorkspace?.project_number || '—'}
                    </span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Prime</span>
                    <span className="wb-spec-val">
                      {activeSettings?.prime_contractor || 'OHL NA'}
                    </span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Your Hours</span>
                    <span className="wb-spec-val">
                      {activeSettings?.inspector_start_time || '7:00 AM'} –{' '}
                      {activeSettings?.inspector_stop_time || '3:30 PM'}
                    </span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Crew Hours</span>
                    <span className="wb-spec-val">
                      {activeSettings?.contractor_start_time || '7:00 AM'} –{' '}
                      {activeSettings?.contractor_stop_time || '3:30 PM'}
                    </span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">PMWeb Cos</span>
                    <span className="wb-spec-val">{activeSettings?.companies?.length || 0} active</span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">PMWeb Codes</span>
                    <span className="wb-spec-val">
                      {activeSettings?.include_pmweb_resources !== false ? 'All LL/LE Included' : 'Custom Only'}
                    </span>
                  </div>
                  <div className="wb-spec-row">
                    <span className="wb-spec-key">Save Folder</span>
                    <span className="wb-spec-val">
                      {activeSettings?.export_save_folder_label || 'Browser Prompt'}
                    </span>
                  </div>
                </div>

                <div className="wb-plate">
                  <div className="wb-micro-label">
                    <span>CHROME PMWEB BRIDGE</span>
                    <span className={`wb-led ${extPaired ? 'is-ok' : 'is-warn'}`} />
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', marginBottom: '10px' }}>
                    {extPaired
                      ? 'Chrome Extension paired with this workspace and ready for 5-phase PMWeb Auto-Fill.'
                      : 'Install or verify the Chrome PMWeb Extension to sync reports and daily photos.'}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => navigate('/extension')}
                  >
                    <Puzzle size={14} />
                    {extPaired ? 'Open Extension Hub' : 'Install Chrome Extension'}
                  </button>
                </div>

                <div className="wb-plate" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="wb-micro-label">
                    <span>QUICK CALIBRATION</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setWizardMode('onboarding');
                      setWizardOpen(true);
                    }}
                  >
                    <Sliders size={14} />
                    Edit Project Defaults
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => setKeyGuideOpen(true)}
                  >
                    <KeyRound size={14} />
                    Gemini API Key Guide
                  </button>
                </div>
              </>
            )}
          </aside>
        )}

        {/* ── MOBILE 5-SLOT DOCK (< 1024px) ──────────────────────────────── */}
        <nav className="wb-mobile-dock" aria-label="Mobile Navigation">
          <button
            type="button"
            className={`wb-dock-btn${location.pathname === '/' ? ' is-active' : ''}`}
            onClick={() => navigate('/')}
          >
            <LayoutGrid size={18} />
            <span>Cmd</span>
          </button>
          <button
            type="button"
            className={`wb-dock-btn${location.pathname.startsWith('/history') || location.pathname.startsWith('/reporting') ? ' is-active' : ''}`}
            onClick={() => navigate('/reporting')}
          >
            <FileText size={18} />
            <span>Reports</span>
          </button>
          <button
            type="button"
            className="wb-dock-trigger"
            onClick={() => navigate('/report/new')}
          >
            <Plus size={18} strokeWidth={2.5} />
            <span>New</span>
          </button>
          <button
            type="button"
            className={`wb-dock-btn${location.pathname.startsWith('/extension') ? ' is-active' : ''}`}
            onClick={() => navigate('/extension')}
          >
            <Puzzle size={18} />
            <span>PMWeb</span>
          </button>
          <button
            type="button"
            className={`wb-dock-btn${location.pathname.startsWith('/settings') ? ' is-active' : ''}`}
            onClick={() => navigate('/settings')}
          >
            <Settings size={18} />
            <span>Config</span>
          </button>
        </nav>
      </div>

      {/* Modals */}
      <WorkspaceSetupWizard
        isOpen={wizardOpen}
        mode={wizardMode}
        canDismiss={wizardMode === 'create' || user?.onboarding_completed !== false}
        onClose={() => setWizardOpen(false)}
        onCompleted={loadWorkspaceContext}
      />

      <WorkspaceMembersDialog
        isOpen={teamModalOpen}
        workspace={activeWorkspace}
        initialTab={teamModalTab}
        onClose={() => setTeamModalOpen(false)}
        onWorkspaceChanged={loadWorkspaceContext}
      />

      <GeminiKeyGuideModal
        isOpen={keyGuideOpen}
        canDismiss={!keyStatus?.required || Boolean(keyStatus?.has_key)}
        onClose={() => setKeyGuideOpen(false)}
        onSaved={loadWorkspaceContext}
      />
    </>
  );
}
