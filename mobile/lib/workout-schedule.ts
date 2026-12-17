/**
 * The time the person picked for their daily session reminder.
 *
 * The server sends it (push-reminders). This module stores the choice on the
 * device, registers the push token with that hour, and cancels any older
 * on-device alarm so a finished session stays quiet.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { registerForPushNotifications, requestNotificationPermission } from './push-notifications';

const STORAGE_KEY = '@relentless/workout_schedule';
const SYNC_KEY = '@relentless/workout_schedule_synced';
const NOTIFICATION_KIND = 'workout_schedule';

export type WorkoutSchedule = {
  hour: number;
  minute: number;
  notificationId?: string;
};

export type SetScheduleResult =
  | { ok: true; schedule: WorkoutSchedule }
  | { ok: false; reason: 'permission_denied' | 'error'; message?: string };

export async function loadWorkoutSchedule(): Promise<WorkoutSchedule | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.hour === 'number' &&
      typeof parsed.minute === 'number' &&
      parsed.hour >= 0 &&
      parsed.hour <= 23 &&
      parsed.minute >= 0 &&
      parsed.minute <= 59
    ) {
      return parsed as WorkoutSchedule;
    }
    return null;
  } catch {
    return null;
  }
}

async function cancelLocalReminders(): Promise<void> {
  try {
    const Notifications = await import('expo-notifications');
    const existing = await loadWorkoutSchedule();
    if (existing?.notificationId) {
      await Notifications.cancelScheduledNotificationAsync(existing.notificationId).catch(() => {});
    }
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      all
        .filter((n) => (n.content?.data as { kind?: string } | undefined)?.kind === NOTIFICATION_KIND)
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
    );
  } catch {
    /* the local alarm is best-effort; the server send is the source of truth */
  }
}

/**
 * Asks for notification permission, saves the time on the server, and drops
 * any on-device daily alarm.
 */
export async function setWorkoutSchedule(hour: number, minute: number): Promise<SetScheduleResult> {
  const granted = await requestNotificationPermission();
  if (!granted) return { ok: false, reason: 'permission_denied' };

  const registered = await registerForPushNotifications({ hour, minute });
  if (!registered.ok) {
    return {
      ok: false,
      reason: registered.reason === 'permission_denied' ? 'permission_denied' : 'error',
      message: registered.message,
    };
  }

  await cancelLocalReminders();
  const schedule: WorkoutSchedule = { hour, minute };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(schedule));
  await AsyncStorage.setItem(SYNC_KEY, `${hour}:${minute}`);
  return { ok: true, schedule };
}

/** Cancels a leftover on-device alarm and clears the stored choice. */
export async function clearWorkoutSchedule(): Promise<void> {
  await cancelLocalReminders();
  await AsyncStorage.multiRemove([STORAGE_KEY, SYNC_KEY]).catch(() => {});
}

/**
 * One-time handoff for people who already had an on-device alarm. Uploads
 * that time, then cancels the local alarm so it cannot fire after a session.
 */
export async function syncStoredReminderToServer(): Promise<void> {
  const schedule = await loadWorkoutSchedule();
  if (!schedule) {
    await cancelLocalReminders();
    return;
  }
  const stamp = `${schedule.hour}:${schedule.minute}`;
  const synced = await AsyncStorage.getItem(SYNC_KEY);
  if (synced !== stamp) {
    const registered = await registerForPushNotifications({
      hour: schedule.hour,
      minute: schedule.minute,
    });
    if (!registered.ok) return;
    await AsyncStorage.setItem(SYNC_KEY, stamp);
  }
  await cancelLocalReminders();
}
