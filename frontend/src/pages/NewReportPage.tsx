/**
 * Daily Reporter V3 — New/Edit Report Page
 *
 * Full report editor with Word/Excel save model:
 * - New reports: no auto-save until first explicit Save
 * - After save: auto-save on every change
 * - Navigation guard warns about unsaved changes
 *
 * Layout: General info section at top, activities below.
 * Everything is on ONE page — no modals, no disappearing windows.
 */

import { useEffect, useCallback, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useReportStore } from '@/stores/reportStore';
import { NavigationGuard } from '@/components/ui/NavigationGuard';
import { DuplicateDateWarning } from '@/components/report/DuplicateDateWarning';
import { GeneralInfoForm } from '@/components/report/GeneralInfoForm';
import { ActivityList } from '@/components/report/ActivityList';
import { ReportPhotosPanel } from '@/components/report/ReportPhotosPanel';
import { ContinuityBanner } from '@/components/report/ContinuityBanner';
import { REAuditPanel } from '@/components/report/REAuditPanel';
import { TrackerSyncModal } from '@/components/report/TrackerSyncModal';
import { PMWebPreview } from '@/components/report/PMWebPreview';
import { ReportChat } from '@/components/report/ReportChat';
import { ScheduleSection } from '@/components/report/ScheduleSection';
import { SectionNav, type NavSection } from '@/components/report/SectionNav';
import { ProjectPicker, type WeatherSnapshot } from '@/components/report/ProjectPicker';
import { ResumeOrStart, type ExistingReport } from '@/components/report/ResumeOrStart';
import { InterviewSummary } from '@/components/report/InterviewSummary';
import { ReportPreview } from '@/components/report/ReportPreview';
import { interviewApi } from '@/lib/interviewApi';
import { GuidedInterview } from '@/components/report/GuidedInterview';
import { getProfileKey, buildInterviewState, materializeActivities } from '@/lib/reportFlow';
import { Doc, DocHeader, DocStatus } from '@/components/ui/Doc';
import { useToast } from '@/components/ui/ConfirmProvider';
import { loadResourceAliases } from '@/lib/resourceMatcher';
import { formatReportDate, formatQty } from '@/lib/formatters';

const REPORT_SECTIONS: NavSection[] = [
  { id: 'section-details', label: 'Details' },
  { id: 'section-schedule', label: 'Schedule' },
  { id: 'section-activities', label: 'Activities' },
  { id: 'section-photos', label: 'Field Photos' },
];
import { reportApi } from '@/lib/api';
import { settingsApi } from '@/lib/settingsApi';
import { buildReportDefaults } from '@/lib/reportDefaults';

