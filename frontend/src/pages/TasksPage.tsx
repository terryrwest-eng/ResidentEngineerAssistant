/**
 * Daily Reporter V3 — Scheduled Tasks, To-Do List, Phone Reminders & 2-Hour AI Meeting Note-Taker
 *
 * Capabilities:
 * 1. Create scheduled tasks/meetings (e.g. "Meeting with traffic department tomorrow at 11:00AM").
 * 2. Native phone notifications (@capacitor/local-notifications) + Web/Desktop notifications.
 * 3. Add manual notes before, during, or after the meeting.
 * 4. Record audio up to 2 hours (7,200 seconds) with crash-safe IndexedDB 10s chunk persistence.
 * 5. Run AI Professional Note-Taker to produce:
 *    - Part 1: Easy-to-review Follow-Up Checklist + Structured Notes (Goal, What Took Place,
 *              Important Quantities, Follow-Up Items, Outcome, Additional Useful Notes).
 *    - Part 2: Formatted Daily Report Activity — automatically sent to that day's report
 *              (creates the day's report automatically if one hasn't been started yet).
 * 6. Draft follow-up emails directly from the meeting notes.
 */

import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckSquare,
  Square,
  Plus,
  Calendar,
  Clock,
  Bell,
  BellOff,
  Mic,
  Pause,
  Play,
  StopCircle,
  Sparkles,
  FileText,
  Send,
  Trash2,
  ChevronRight,
  ArrowLeft,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Mail,
  Upload,
  Volume2,
  ListChecks,
  Target,
  Hash,
  Award,
  FileCheck,
} from 'lucide-react';
import { tasksApi } from '@/lib/api';
import {
  formatTime12h,
  requestNotificationPermission,
  syncTaskNotifications,
  fireImmediateNotification,
} from '@/lib/notifications';
import {
  saveAudioChunk,
  loadTaskAudioBlob,
  clearTaskAudioChunks,
} from '@/lib/meetingAudioStore';
import { useMicLevel } from '@/hooks/useMicLevel';
import { MicLevelMeter } from '@/components/ui/MicLevelMeter';
import { EmailComposerPanel } from '@/pages/EmailPage';
import type { TaskItem, TaskCategory, ChecklistItem } from '@/types';

const MAX_RECORDING_SECONDS = 7200; // 2 hours (7,200 seconds)
const CHUNK_TIMESLICE_MS = 10_000;  // Save to IndexedDB every 10 seconds

function formatDurationClock(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return [
    String(hrs).padStart(2, '0'),
    String(mins).padStart(2, '0'),
    String(secs).padStart(2, '0'),
  ].join(':');
}

