import { apiFetch } from './api';
import { supabase } from './supabase';

/**
 * One-slot, in-memory warm copy of a lesson's detail response so the lesson
 * screen can skip its network fetch. Used for a new user's first lesson.
 *
 * The response embeds signed Storage URLs, and the server may hand back a
 * cached URL with as little as 5 minutes of life left. So the copy is only
 * used when every signed URL in it still has MIN_SIGNED_URL_LIFE_MS left;
 * otherwise the lesson screen fetches fresh, exactly as it does without this.
 * The copy is consumed on first read and never survives an app restart.
 */
const MAX_AGE_MS = 10 * 60_000;
const MIN_SIGNED_URL_LIFE_MS = 20 * 60_000;
const SIGNED_URL_MARKER = '/storage/v1/object/sign/';

type Entry = { userId: string; lessonId: string; data: unknown; fetchedAt: number };

let entry: Entry | null = null;
let inFlightKey: string | null = null;

function slotKey(userId: string, lessonId: string): string {
  return `${userId}:${lessonId}`;
}

export function prefetchLessonDetail(userId: string, lessonId: string): void {
  const key = slotKey(userId, lessonId);
  if (inFlightKey === key) return;
  if (
    entry &&
    slotKey(entry.userId, entry.lessonId) === key &&
    Date.now() - entry.fetchedAt < MAX_AGE_MS / 2
  ) {
    return;
  }
  inFlightKey = key;
  void apiFetch(`/lessons/${lessonId}`)
    .then((res) => {
      if (inFlightKey !== key || res.error || !res.data) return;
      entry = { userId, lessonId, data: res.data, fetchedAt: Date.now() };
    })
    .catch(() => {})
    .finally(() => {
      if (inFlightKey === key) inFlightKey = null;
    });
}

/** Returns the warm copy for this lesson if it is still safe to use, else null. */
export async function takePrefetchedLessonDetail<T>(lessonId: string): Promise<T | null> {
  const e = entry;
  if (!e || e.lessonId !== lessonId) return null;
  entry = null;
  if (Date.now() - e.fetchedAt > MAX_AGE_MS) return null;
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user?.id !== e.userId) return null;
  } catch {
    return null;
  }
  if (!signedUrlsLiveFor(e.data, MIN_SIGNED_URL_LIFE_MS)) return null;
  return e.data as T;
}

function signedUrlsLiveFor(value: unknown, minLifeMs: number): boolean {
  const deadlineSec = (Date.now() + minLifeMs) / 1000;
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const v = stack.pop();
    if (typeof v === 'string') {
      if (v.includes(SIGNED_URL_MARKER)) {
        const exp = signedUrlExpSeconds(v);
        if (exp == null || exp < deadlineSec) return false;
      }
    } else if (Array.isArray(v)) {
      stack.push(...v);
    } else if (v && typeof v === 'object') {
      stack.push(...Object.values(v as Record<string, unknown>));
    }
  }
  return true;
}

function signedUrlExpSeconds(url: string): number | null {
  try {
    const token = /[?&]token=([^&#]+)/.exec(url)?.[1];
    const payload = token ? decodeURIComponent(token).split('.')[1] : undefined;
    if (!payload) return null;
    const b64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=')));
    return typeof json?.exp === 'number' ? json.exp : null;
  } catch {
    return null;
  }
}
