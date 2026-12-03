/**
 * Daily Reporter V3 — Scheduled Task & Meeting Notification Service
 *
 * Delivers time-based reminders on both:
 * 1. Android Phone (Samsung Galaxy S25 Ultra APK) via @capacitor/local-notifications
 *    (schedules native Android OS alarms that fire even if the app is backgrounded or closed).
 * 2. Desktop / Web Browser via the Web Notification API + an active in-app check loop.
 */

import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { TaskItem } from '@/types';

const FIRED_STORAGE_KEY = 'dr_v3_fired_task_notifications';

/** Deterministic 31-bit integer ID from a task UUID + offset so Capacitor can update/cancel it */
function hashNotificationId(taskId: string, suffix: string = 'main'): number {
  const input = `${taskId}:${suffix}`;
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 2147483000 + 1;
}

/** Convert YYYY-MM-DD and HH:MM (24h) into a Date object in local time */
export function getTaskScheduledDate(task: Pick<TaskItem, 'scheduled_date' | 'scheduled_time'>): Date | null {
  if (!task.scheduled_date || !task.scheduled_time) return null;
  const dateParts = task.scheduled_date.split('-').map(Number);
  const timeParts = task.scheduled_time.split(':').map(Number);
  if (dateParts.length !== 3 || timeParts.length < 2) return null;
  const [year, month, day] = dateParts;
  const [hour, minute] = timeParts;
  if (isNaN(year) || isNaN(month) || isNaN(day) || isNaN(hour) || isNaN(minute)) return null;
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

/** Format 24h HH:MM string into 12-hour AM/PM display */
export function formatTime12h(time24: string): string {
  if (!time24 || !time24.includes(':')) return time24;
  const [hStr, mStr] = time24.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(h) || isNaN(m)) return time24;
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Request notification permission on Android (Capacitor) or Web/Desktop */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display === 'granted') return true;
      const requested = await LocalNotifications.requestPermissions();
      console.debug('[Notifications] Capacitor permission result:', requested.display);
      return requested.display === 'granted';
    }

    if ('Notification' in window) {
      if (Notification.permission === 'granted') return true;
      if (Notification.permission !== 'denied') {
        const res = await Notification.requestPermission();
        console.debug('[Notifications] Web Notification permission result:', res);
        return res === 'granted';
      }
    }
  } catch (err) {
    console.warn('[Notifications] Permission check failed:', err);
  }
  return false;
}

/** Schedule or update native Android + Web notifications for all pending tasks */
export async function syncTaskNotifications(tasks: TaskItem[]): Promise<void> {
  const now = Date.now();

  if (Capacitor.isNativePlatform()) {
    try {
      const hasPerm = await requestNotificationPermission();
      if (!hasPerm) {
        console.warn('[Notifications] Native notification permission not granted.');
        return;
      }

      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length > 0) {
        await LocalNotifications.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
      }

      const toSchedule: {
        id: number;
        title: string;
        body: string;
        schedule: { at: Date; allowWhileIdle: boolean };
        extra: { taskId: string };
      }[] = [];

      for (const task of tasks) {
        if (!task.notify_enabled || task.status === 'completed') continue;
        const targetDate = getTaskScheduledDate(task);
        if (!targetDate) continue;

        const timeDisplay = formatTime12h(task.scheduled_time);

        // 1. Advance reminder (if notify_minutes_before > 0)
        if (task.notify_minutes_before > 0) {
          const advanceDate = new Date(targetDate.getTime() - task.notify_minutes_before * 60_000);
          if (advanceDate.getTime() > now + 5_000) {
            toSchedule.push({
              id: hashNotificationId(task.id, 'advance'),
              title: `Upcoming in ${task.notify_minutes_before} min: ${task.title}`,
              body: `Scheduled for ${timeDisplay}. Tap to open notes & meeting recorder.`,
              schedule: { at: advanceDate, allowWhileIdle: true },
              extra: { taskId: task.id },
            });
          }
        }

        // 2. Exact time reminder
        if (targetDate.getTime() > now + 5_000) {
          toSchedule.push({
            id: hashNotificationId(task.id, 'exact'),
            title: `Reminder: ${task.title}`,
            body: `Scheduled for ${timeDisplay}. Tap to take notes or record audio.`,
            schedule: { at: targetDate, allowWhileIdle: true },
            extra: { taskId: task.id },
          });
        }
      }

      if (toSchedule.length > 0) {
        await LocalNotifications.schedule({ notifications: toSchedule });
        console.debug(`[Notifications] Scheduled ${toSchedule.length} native phone notifications.`);
      }
    } catch (err) {
      console.error('[Notifications] Failed to sync Capacitor notifications:', err);
    }
  }
}

/** Send an immediate test or due notification */
export async function fireImmediateNotification(title: string, body: string, taskId?: string): Promise<void> {
  try {
    if (Capacitor.isNativePlatform()) {
      const hasPerm = await requestNotificationPermission();
      if (hasPerm) {
        await LocalNotifications.schedule({
          notifications: [
            {
              id: Math.floor(Math.random() * 100000) + 1,
              title,
              body,
              schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true },
              extra: { taskId: taskId || '' },
            },
          ],
        });
        return;
      }
    }

    if ('Notification' in window) {
      const hasPerm = await requestNotificationPermission();
      if (hasPerm) {
        new Notification(title, { body });
      }
    }
  } catch (err) {
    console.warn('[Notifications] Failed to fire immediate notification:', err);
  }
}

/** Check if any scheduled tasks are due right now (used by the in-app poller on Desktop & Web) */
export function checkDueTasksInApp(
  tasks: TaskItem[],
  onDue: (task: TaskItem, label: string) => void,
): void {
  const now = Date.now();
  let firedMap: Record<string, boolean> = {};
  try {
    firedMap = JSON.parse(localStorage.getItem(FIRED_STORAGE_KEY) || '{}');
  } catch {
    firedMap = {};
  }

  let changed = false;
  for (const task of tasks) {
    if (!task.notify_enabled || task.status === 'completed') continue;
    const targetDate = getTaskScheduledDate(task);
    if (!targetDate) continue;

    // Check advance window
    if (task.notify_minutes_before > 0) {
      const advKey = `${task.id}:adv:${task.scheduled_date}:${task.scheduled_time}:${task.notify_minutes_before}`;
      const advTime = targetDate.getTime() - task.notify_minutes_before * 60_000;
      if (!firedMap[advKey] && now >= advTime && now <= advTime + 5 * 60_000) {
        firedMap[advKey] = true;
        changed = true;
        const msg = `Upcoming in ${task.notify_minutes_before} min (${formatTime12h(task.scheduled_time)})`;
        fireImmediateNotification(`Upcoming: ${task.title}`, msg, task.id);
        onDue(task, msg);
      }
    }

    // Check exact time window (within 5 minutes of scheduled time)
    const exactKey = `${task.id}:exact:${task.scheduled_date}:${task.scheduled_time}`;
    const exactTime = targetDate.getTime();
    if (!firedMap[exactKey] && now >= exactTime && now <= exactTime + 5 * 60_000) {
      firedMap[exactKey] = true;
      changed = true;
      const msg = `Scheduled now (${formatTime12h(task.scheduled_time)})`;
      fireImmediateNotification(`Reminder: ${task.title}`, msg, task.id);
      onDue(task, msg);
    }
  }

  if (changed) {
    try {
      localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(firedMap));
    } catch (err) {
      console.warn('[Notifications] Could not persist fired notification state:', err);
    }
  }
}