export function TasksPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedIdFromUrl = searchParams.get('id') || '';

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'active' | 'today' | 'completed'>('active');

  // Quick-add state
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<TaskCategory>('meeting');
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [newNotify, setNewNotify] = useState(true);
  const [newNotifyBefore, setNewNotifyBefore] = useState(15);
  const [isCreating, setIsCreating] = useState(false);

  // Active selected task for workspace view
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null);
  const [manualNotesDraft, setManualNotesDraft] = useState('');
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [newChecklistText, setNewChecklistText] = useState('');
  const [newChecklistAssignee, setNewChecklistAssignee] = useState('');

  // Editable Part 2 report activity fields
  const [actWorkArea, setActWorkArea] = useState('');
  const [actStations, setActStations] = useState('');
  const [actSummary, setActSummary] = useState('');
  const [actTargetDate, setActTargetDate] = useState('');
  const [autoSendOnProcess, setAutoSendOnProcess] = useState(true);

  // 2-Hour Audio Recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [localAudioBlob, setLocalAudioBlob] = useState<Blob | null>(null);
  const [localAudioUrl, setLocalAudioUrl] = useState<string>('');
  const [localAudioDuration, setLocalAudioDuration] = useState(0);
  const [isProcessingAI, setIsProcessingAI] = useState(false);
  const [isSendingToReport, setIsSendingToReport] = useState(false);
  const [showEmailDrawer, setShowEmailDrawer] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const chunkIndexRef = useRef<number>(0);
  const elapsedRef = useRef<number>(0);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const audioUploadInputRef = useRef<HTMLInputElement>(null);

  const mic = useMicLevel('meeting-recorder');

  function showBanner(type: 'ok' | 'err', text: string) {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 5000);
  }

  // ── Load tasks & sync phone notifications ──────────────────────────────────

  async function loadTasks(selectId?: string) {
    try {
      const res = await tasksApi.list();
      const list = res.tasks || [];
      setTasks(list);
      syncTaskNotifications(list).catch(err =>
        console.warn('[TasksPage] Notification sync warning:', err),
      );

      const targetId = selectId ?? selectedIdFromUrl;
      if (targetId) {
        const found = list.find(t => t.id === targetId);
        if (found) {
          selectTaskForWorkspace(found);
        }
      }
    } catch (err) {
      console.error('[TasksPage] Failed to load tasks:', err);
      showBanner('err', 'Failed to load tasks.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTasks();
    return () => {
      stopRecorderCleanup();
    };
  }, []);

  async function selectTaskForWorkspace(task: TaskItem) {
    setActiveTask(task);
    setManualNotesDraft(task.manual_notes || '');
    setActWorkArea(task.report_activity?.work_area || `Meeting - ${task.title}`);
    setActStations(task.report_activity?.stations || '');
    setActSummary(task.report_activity?.summary || '');
    setActTargetDate(task.scheduled_date || new Date().toISOString().slice(0, 10));
    setShowEmailDrawer(false);
    setSearchParams({ id: task.id });

    // Check if IndexedDB has saved audio chunks for this task
    const saved = await loadTaskAudioBlob(task.id);
    if (saved && saved.blob.size > 0) {
      setLocalAudioBlob(saved.blob);
      setLocalAudioDuration(saved.durationSec || task.audio_duration_seconds || 0);
      if (localAudioUrl) URL.revokeObjectURL(localAudioUrl);
      setLocalAudioUrl(URL.createObjectURL(saved.blob));
    } else {
      setLocalAudioBlob(null);
      setLocalAudioDuration(task.audio_duration_seconds || 0);
      if (localAudioUrl) URL.revokeObjectURL(localAudioUrl);
      setLocalAudioUrl('');
    }
  }

  // ── Create Task ─────────────────────────────────────────────────────────────

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setIsCreating(true);
    try {
      const created = await tasksApi.create({
        title: newTitle.trim(),
        category: newCategory,
        scheduled_date: newDate,
        scheduled_time: newTime,
        notify_enabled: newNotify,
        notify_minutes_before: newNotifyBefore,
      });
      setNewTitle('');
      setNewDate('');
      setNewTime('');
      await loadTasks(created.id);
      showBanner(
        'ok',
        created.scheduled_date
          ? `Scheduled "${created.title}" for ${created.scheduled_date}${created.scheduled_time ? ' at ' + formatTime12h(created.scheduled_time) : ''}.`
          : `Added "${created.title}".`,
      );
    } catch (err) {
      console.error('[TasksPage] Create task error:', err);
      showBanner('err', 'Failed to create task.');
    } finally {
      setIsCreating(false);
    }
  }

  // ── Toggle Task Completion ──────────────────────────────────────────────────

  async function handleToggleTaskStatus(task: TaskItem) {
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    try {
      const updated = await tasksApi.update(task.id, { status: nextStatus });
      setTasks(prev => {
        const nextList = prev.map(t => (t.id === task.id ? updated : t));
        syncTaskNotifications(nextList).catch(() => {});
        return nextList;
      });
      if (activeTask?.id === task.id) {
        setActiveTask(updated);
      }
    } catch (err) {
      console.error('[TasksPage] Failed to update task status:', err);
      showBanner('err', 'Failed to update status.');
    }
  }

  // ── Delete Task ─────────────────────────────────────────────────────────────

  async function handleDeleteTask(taskId: string) {
    if (!window.confirm('Delete this task and its meeting notes?')) return;
    try {
      await tasksApi.delete(taskId);
      await clearTaskAudioChunks(taskId);
      const next = tasks.filter(t => t.id !== taskId);
      setTasks(next);
      syncTaskNotifications(next).catch(() => {});
      if (activeTask?.id === taskId) {
        setActiveTask(null);
        setSearchParams({});
      }
      showBanner('ok', 'Task deleted.');
    } catch (err) {
      console.error('[TasksPage] Delete failed:', err);
      showBanner('err', 'Failed to delete task.');
    }
  }

  // ── Save Manual Notes & Schedule Updates ───────────────────────────────────

  async function handleSaveManualNotes() {
    if (!activeTask) return;
    setIsSavingNotes(true);
    try {
      const updated = await tasksApi.update(activeTask.id, {
        manual_notes: manualNotesDraft,
        title: activeTask.title,
        scheduled_date: activeTask.scheduled_date,
        scheduled_time: activeTask.scheduled_time,
        notify_enabled: activeTask.notify_enabled,
        notify_minutes_before: activeTask.notify_minutes_before,
      });
      setActiveTask(updated);
      setTasks(prev => {
        const next = prev.map(t => (t.id === updated.id ? updated : t));
        syncTaskNotifications(next).catch(() => {});
        return next;
      });
      showBanner('ok', 'Task and manual notes saved.');
    } catch (err) {
      console.error('[TasksPage] Save notes error:', err);
      showBanner('err', 'Failed to save notes.');
    } finally {
      setIsSavingNotes(false);
    }
  }

  // ── Checklist Item Operations ───────────────────────────────────────────────

  async function handleToggleChecklistItem(itemId: string) {
    if (!activeTask) return;
    const nextChecklist = (activeTask.checklist || []).map(item =>
      item.id === itemId ? { ...item, completed: !item.completed } : item,
    );
    try {
      const updated = await tasksApi.update(activeTask.id, { checklist: nextChecklist });
      setActiveTask(updated);
      setTasks(prev => prev.map(t => (t.id === updated.id ? updated : t)));
    } catch (err) {
      console.error('[TasksPage] Checklist toggle failed:', err);
    }
  }

  async function handleAddChecklistItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTask || !newChecklistText.trim()) return;
    const newItem: ChecklistItem = {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      text: newChecklistText.trim(),
      assignee: newChecklistAssignee.trim(),
      due_date: '',
      completed: false,
    };
    const nextChecklist = [...(activeTask.checklist || []), newItem];
    try {
      const updated = await tasksApi.update(activeTask.id, { checklist: nextChecklist });
      setActiveTask(updated);
      setTasks(prev => prev.map(t => (t.id === updated.id ? updated : t)));
      setNewChecklistText('');
      setNewChecklistAssignee('');
    } catch (err) {
      console.error('[TasksPage] Add checklist item failed:', err);
    }
  }

  async function handleDeleteChecklistItem(itemId: string) {
    if (!activeTask) return;
    const nextChecklist = (activeTask.checklist || []).filter(item => item.id !== itemId);
    try {
      const updated = await tasksApi.update(activeTask.id, { checklist: nextChecklist });
      setActiveTask(updated);
      setTasks(prev => prev.map(t => (t.id === updated.id ? updated : t)));
    } catch (err) {
      console.error('[TasksPage] Delete checklist item failed:', err);
    }
  }

  // ── 2-Hour Audio Recorder (with Crash-Safe IndexedDB Chunking) ─────────────

  function stopRecorderCleanup() {
    if (timerIntervalRef.current) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    mic.stop();
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    }
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }

  async function startMeetingRecording() {
    if (!activeTask) return;
    try {
      // Clear previous chunks for a fresh recording session
      await clearTaskAudioChunks(activeTask.id);
      chunkIndexRef.current = 0;
      elapsedRef.current = 0;
      setRecordingSeconds(0);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      mic.start(stream);

      // Keep screen/CPU awake during long meetings if supported
      if ('wakeLock' in navigator && navigator.wakeLock) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        } catch (wlErr) {
          console.debug('[TasksPage] WakeLock not available:', wlErr);
        }
      }

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      const mimeType = recorder.mimeType || 'audio/webm';
      const taskId = activeTask.id;

      recorder.ondataavailable = async (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          const idx = chunkIndexRef.current++;
          await saveAudioChunk(taskId, idx, event.data, mimeType, elapsedRef.current);
        }
      };

      recorder.onstop = async () => {
        stopRecorderCleanup();
        setIsRecording(false);
        setIsPaused(false);
        const assembled = await loadTaskAudioBlob(taskId);
        if (assembled && assembled.blob.size > 0) {
          setLocalAudioBlob(assembled.blob);
          setLocalAudioDuration(assembled.durationSec || elapsedRef.current);
          if (localAudioUrl) URL.revokeObjectURL(localAudioUrl);
          setLocalAudioUrl(URL.createObjectURL(assembled.blob));
          showBanner(
            'ok',
            `Recording saved (${formatDurationClock(assembled.durationSec || elapsedRef.current)}). Ready for AI Note-Taker.`,
          );
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(CHUNK_TIMESLICE_MS); // Flush chunk to IndexedDB every 10 seconds
      setIsRecording(true);
      setIsPaused(false);

      timerIntervalRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setRecordingSeconds(elapsedRef.current);

        // Enforce 2-hour (7,200s) cap cleanly
        if (elapsedRef.current >= MAX_RECORDING_SECONDS) {
          console.info('[TasksPage] Reached 2-hour maximum recording duration; stopping automatically.');
          stopMeetingRecording();
        }
      }, 1000);
    } catch (err) {
      console.error('[TasksPage] Microphone access failed:', err);
      showBanner('err', 'Could not access microphone. Check microphone permissions.');
    }
  }

  function pauseResumeRecording() {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      setIsPaused(true);
      if (timerIntervalRef.current) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    } else if (rec.state === 'paused') {
      rec.resume();
      setIsPaused(false);
      timerIntervalRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setRecordingSeconds(elapsedRef.current);
        if (elapsedRef.current >= MAX_RECORDING_SECONDS) {
          stopMeetingRecording();
        }
      }, 1000);
    }
  }

  function stopMeetingRecording() {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      stopRecorderCleanup();
      setIsRecording(false);
      setIsPaused(false);
    }
  }

  function handleAudioFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalAudioBlob(file);
    if (localAudioUrl) URL.revokeObjectURL(localAudioUrl);
    setLocalAudioUrl(URL.createObjectURL(file));
    showBanner('ok', `Loaded audio file "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB).`);
  }

  // ── Run AI Meeting Note-Taker & Send Activity to Day's Report ──────────────

  async function handleProcessMeetingAI() {
    if (!activeTask) return;
    if (isRecording) {
      showBanner('err', 'Stop recording first before running AI Note-Taker.');
      return;
    }
    if (!localAudioBlob && !manualNotesDraft.trim() && !activeTask.transcript) {
      showBanner('err', 'Record meeting audio or enter manual notes first.');
      return;
    }

    setIsProcessingAI(true);
    setBanner(null);
    try {
      const ext = localAudioBlob?.type.includes('mp4') ? 'm4a' : 'webm';
      const result = await tasksApi.processMeeting(activeTask.id, {
        audioBlob: localAudioBlob,
        audioFilename: `meeting_${activeTask.id}.${ext}`,
        manualNotes: manualNotesDraft,
        audioDurationSeconds: localAudioDuration || recordingSeconds,
        autoSendToReport: autoSendOnProcess,
      });

      const updatedTask = result.task;
      setActiveTask(updatedTask);
      setActWorkArea(updatedTask.report_activity?.work_area || '');
      setActStations(updatedTask.report_activity?.stations || '');
      setActSummary(updatedTask.report_activity?.summary || '');
      setTasks(prev => prev.map(t => (t.id === updatedTask.id ? updatedTask : t)));

      if (result.report_result) {
        const repMsg = result.report_result.created_new_report
          ? `Started new daily report for ${result.report_result.report_date} and added the meeting activity.`
          : `Added meeting activity to ${result.report_result.report_date} daily report.`;
        showBanner('ok', `AI Notes & Checklist saved! ${repMsg}`);
      } else {
        showBanner('ok', 'AI Structured Meeting Notes, Checklist & Report Activity generated!');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI processing failed';
      console.error('[TasksPage] AI processing failed:', err);
      showBanner('err', msg);
    } finally {
      setIsProcessingAI(false);
    }
  }

  async function handleSendActivityToReport() {
    if (!activeTask) return;
    if (!actSummary.trim()) {
      showBanner('err', 'Activity summary cannot be empty.');
      return;
    }
    setIsSendingToReport(true);
    try {
      const res = await tasksApi.sendToReport(activeTask.id, {
        report_date: actTargetDate || activeTask.scheduled_date,
        work_area: actWorkArea,
        stations: actStations,
        summary: actSummary,
      });
      setActiveTask(res.task);
      setTasks(prev => prev.map(t => (t.id === res.task.id ? res.task : t)));
      showBanner(
        'ok',
        res.created_new_report
          ? `Started new report for ${res.report_date} and added this activity!`
          : `Sent activity to ${res.report_date} daily report!`,
      );
    } catch (err) {
      console.error('[TasksPage] Send to report failed:', err);
      showBanner('err', 'Failed to send activity to daily report.');
    } finally {
      setIsSendingToReport(false);
    }
  }

  // ── Filtered Task List ──────────────────────────────────────────────────────

  const todayStr = new Date().toISOString().slice(0, 10);
  const filteredTasks = tasks.filter(t => {
    if (filter === 'active') return t.status !== 'completed';
    if (filter === 'completed') return t.status === 'completed';
    if (filter === 'today') return t.scheduled_date === todayStr;
    return true;
  });

  // ── Render Workspace if a Task is Open ──────────────────────────────────────

  if (activeTask) {
    const sn = activeTask.structured_notes || {
      overall_goal: '',
      what_took_place: [],
      important_quantities: [],
      follow_up_items: [],
      outcome: '',
      additional_useful_notes: [],
    };
    const checklist = activeTask.checklist || [];
    const completedChecklistCount = checklist.filter(c => c.completed).length;
    const hasStructuredNotes = Boolean(
      sn.overall_goal ||
      sn.what_took_place?.length ||
      sn.important_quantities?.length ||
      sn.outcome ||
      sn.additional_useful_notes?.length,
    );

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
        {/* Top Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              if (isRecording) {
                if (!window.confirm('Recording is still active. Stop recording and go back?')) return;
                stopMeetingRecording();
              }
              setActiveTask(null);
              setSearchParams({});
            }}
          >
            <ArrowLeft size={16} /> All Tasks & Meetings
          </button>

          <div style={{ display: 'flex', gap: 'var(--space-xs)', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setShowEmailDrawer(v => !v)}
            >
              <Mail size={15} /> {showEmailDrawer ? 'Hide Email Composer' : 'Draft Email from Meeting'}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              style={{ color: 'var(--color-danger)' }}
              onClick={() => handleDeleteTask(activeTask.id)}
            >
              <Trash2 size={15} /> Delete
            </button>
          </div>
        </div>

        {banner && (
          <div
            style={{
              padding: 'var(--space-sm) var(--space-md)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-sm)',
              fontSize: '0.875rem',
              background: banner.type === 'ok' ? 'var(--color-success-light)' : 'var(--color-danger-light)',
              color: banner.type === 'ok' ? 'var(--color-success)' : 'var(--color-danger)',
              border: `1px solid ${banner.type === 'ok' ? 'var(--color-success-border)' : 'var(--color-danger-border)'}`,
            }}
          >
            {banner.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{banner.text}</span>
          </div>
        )}

        {/* Inline Email Composer Drawer */}
        {showEmailDrawer && (
          <EmailComposerPanel
            initialTaskId={activeTask.id}
            compact
            onClose={() => setShowEmailDrawer(false)}
          />
        )}

        {/* Task Header & Schedule Info Card */}
        <div className="card">
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-icon"
                onClick={() => handleToggleTaskStatus(activeTask)}
                title={activeTask.status === 'completed' ? 'Mark pending' : 'Mark completed'}
                style={{ color: activeTask.status === 'completed' ? 'var(--color-success)' : 'var(--color-text-secondary)' }}
              >
                {activeTask.status === 'completed' ? <CheckSquare size={22} /> : <Square size={22} />}
              </button>
              <input
                type="text"
                className="input"
                value={activeTask.title}
                onChange={e => setActiveTask({ ...activeTask, title: e.target.value })}
                style={{ flex: 1, fontSize: '1.1rem', fontWeight: 700, minWidth: '220px' }}
              />
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-sm)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div>
                <label className="label">Scheduled Date</label>
                <input
                  type="date"
                  className="input"
                  value={activeTask.scheduled_date}
                  onChange={e => setActiveTask({ ...activeTask, scheduled_date: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Scheduled Time</label>
                <input
                  type="time"
                  className="input"
                  value={activeTask.scheduled_time}
                  onChange={e => setActiveTask({ ...activeTask, scheduled_time: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Phone Notification</label>
                <select
                  className="input"
                  value={activeTask.notify_enabled ? String(activeTask.notify_minutes_before) : 'off'}
                  onChange={e => {
                    if (e.target.value === 'off') {
                      setActiveTask({ ...activeTask, notify_enabled: false });
                    } else {
                      setActiveTask({
                        ...activeTask,
                        notify_enabled: true,
                        notify_minutes_before: parseInt(e.target.value, 10),
                      });
                    }
                  }}
                >
                  <option value="0">At exact time</option>
                  <option value="15">15 min before + exact time</option>
                  <option value="30">30 min before + exact time</option>
                  <option value="60">1 hour before + exact time</option>
                  <option value="off">Notifications off</option>
                </select>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={handleSaveManualNotes}
                disabled={isSavingNotes}
              >
                Save Details
              </button>
            </div>
          </div>
        </div>

        {/* 2-Hour Audio Recorder & Manual Notes Card */}
        <div className="card" style={{ border: isRecording ? '2px solid var(--color-danger)' : undefined }}>
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
              <Mic size={18} style={{ color: isRecording ? 'var(--color-danger)' : 'var(--color-accent)' }} />
              <div>
                <h3 style={{ margin: 0, fontSize: '0.95rem' }}>
                  Meeting Audio Recorder (Up to 2 Hours) & Live Notes
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                  Audio is auto-saved every 10 seconds to device storage while you type notes
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)', flexWrap: 'wrap' }}>
              {!isRecording ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={startMeetingRecording}
                    style={{ background: 'var(--color-danger)', borderColor: 'var(--color-danger)' }}
                  >
                    <Mic size={16} /> Record Meeting
                  </button>
                  <input
                    ref={audioUploadInputRef}
                    type="file"
                    accept="audio/*,.webm,.m4a,.mp3,.wav,.ogg"
                    onChange={handleAudioFileSelect}
                    style={{ display: 'none' }}
                  />
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => audioUploadInputRef.current?.click()}
                    title="Upload an existing audio recording from your phone or computer"
                  >
                    <Upload size={15} /> Upload Audio
                  </button>
                </>
              ) : (
                <>
                  <span style={{
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                    color: isPaused ? 'var(--color-warning)' : 'var(--color-danger)',
                    padding: '4px 10px',
                    background: 'var(--color-danger-light)',
                    borderRadius: 'var(--radius-sm)',
                  }}>
                    {isPaused ? 'PAUSED ' : 'REC '}
                    {formatDurationClock(recordingSeconds)} / 02:00:00
                  </span>
                  <button type="button" className="btn btn-outline" onClick={pauseResumeRecording}>
                    {isPaused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={stopMeetingRecording}
                  >
                    <StopCircle size={16} /> Stop Recording
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
            {isRecording && (
              <div style={{
                padding: 'var(--space-sm) var(--space-md)',
                background: 'var(--color-bg)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
              }}>
                <MicLevelMeter {...mic} />
              </div>
            )}

            {localAudioUrl && !isRecording && (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-md)',
                flexWrap: 'wrap',
                padding: 'var(--space-sm) var(--space-md)',
                background: 'var(--color-accent-light)',
                borderRadius: 'var(--radius-md)',
              }}>
                <Volume2 size={18} style={{ color: 'var(--color-accent)' }} />
                <div style={{ fontSize: '0.825rem', fontWeight: 600 }}>
                  Recorded Audio Ready ({formatDurationClock(localAudioDuration)})
                </div>
                <audio controls src={localAudioUrl} style={{ height: '34px', flex: 1, minWidth: '200px' }} />
              </div>
            )}

            {/* Manual Notes Input */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label className="label" style={{ margin: 0 }}>
                  Manual Notes (Type anytime before, during, or after recording)
                </label>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ fontSize: '0.75rem', padding: '2px 8px' }}
                  onClick={handleSaveManualNotes}
                  disabled={isSavingNotes}
                >
                  {isSavingNotes ? 'Saving...' : 'Save Notes'}
                </button>
              </div>
              <textarea
                className="input"
                rows={5}
                value={manualNotesDraft}
                onChange={e => setManualNotesDraft(e.target.value)}
                placeholder="Jot down key points, attendees, station numbers, quantities, or reminders here..."
                style={{ fontFamily: 'inherit', lineHeight: 1.6, resize: 'vertical' }}
              />
            </div>

            {/* Process with AI Professional Note-Taker */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 'var(--space-sm)',
              paddingTop: 'var(--space-sm)',
              borderTop: '1px solid var(--color-border)',
            }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={autoSendOnProcess}
                  onChange={e => setAutoSendOnProcess(e.target.checked)}
                />
                Automatically send Part 2 activity to {activeTask.scheduled_date || 'today’s'} Daily Report
                (starts report if none exists)
              </label>

              <button
                type="button"
                className="btn btn-primary"
                onClick={handleProcessMeetingAI}
                disabled={isProcessingAI || isRecording}
              >
                {isProcessingAI ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'spin 0.8s linear infinite' }} />
                    AI Note-Taker Analyzing Meeting...
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    Generate AI Notes, Checklist & Report Activity
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* PART 1A: Easy-to-Review Follow-Up Checklist */}
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
              <ListChecks size={18} style={{ color: 'var(--color-accent)' }} />
              <h3 style={{ margin: 0, fontSize: '0.95rem' }}>
                Part 1A — Follow-Up Checklist ({completedChecklistCount}/{checklist.length})
              </h3>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
            <form onSubmit={handleAddChecklistItem} style={{ display: 'flex', gap: 'var(--space-xs)', flexWrap: 'wrap' }}>
              <input
                type="text"
                className="input"
                placeholder="Add a follow-up item or action item..."
                value={newChecklistText}
                onChange={e => setNewChecklistText(e.target.value)}
                style={{ flex: 1, minWidth: '200px' }}
              />
              <input
                type="text"
                className="input"
                placeholder="Owner / Dept (optional)"
                value={newChecklistAssignee}
                onChange={e => setNewChecklistAssignee(e.target.value)}
                style={{ width: '170px' }}
              />
              <button type="submit" className="btn btn-outline">
                <Plus size={15} /> Add Item
              </button>
            </form>

            {checklist.length === 0 ? (
              <div style={{ fontSize: '0.85rem', color: 'var(--color-text-tertiary)', padding: 'var(--space-sm) 0' }}>
                No follow-up items yet. Record a meeting and click "Generate AI Notes" or add items above.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {checklist.map(item => (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-sm)',
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                      background: item.completed ? 'var(--color-bg)' : 'var(--color-surface)',
                    }}
                  >
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => handleToggleChecklistItem(item.id)}
                      style={{ color: item.completed ? 'var(--color-success)' : 'var(--color-text-secondary)' }}
                    >
                      {item.completed ? <CheckSquare size={18} /> : <Square size={18} />}
                    </button>
                    <div style={{ flex: 1 }}>
                      <div style={{
                        fontSize: '0.875rem',
                        textDecoration: item.completed ? 'line-through' : 'none',
                        color: item.completed ? 'var(--color-text-tertiary)' : 'var(--color-text-primary)',
                      }}>
                        {item.text}
                      </div>
                      {(item.assignee || item.due_date) && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                          {item.assignee && <span>Owner: {item.assignee} </span>}
                          {item.due_date && <span>• Due: {item.due_date}</span>}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => handleDeleteChecklistItem(item.id)}
                      title="Remove item"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* PART 1B: Structured Meeting Notes */}
        {hasStructuredNotes && (
          <div className="card">
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
                <FileText size={18} style={{ color: 'var(--color-accent)' }} />
                <h3 style={{ margin: 0, fontSize: '0.95rem' }}>
                  Part 1B — Structured Meeting Notes
                </h3>
              </div>
              {activeTask.transcript && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                  onClick={() => setShowTranscript(v => !v)}
                >
                  {showTranscript ? 'Hide Full Transcript' : 'View Full Audio Transcript'}
                </button>
              )}
            </div>

            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              {sn.overall_goal && (
                <div style={{ padding: 'var(--space-sm) var(--space-md)', background: 'var(--color-accent-light)', borderRadius: 'var(--radius-md)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.825rem', color: 'var(--color-accent)', marginBottom: '4px' }}>
                    <Target size={15} /> Overall Goal of the Meeting
                  </div>
                  <div style={{ fontSize: '0.9rem', lineHeight: 1.5 }}>{sn.overall_goal}</div>
                </div>
              )}

              {sn.what_took_place?.length > 0 && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>
                    What Took Place
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.875rem', lineHeight: 1.55 }}>
                    {sn.what_took_place.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                </div>
              )}

              {sn.important_quantities?.length > 0 && (
                <div style={{ padding: 'var(--space-sm) var(--space-md)', background: 'var(--color-bg)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>
                    <Hash size={15} style={{ color: 'var(--color-accent)' }} /> Important Quantities, Stations & Specs Mentioned
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.875rem' }}>
                    {sn.important_quantities.map((q, i) => (
                      <li key={i} style={{ fontWeight: 500 }}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}

              {sn.outcome && (
                <div style={{ padding: 'var(--space-sm) var(--space-md)', background: 'var(--color-success-light)', borderRadius: 'var(--radius-md)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.825rem', color: 'var(--color-success)', marginBottom: '4px' }}>
                    <Award size={15} /> Outcome & Decisions
                  </div>
                  <div style={{ fontSize: '0.9rem', lineHeight: 1.5 }}>{sn.outcome}</div>
                </div>
              )}

              {sn.additional_useful_notes?.length > 0 && (
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '6px' }}>
                    Additional Useful Information
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.875rem', lineHeight: 1.5 }}>
                    {sn.additional_useful_notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </div>
              )}

              {showTranscript && activeTask.transcript && (
                <div style={{
                  marginTop: 'var(--space-sm)',
                  padding: 'var(--space-md)',
                  background: 'var(--color-bg)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                  maxHeight: '350px',
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                  fontSize: '0.8rem',
                  lineHeight: 1.6,
                }}>
                  <div style={{ fontWeight: 700, marginBottom: '6px' }}>Pass 1 Audio Transcript & Extraction:</div>
                  {activeTask.transcript}
                </div>
              )}
            </div>
          </div>
        )}

        {/* PART 2: Formatted Daily Report Activity & Direct Report Handoff */}
        <div className="card">
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
              <FileCheck size={18} style={{ color: 'var(--color-accent)' }} />
              <div>
                <h3 style={{ margin: 0, fontSize: '0.95rem' }}>
                  Part 2 — Formatted Daily Report Activity
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
                  Sends directly to that day’s Daily Report (or starts a new report for that date if none exists)
                </span>
              </div>
            </div>

            {activeTask.report_activity?.sent_to_report_id && (
              <button
                type="button"
                className="btn btn-outline"
                style={{ fontSize: '0.78rem', color: 'var(--color-success)', borderColor: 'var(--color-success)' }}
                onClick={() => navigate(`/report/${activeTask.report_activity.sent_to_report_id}`)}
              >
                <CheckCircle2 size={14} />
                Open {activeTask.report_activity.sent_to_report_date || ''} Report
              </button>
            )}
          </div>

          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-sm)' }}>
              <div>
                <label className="label">Work Area / Activity Header</label>
                <input
                  type="text"
                  className="input"
                  value={actWorkArea}
                  onChange={e => setActWorkArea(e.target.value)}
                  placeholder="Meeting - Traffic Department - Coordination"
                />
              </div>
              <div>
                <label className="label">Stations / Location</label>
                <input
                  type="text"
                  className="input"
                  value={actStations}
                  onChange={e => setActStations(e.target.value)}
                  placeholder="Optional station range or location"
                />
              </div>
              <div>
                <label className="label">Target Daily Report Date</label>
                <input
                  type="date"
                  className="input"
                  value={actTargetDate}
                  onChange={e => setActTargetDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="label">Formatted Daily Report Activity Summary</label>
              <textarea
                className="input"
                rows={6}
                value={actSummary}
                onChange={e => setActSummary(e.target.value)}
                placeholder="• [11:00 AM] Met with Traffic Department regarding..."
                style={{ fontFamily: 'inherit', lineHeight: 1.6, resize: 'vertical' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-sm)' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSendActivityToReport}
                disabled={isSendingToReport || !actSummary.trim()}
              >
                {isSendingToReport ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'spin 0.8s linear infinite' }} />
                    Sending to Report...
                  </>
                ) : (
                  <>
                    <Send size={16} />
                    {activeTask.report_activity?.sent_to_report_id
                      ? `Update Activity in ${actTargetDate} Report`
                      : `Send Activity to ${actTargetDate} Report`}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Main Tasks & Meetings List View ─────────────────────────────────────────

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-sm)' }}>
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
            <h2 style={{ margin: 0 }}>Tasks, Reminders & Meeting Recorder</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
              Schedule meetings & to-dos, get phone notifications, record up to 2 hours of audio, and send AI notes straight to your daily report
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-outline"
          style={{ fontSize: '0.78rem' }}
          onClick={async () => {
            const granted = await requestNotificationPermission();
            if (granted) {
              await fireImmediateNotification(
                'Phone Reminders Enabled',
                'Scheduled tasks and meetings will notify your phone at their scheduled time.',
              );
              showBanner('ok', 'Phone notification permission granted and test notification sent.');
            } else {
              showBanner('err', 'Notification permission was not granted by the device/browser.');
            }
          }}
        >
          <Bell size={14} /> Enable / Test Phone Notifications
        </button>
      </div>

      {banner && (
        <div
          style={{
            padding: 'var(--space-sm) var(--space-md)',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-sm)',
            fontSize: '0.875rem',
            background: banner.type === 'ok' ? 'var(--color-success-light)' : 'var(--color-danger-light)',
            color: banner.type === 'ok' ? 'var(--color-success)' : 'var(--color-danger)',
            border: `1px solid ${banner.type === 'ok' ? 'var(--color-success-border)' : 'var(--color-danger-border)'}`,
          }}
        >
          {banner.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Quick-Add Scheduled Task / Meeting Card */}
      <div className="card">
        <div className="card-header">
          <h3 style={{ margin: 0, fontSize: '0.95rem' }}>Add Scheduled Meeting or To-Do Item</h3>
        </div>
        <div className="card-body">
          <form onSubmit={handleCreateTask} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
            <div style={{ display: 'flex', gap: 'var(--space-sm)', flexWrap: 'wrap' }}>
              <input
                type="text"
                className="input"
                placeholder='e.g. "Meeting with traffic department tomorrow at 11:00AM" (date & time auto-detected if typed)'
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                style={{ flex: 1, minWidth: '240px' }}
              />
              <button type="submit" className="btn btn-primary" disabled={isCreating || !newTitle.trim()}>
                <Plus size={16} /> {isCreating ? 'Adding...' : 'Add Item'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-sm)', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <label style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Type:</label>
                <select
                  className="input"
                  value={newCategory}
                  onChange={e => setNewCategory(e.target.value as TaskCategory)}
                  style={{ fontSize: '0.8rem', padding: '4px 8px', width: 'auto' }}
                >
                  <option value="meeting">Meeting</option>
                  <option value="todo">To-Do</option>
                  <option value="reminder">Reminder</option>
                  <option value="inspection">Field Inspection</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar size={14} style={{ color: 'var(--color-text-tertiary)' }} />
                <input
                  type="date"
                  className="input"
                  value={newDate}
                  onChange={e => setNewDate(e.target.value)}
                  style={{ fontSize: '0.8rem', padding: '4px 8px', width: 'auto' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={14} style={{ color: 'var(--color-text-tertiary)' }} />
                <input
                  type="time"
                  className="input"
                  value={newTime}
                  onChange={e => setNewTime(e.target.value)}
                  style={{ fontSize: '0.8rem', padding: '4px 8px', width: 'auto' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Bell size={14} style={{ color: newNotify ? 'var(--color-accent)' : 'var(--color-text-tertiary)' }} />
                <select
                  className="input"
                  value={newNotify ? String(newNotifyBefore) : 'off'}
                  onChange={e => {
                    if (e.target.value === 'off') {
                      setNewNotify(false);
                    } else {
                      setNewNotify(true);
                      setNewNotifyBefore(parseInt(e.target.value, 10));
                    }
                  }}
                  style={{ fontSize: '0.8rem', padding: '4px 8px', width: 'auto' }}
                >
                  <option value="0">Notify at exact time</option>
                  <option value="15">Notify 15m before + exact time</option>
                  <option value="30">Notify 30m before + exact time</option>
                  <option value="60">Notify 1h before + exact time</option>
                  <option value="off">No phone notification</option>
                </select>
              </div>
            </div>
          </form>
        </div>
      </div>

      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: 'var(--space-xs)', flexWrap: 'wrap' }}>
        {([
          ['active', `Active (${tasks.filter(t => t.status !== 'completed').length})`],
          ['today', `Today (${tasks.filter(t => t.scheduled_date === todayStr).length})`],
          ['all', `All (${tasks.length})`],
          ['completed', `Completed (${tasks.filter(t => t.status === 'completed').length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`btn ${filter === key ? 'btn-primary' : 'btn-outline'}`}
            style={{ fontSize: '0.8rem', padding: '6px 14px' }}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tasks List */}
      {loading ? (
        <div className="card" style={{ padding: 'var(--space-xl)', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
          <Loader2 size={24} style={{ animation: 'spin 0.8s linear infinite', margin: '0 auto 8px' }} />
          Loading tasks & meetings...
        </div>
      ) : filteredTasks.length === 0 ? (
        <div className="card" style={{ padding: 'var(--space-xl)', textAlign: 'center', color: 'var(--color-text-tertiary)' }}>
          <CheckSquare size={36} style={{ opacity: 0.3, margin: '0 auto 8px' }} />
          <p style={{ margin: 0, fontWeight: 600 }}>No tasks or scheduled meetings in this view</p>
          <p style={{ margin: '4px 0 0', fontSize: '0.8rem' }}>
            Type a meeting or task above — e.g. "Meeting with traffic department tomorrow at 11:00AM"
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
          {filteredTasks.map(task => {
            const checklistCount = task.checklist?.length || 0;
            const checklistDone = (task.checklist || []).filter(c => c.completed).length;
            const hasAINotes = Boolean(task.structured_notes?.overall_goal || task.structured_notes?.what_took_place?.length);
            const sentReportDate = task.report_activity?.sent_to_report_date;

            return (
              <div
                key={task.id}
                className="card"
                style={{
                  cursor: 'pointer',
                  transition: 'all 0.12s ease',
                  borderLeft: `4px solid ${
                    task.status === 'completed'
                      ? 'var(--color-success)'
                      : task.category === 'meeting'
                      ? 'var(--color-accent)'
                      : 'var(--color-warning)'
                  }`,
                }}
                onClick={() => selectTaskForWorkspace(task)}
              >
                <div className="card-body" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-sm)', flex: 1, minWidth: '220px' }}>
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={e => {
                        e.stopPropagation();
                        handleToggleTaskStatus(task);
                      }}
                      style={{
                        marginTop: '2px',
                        color: task.status === 'completed' ? 'var(--color-success)' : 'var(--color-text-secondary)',
                      }}
                    >
                      {task.status === 'completed' ? <CheckSquare size={20} /> : <Square size={20} />}
                    </button>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{
                        fontWeight: 600,
                        fontSize: '0.95rem',
                        textDecoration: task.status === 'completed' ? 'line-through' : 'none',
                        color: task.status === 'completed' ? 'var(--color-text-tertiary)' : 'var(--color-text-primary)',
                      }}>
                        {task.title}
                      </div>

                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '6px', fontSize: '0.76rem', color: 'var(--color-text-secondary)' }}>
                        {task.scheduled_date && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 500 }}>
                            <Calendar size={12} /> {task.scheduled_date}
                          </span>
                        )}
                        {task.scheduled_time && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600, color: 'var(--color-accent)' }}>
                            <Clock size={12} /> {formatTime12h(task.scheduled_time)}
                          </span>
                        )}
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          {task.notify_enabled ? <Bell size={12} /> : <BellOff size={12} />}
                          {task.notify_enabled ? 'Reminder On' : 'Muted'}
                        </span>
                        {checklistCount > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <ListChecks size={12} /> {checklistDone}/{checklistCount} Follow-Ups
                          </span>
                        )}
                        {hasAINotes && (
                          <span className="badge badge-draft" style={{ fontSize: '0.68rem' }}>
                            AI Notes Saved
                          </span>
                        )}
                        {sentReportDate && (
                          <span className="badge badge-submitted" style={{ fontSize: '0.68rem' }}>
                            In {sentReportDate} Report
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ fontSize: '0.78rem', padding: '5px 10px' }}
                      onClick={e => {
                        e.stopPropagation();
                        selectTaskForWorkspace(task);
                      }}
                    >
                      <Mic size={14} /> Open / Record <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