import {
  Save,
  SaveAll,
  FileDown,
  Send,
  ClipboardList,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  Mic,
  FileText,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';

export function NewReportPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  // Load the synced PMWeb catalogue before anything needs to match against it.
  // The interview builds its activities when the LAST question is answered, by
  // which time this has long since resolved; without it the matcher would only
  // ever know the built-in lists.
  useEffect(() => {
    loadResourceAliases();
  }, []);

  const {
    report,
    isSaved,
    isDirty,
    isSaving,
    lastSavedAt,
    saveError,
    isLoading,
    loadError,
    duplicateConflict,
    revision,
    newReport,
    loadReport,
    replaceActivities,
    updateGeneral,
    setInterview,
    setWeather,
    closeReport,
    saveReport,
    saveReportAs,
    submitReport,
  } = useReportStore();

  // Guided flow. A NEW report starts at the project picker; an existing one
  // opens straight in the editor, because a quick fix should never mean
  // walking the whole format again.
  const [flowStage, setFlowStage] = useState<'checking' | 'picking' | 'interview' | 'editor'>(
    id ? 'editor' : 'checking'
  );
  const [profileKey, setProfileKey] = useState('');
  // Only used when the device refuses coordinates, which happens indoors
  // and on a phone that has denied location to the browser.
  const [fallbackZip, setFallbackZip] = useState('');
  /** Question to open the interview on, when a summary line is tapped. */
  const [jumpTo, setJumpTo] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [answerRows, setAnswerRows] = useState<Record<string, Record<string, unknown>[]>>({});

  const [showPMWeb, setShowPMWeb] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const [showTrackerSync, setShowTrackerSync] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  // Load existing report or create new
  useEffect(() => {
    if (id) {
      setFlowStage('editor');
      setJumpTo('');
      setShowPreview(false);
      setAnswers({});
      setAnswerRows({});
      setProfileKey('');
      loadReport(id);
      // Auto-set Chrome extension context so PMWeb Auto-Fill knows which report is active
      reportApi.setExtensionContext(id).catch(() => {
        console.debug('[NewReportPage] Extension context set failed (non-critical)');
      });
    } else {
      // Save current work before starting fresh
      if (isSaved && isDirty) {
        saveReport().then(() => console.debug('[NewReportPage] Auto-saved before new report'));
      }
      // Reset local interview/flow state so answers from a previous report
      // can never bleed into the next report started in the same session.
      setFlowStage('checking');
      setProfileKey('');
      setJumpTo('');
      setShowPreview(false);
      setAnswers({});
      setAnswerRows({});
      // Always start fresh when navigating to /report/new
      closeReport();
      // Clear stale extension context so Chrome extension doesn't serve previous report
      reportApi.clearExtensionContext().catch(() => {
        console.debug('[NewReportPage] Extension context clear failed (non-critical)');
      });
      // Fetch settings defaults for new reports
      settingsApi.get().then((s) => {
        console.debug('[NewReportPage] Settings loaded, applying defaults:', {
          project: s.default_project,
          re: s.default_resident_engineer,
          start: s.default_start_time,
          stop: s.default_stop_time,
        });
        setFallbackZip((s as unknown as { default_zip_code?: string }).default_zip_code || '');
        newReport(buildReportDefaults(s));
      }).catch((err) => {
        console.warn('[NewReportPage] Settings fetch failed, creating blank report:', err);
        newReport();
      });
    }
  }, [id, id ? '' : location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bring saved interview answers back into state when a report loads. Without
  // this, walking the questions again on an existing report would start from a
  // blank sheet and re-ask everything already answered.
  useEffect(() => {
    if (!report?.id) {
      setAnswers({});
      setAnswerRows({});
      return;
    }
    const saved = report.interview;
    if (saved?.answers) {
      // Overwrite, do not merge. These are THIS report's answers, and the
      // report just changed - keeping whatever was in state is how another
      // report's answers leak in, and how a report answered on the phone opens
      // blank on the computer because stale empty state won the guard.
      setAnswers(saved.answers);
      setAnswerRows(saved.rows || {});
      if (saved.profile) setProfileKey(saved.profile);
      return;
    }

    // A report written before the interview existed, or filled in by dictation
    // or Quick Create. Seed the locations question from the activities already
    // on it (only on the 'morena' repeating-locations format), so walking the
    // questions shows what is there and adds to it.
    if (getProfileKey(report) !== 'morena') return;
    const covered = (report.activities || [])
      .map((a) => String(a.work_area || '').trim())
      .filter(Boolean);
    if (!covered.length) return;
    setAnswers((prev) => (Object.keys(prev).length ? prev : { locations: covered.join('\n') }));
    setAnswerRows((prev) => (
      Object.keys(prev).length ? prev : { locations: covered.map((item) => ({ item })) }
    ));
  }, [report?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = useCallback(async () => {
    const savedId = await saveReport();
    if (savedId && !id) {
      navigate(`/report/${savedId}`, { replace: true });
    }
    // Keep extension context in sync after every save
    if (savedId) {
      reportApi.setExtensionContext(savedId).catch(() => {});
    }
  }, [saveReport, id, navigate]);

  const handleSaveAs = useCallback(async () => {
    const savedId = await saveReportAs();
    if (savedId) {
      navigate(`/report/${savedId}`, { replace: true });
    }
  }, [saveReportAs, navigate]);

  const handleSubmit = useCallback(async () => {
    await submitReport();
    toast('Report submitted — a Word copy has been saved');
  }, [submitReport, toast]);

  const handleDownloadWord = useCallback(async () => {
    if (!report?.id) return;
    setIsDownloading(true);
    try {
      const date = report.general?.report_date || 'unknown';
      const outcome = await reportApi.downloadWord(report.id, `DailyReport_${date}.docx`);
      // Say what actually happened. On the phone the file goes to the browser's
      // downloads, not the app, and "downloaded" would leave you looking in the
      // wrong place.
      if (outcome === 'cancelled') {
        // Deliberate cancel — nothing to report.
      } else if (outcome === 'external') {
        toast('Opened in your browser — check Downloads');
      } else if (outcome === 'saved-to-chosen-folder') {
        toast('Word document saved');
      } else {
        toast('Word document downloaded');
      }
    } catch (err) {
      // This used to log to the console and nothing else, so a failed export
      // was indistinguishable from a successful one.
      console.error('[Export] Word download failed:', err);
      toast('Word export failed — check your connection and try again', 'err');
    } finally {
      setIsDownloading(false);
    }
  }, [report, toast]);

  // ── Guided flow ──────────────────────────────────────────────────────────
  // Runs BEFORE the loading guard on purpose: a brand-new report has nothing
  // to load, and showing a spinner ahead of the first question would be a
  // blank screen for no reason.
  // Ask BEFORE choosing a project, not after the save is refused. A report is
  // written most days, so on a day already started the old flow picked a
  // project, auto-saved, hit the duplicate guard and only then said "one
  // already exists" — answering a question it could have asked first.
  if (!id && flowStage === 'checking') {
    return (
      <ResumeOrStart
        reportDate={report?.general?.report_date || new Date().toISOString().slice(0, 10)}
        onResume={(existing: ExistingReport) => navigate(`/report/${existing.id}`, { replace: true })}
        onStartNew={() => {
          setAnswers({});
          setAnswerRows({});
          setProfileKey('');
          setJumpTo('');
          setFlowStage('picking');
        }}
      />
    );
  }

  // A report already exists for this date and project, so nothing was written
  // and auto-save has stopped. This decision has to be reachable from wherever
  // the user is standing: the picker and the interview return early, so before
  // this guard existed the warning rendered underneath them and could never be
  // answered - the app simply stopped on the first question with a 409 in the
  // console and no way forward.
  if (!id && duplicateConflict) {
    return (
      <div style={{ maxWidth: 640, margin: '0 auto', padding: 'var(--space-lg)' }}>
        <DuplicateDateWarning />

      </div>
    );
  }

  if (!id && flowStage === 'picking') {
    return (
      <ProjectPicker
        reportDate={report?.general?.report_date || new Date().toISOString().slice(0, 10)}
        fallbackZip={fallbackZip}
        onPicked={(profile, weather: WeatherSnapshot | null) => {
          setAnswers({});
          setAnswerRows({});
          setJumpTo('');
          setProfileKey(profile.key);
          // Store the KEY, not just the display name. The name is free text the
          // user can change; the key is what decides the report's format.
          updateGeneral({ project_name: profile.project_name, profile_key: profile.key });
          if (weather) {
            setWeather(weather);
            // ALSO write it into general info. The General Info panel, the
            // classic export and the resource views all read temperature, wind
            // and sky from there — storing only the summary blob meant the
            // weather was captured and then invisible everywhere except the
            // Tecolote header.
            const w = (weather.raw || {}) as Record<string, unknown>;
            const sky = w.sky_condition_id
              ? [{
                  id: String(w.sky_condition_id),
                  label: String(w.condition || ''),
                  emoji: String(w.emoji || ''),
                }]
              : [];
            updateGeneral({
              temperature_high: String(w.temperature_high || ''),
              temperature_low: String(w.temperature_low || ''),
              wind_info: String(w.wind_info || ''),
              ...(sky.length ? { sky_conditions: sky } : {}),
            });
          }
          setFlowStage('interview');
        }}
      />
    );
  }

  if (flowStage === 'interview') {
    return (
      <GuidedInterview
        profileKey={profileKey || getProfileKey(report)}
        startAt={jumpTo}
        reportDate={report?.general?.report_date || ''}
        answers={answers}
        rows={answerRows}
        onAnswer={(qid, value, rows) => {
          // Committed on every answer rather than at the end. The interview is
          // filled in on a phone in the field; a dropped connection or a locked
          // screen must never cost the answers already given.
          const nextAnswers = { ...answers, [qid]: value };
          const nextRows = rows?.length ? { ...answerRows, [qid]: rows } : answerRows;
          setAnswers(nextAnswers);
          setAnswerRows(nextRows);
          setInterview(buildInterviewState(
            profileKey || getProfileKey(report), nextAnswers, nextRows, false,
          ));
        }}
        onExit={async () => {
          const hasAnyAnswer = Object.values(answers).some((v) => (v || '').trim());
          if (hasAnyAnswer) {
            const key = profileKey || getProfileKey(report);
            let composed: { id: string; number: number; title: string; body: string }[] | undefined;
            try {
              const written = await interviewApi.compose({
                profile: key,
                answers,
                report_date: report?.general?.report_date || '',
              });
              if (written.sections?.length) {
                composed = written.sections;
                setInterview(buildInterviewState(key, answers, answerRows, false, composed));
                const generalNotes = composed.find((s) => s.id === 'general_notes')?.body?.trim();
                if (generalNotes) {
                  updateGeneral({ notes: generalNotes });
                }
              }
            } catch (err) {
              console.warn('[NewReportPage] Compose on exit skipped:', err);
            }
            try {
              const profile = await interviewApi.profile(key);
              replaceActivities(materializeActivities(
                profile.sections, answers, answerRows, report?.activities || [], composed,
              ));
            } catch (err) {
              console.error('[NewReportPage] Could not build activities on exit:', err);
            }
          }
          setFlowStage('editor');
        }}
        onComplete={async (finalAnswers, finalRows) => {
          const resolvedAnswers = finalAnswers || answers;
          const resolvedRows = finalRows || answerRows;
          const key = profileKey || getProfileKey(report);
          setInterview(buildInterviewState(key, resolvedAnswers, resolvedRows, true));

          // Write the report from the answers. Without this the activity is the
          // answers echoed back with a label in front of each one - a
          // question-and-answer display rather than a document.
          let composed;
          try {
            const written = await interviewApi.compose({
              profile: key,
              answers: resolvedAnswers,
              report_date: report?.general?.report_date || '',
            });
            if (written.sections?.length) {
              composed = written.sections;
              setInterview(buildInterviewState(key, resolvedAnswers, resolvedRows, true, composed));
              const generalNotes = composed.find((s) => s.id === 'general_notes')?.body?.trim();
              const firstStart = (resolvedAnswers.start_time || resolvedAnswers.shift_start || '').trim();
              const firstStop = (resolvedAnswers.stop_time || resolvedAnswers.shift_end || '').trim();
              const genUpdates: Record<string, unknown> = {};
              if (generalNotes) {
                genUpdates.notes = generalNotes;
              }
              if (firstStart && !report?.general?.start_time) {
                genUpdates.start_time = firstStart;
              }
              if (firstStop && !report?.general?.end_time) {
                genUpdates.end_time = firstStop;
              }
              if (Object.keys(genUpdates).length > 0) {
                updateGeneral(genUpdates);
              }
            }
          } catch (err) {
            // Rethrown so the Finish button can say it failed. The answers are
            // saved either way, so nothing is lost - but silently landing in an
            // empty-looking report is what made this look broken before.
            console.error('[NewReportPage] Could not write the report:', err);
            throw err;
          }
          // Turn the answers into real activities so the Word export, PMWeb
          // sync and the resource tables all read the data they always have.
          // The interview is a better way to fill the report in, not a second
          // parallel copy of it.
          try {
            const profile = await interviewApi.profile(key);
            replaceActivities(materializeActivities(
              profile.sections, resolvedAnswers, resolvedRows, report?.activities || [], composed,
            ));
          } catch (err) {
            // The answers are already saved on the report, so nothing is lost —
            // they just have not been laid out as activities yet.
            console.error('[NewReportPage] Could not build activities from answers:', err);
          }
          setFlowStage('editor');
        }}
      />
    );
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="empty-state" style={{ paddingTop: 'var(--space-2xl)' }}>
        <div className="spinner spinner-lg" style={{ margin: '0 auto' }} />
        <p style={{ marginTop: 'var(--space-md)' }}>Loading report...</p>
      </div>
    );
  }

  // Load error
  if (loadError) {
    return (
      <div className="empty-state" style={{ paddingTop: 'var(--space-2xl)' }}>
        <AlertCircle size={48} style={{ color: 'var(--color-danger)' }} />
        <h3 style={{ marginTop: 'var(--space-md)' }}>Failed to Load Report</h3>
        <p>{loadError}</p>
        <button className="btn btn-primary" onClick={() => navigate('/')} style={{ marginTop: 'var(--space-md)' }}>
          Back to Dashboard
        </button>
      </div>
    );
  }

  // No report loaded
  if (!report) return null;

  // The figures that define the day. These already existed as rows buried in
  // five collapsed tables; the page never said them out loud.
  const acts = report.activities || [];
  const allManpower = acts.flatMap((a) => [
    ...(a.manpower || []), ...(a.extra_work_manpower || []), ...(a.consultant_manpower || []),
  ]);
  const allEquipment = acts.flatMap((a) => [
    ...(a.equipment || []), ...(a.extra_work_equipment || []),
  ]);
  const crewCount = allManpower.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
  const totalHours = allManpower.reduce(
    (sum, r) => sum + (Number(r.hours) || 0) * (Number(r.qty) || 1), 0,
  );
  const equipCount = allEquipment.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);

  return (
    <Doc>
      <NavigationGuard />

      {/* Shown only when a report already exists for this date — nothing has
          been saved or overwritten; the user chooses what happens. */}
      <DuplicateDateWarning />

      {/* What the questions captured. On a format with no repeating section the
          answers ARE the report, and the editor would otherwise show an empty
          screen after the whole interview was answered. */}
      {report && Object.keys(answers).length > 0 && (
        <InterviewSummary
          profileKey={profileKey || getProfileKey(report)}
          answers={answers}
          onEdit={(questionId) => { setJumpTo(questionId); setFlowStage('interview'); }}
        />
      )}

      {showPreview && report?.id && (
        <ReportPreview
          reportId={report.id}
          // Save first: the preview is built from the SAVED report, so without
          // this it would show the last thing written to disk rather than what
          // is on screen — and read as though an edit had been lost.
          onBeforeOpen={() => saveReport()}
          onClose={() => setShowPreview(false)}
        />
      )}

      {/* Walk the format again on a report already started - the usual reason
          is another location turning up after the first pass. Saved answers are
          restored, so it continues rather than re-asking. */}
      {report && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', marginBottom: 'var(--space-sm)' }}>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setShowAudit(true)}
            title="Run Senior RE & DRB pre-submit check across stations, hours, tests, and claim items"
          >
            <ShieldAlert size={14} /> RE & DRB Audit
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setShowTrackerSync(true)}
            title="Extract installed quantities, curb ramps, loops, punch items, and redlines into Project Trackers"
          >
            <TrendingUp size={14} /> Sync Trackers
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setFlowStage('interview')}
            title="Answer the report's questions - add another location, or fill a gap"
          >
            <Mic size={14} /> Walk me through it
          </button>
          {report?.id && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setShowPreview(true)}
              title="Read the report exactly as it will print, before making the Word file"
            >
              <FileText size={14} /> Preview report
            </button>
          )}
        </div>
      )}


      {/* PMWeb Combined Preview panel */}
      {report?.id && (
        <PMWebPreview
          reportId={report.id}
          isOpen={showPMWeb}
          onClose={() => setShowPMWeb(false)}
        />
      )}

      {/* --- Document header: what this report IS, then how to act on it --- */}
      <DocHeader
        title={report?.general?.project_name || 'Untitled Report'}
        meta={[
          report?.general?.project_number ? `No. ${report.general.project_number}` : null,
          report?.general?.report_date ? formatReportDate(report.general.report_date) : 'No date set',
          report?.general?.project_location || null,
        ].filter(Boolean) as React.ReactNode[]}
        status={
          isSaving ? (
            <DocStatus tone="muted"><Loader2 size={11} style={{ animation: 'spin 0.6s linear infinite' }} /> Saving</DocStatus>
          ) : saveError ? (
            <DocStatus tone="err"><AlertCircle size={11} /> Save failed</DocStatus>
          ) : isSaved && !isDirty ? (
            <DocStatus tone="ok"><CheckCircle2 size={11} /> Saved {lastSavedAt ? formatTimeAgo(lastSavedAt) : ''}</DocStatus>
          ) : isSaved && isDirty ? (
            <DocStatus tone="warn"><Clock size={11} /> Unsaved changes</DocStatus>
          ) : (
            <DocStatus tone="muted">Draft</DocStatus>
          )
        }
        figures={[
          { value: acts.length, label: 'Activities' },
          { value: crewCount, label: 'Crew on site', accent: true },
          { value: formatQty(totalHours), label: 'Labor hours', accent: true },
          { value: equipCount, label: 'Equipment' },
        ]}
        actions={
          <>
            {/* Secondary actions are demoted to icon buttons — the old bar had
                five buttons of near-equal weight and no clear next step. */}
            {isSaved && (
              <>
                <button className="btn btn-ghost btn-icon" onClick={handleSaveAs} title="Save as a copy" aria-label="Save as a copy">
                  <SaveAll size={17} />
                </button>
                <button className="btn btn-ghost btn-icon" onClick={handleDownloadWord} disabled={isDownloading} title="Export to Word" aria-label="Export to Word">
                  <FileDown size={17} />
                </button>
                <button className="btn btn-ghost btn-icon" onClick={() => setShowPMWeb(true)} title="PMWeb resource table" aria-label="PMWeb resource table">
                  <ClipboardList size={17} />
                </button>
                <span style={{ width: 1, height: 22, background: 'var(--color-border)' }} aria-hidden />
              </>
            )}
            <button
              className="btn btn-secondary"
              onClick={handleSave}
              disabled={isSaving || (!isDirty && isSaved)}
            >
              <Save size={16} /> Save
            </button>
            {isSaved && (
              <button className="btn btn-primary" onClick={handleSubmit} disabled={isSaving}>
                <Send size={16} /> Submit
              </button>
            )}
          </>
        }
      />

      {/* --- Jump nav: this page is a long scroll --- */}
      <SectionNav sections={REPORT_SECTIONS} />

      {/* --- Prior Shift Continuity & 1-Click Carry-Over (RE Upgrade #2) --- */}
      <ContinuityBanner reportDate={report.general?.report_date || ''} />

      {/* --- General Info Form --- */}
      <div id="section-details">
        <GeneralInfoForm key={`gen-${report.id}-${revision}`} />
      </div>

      {/* --- Schedule (collapsible, above activities) --- */}
      <div id="section-schedule" style={{ marginTop: 'var(--space-lg)' }}>
        <ScheduleSection />
      </div>

      {/* --- Activities --- */}
      <div id="section-activities" style={{ marginTop: 'var(--space-lg)' }}>
        <ActivityList key={`act-${report.id}-${revision}`} />
      </div>

      {/* --- Cloud Field Photos (PMWeb 1-Click Attachment Sync) --- */}
      <div style={{ marginTop: 'var(--space-xl)' }}>
        <ReportPhotosPanel reportDate={report.general?.report_date || ''} />
      </div>

      {/* --- Floating AI Chat Button --- */}
      <button
        onClick={() => setShowChat(true)}
        aria-label="Open AI Report Assistant"
        style={{
          position: 'fixed',
          bottom: '80px',
          right: '24px',
          width: '48px',
          height: '48px',
          borderRadius: 'var(--radius-md)',
          backgroundColor: 'var(--color-accent)',
          color: 'var(--color-accent-text)',
          border: '1px solid var(--color-accent-hover)',
          boxShadow: 'var(--shadow-md)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100,
          transition: 'transform 0.15s ease, background-color 0.15s ease',
        }}
      >
        <Sparkles size={20} />
      </button>

      {/* --- AI Report Chat Overlay --- */}
      {showChat && <ReportChat onClose={() => setShowChat(false)} />}
      {showAudit && <REAuditPanel onClose={() => setShowAudit(false)} />}
      {showTrackerSync && <TrackerSyncModal onClose={() => setShowTrackerSync(false)} />}
    </Doc>
  );
}

/** Format a timestamp as "X minutes ago" / "just now" */
function formatTimeAgo(isoString: string): string {
  const then = new Date(isoString).getTime();
  const now = Date.now();
  const diffSec = Math.floor((now - then) / 1000);

  if (diffSec < 10) return '';
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return `${Math.floor(diffSec / 3600)}h ago`;
}
