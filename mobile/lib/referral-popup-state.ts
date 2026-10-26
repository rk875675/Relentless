import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * State for the post-lesson referral popup (PRD 10.5.8).
 *
 * Two separate concerns live here:
 *
 * 1. A "a lesson was just finished" signal. Returning from a lesson is a bare
 *    `router.back()` with no params, so Home has no way to tell a post-lesson
 *    return from a plain tab switch. This mirrors `pending-deltas.ts`: the
 *    signal is deliberately in-memory, so it cannot survive an app restart and
 *    the popup only fires on a genuine same-session return.
 *
 * 2. The schedule, which does need to persist. It lives on the device only:
 *    one small key per signed-in user, no server reads or writes, so it costs
 *    nothing per user at any scale.
 *      - after a showing, the next one waits a random 8–10 days
 *      - at most 3 showings per local calendar month (lesson and pack
 *        variants share this cap and the gap)
 *      - none for the rest of the billing period once the user has actually
 *        sent their code from the iOS share sheet
 *
 * A finished lesson pack is a separate in-memory signal. Home shows the pack
 * variant instead of the lesson variant for that return. Same schedule.
 */

const MAX_SHOWINGS_PER_MONTH = 3;
const MIN_GAP_DAYS = 8;
const MAX_GAP_DAYS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Used when the server has no period end (it always should for a paid user). */
const FALLBACK_SHARED_SUPPRESS_DAYS = 30;

let _lessonJustCompleted = false;
/** Set instead of the lesson signal when this completion finished the pack. */
let _packJustCompleted: { title: string | null } | null = null;
/** One-shot: popup asked the invite screen to mint (if needed) and open Share. */
let _autoshareArmed = false;

/** Called from the lesson screen once a completion has been recorded. */
export function markLessonCompletedForReferral(): void {
  _lessonJustCompleted = true;
}

/** Pack finish replaces the lesson popup for this return home. */
export function markPackCompletedForReferral(pack: { title: string | null }): void {
  _lessonJustCompleted = false;
  _packJustCompleted = { title: pack.title };
}

/** Destructive read. Null when this return is not a pack finish. */
export function takePackCompletedForReferral(): { title: string | null } | null {
  const value = _packJustCompleted;
  _packJustCompleted = null;
  return value;
}

/**
 * Destructive read: the signal represents one specific return to Home, so it
 * is spent whether or not the popup ends up showing. If the popup yields to a
 * higher-priority prompt, the next completed lesson produces a fresh signal.
 */
export function takeLessonCompletedForReferral(): boolean {
  const value = _lessonJustCompleted;
  _lessonJustCompleted = false;
  return value;
}

/** Test/sign-out helper — keeps a stale signal from leaking across accounts. */
export function clearLessonCompletedForReferral(): void {
  _lessonJustCompleted = false;
  _packJustCompleted = null;
  _autoshareArmed = false;
}

/** Home popup: next mount of the invite screen should create a code and Share. */
export function armReferralAutoshare(): void {
  _autoshareArmed = true;
}

/** Destructive read — spent on the first invite-screen attempt, success or not. */
export function takeReferralAutoshare(): boolean {
  const value = _autoshareArmed;
  _autoshareArmed = false;
  return value;
}

function popupKey(userId: string): string {
  return `relentless:referral_popup_shown:${userId}`;
}

/** Local calendar month, since the cap is described to the user in their terms. */
function currentMonthKey(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

type PopupRecord = {
  /** Month the count belongs to, `YYYY-MM`. */
  ym: string;
  /** Showings in `ym`. */
  count: number;
  /** Epoch ms before which the popup must not show again. */
  nextAt?: number;
  /** Epoch ms until which the user has already shared this period. */
  sharedUntil?: number;
};

const RECORD_KEYS = new Set(['ym', 'count', 'nextAt', 'sharedUntil']);

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Strict shape check: unknown keys or wrong types reject the whole record.
 * Records written before `nextAt`/`sharedUntil` existed (`{ ym, count }`) still
 * parse, so upgrading does not reset anyone's monthly count.
 */
function parseRecord(raw: string): PopupRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  if (Object.keys(obj).some((k) => !RECORD_KEYS.has(k))) return null;
  if (typeof obj.ym !== 'string' || !/^\d{4}-\d{2}$/.test(obj.ym)) return null;
  if (!isFiniteNumber(obj.count) || obj.count < 0) return null;
  if (obj.nextAt !== undefined && !isFiniteNumber(obj.nextAt)) return null;
  if (obj.sharedUntil !== undefined && !isFiniteNumber(obj.sharedUntil)) return null;
  return {
    ym: obj.ym,
    count: obj.count,
    ...(obj.nextAt !== undefined ? { nextAt: obj.nextAt as number } : {}),
    ...(obj.sharedUntil !== undefined ? { sharedUntil: obj.sharedUntil as number } : {}),
  };
}

/**
 * A storage failure deliberately PROPAGATES so the caller decides how to fail.
 * Only an absent or malformed value counts as "no record".
 */
async function loadRecord(userId: string): Promise<PopupRecord | null> {
  const raw = await AsyncStorage.getItem(popupKey(userId));
  if (!raw) return null;
  return parseRecord(raw);
}

async function saveRecord(userId: string, record: PopupRecord): Promise<void> {
  await AsyncStorage.setItem(popupKey(userId), JSON.stringify(record));
}

function randomGapMs(): number {
  const days = MIN_GAP_DAYS + Math.random() * (MAX_GAP_DAYS - MIN_GAP_DAYS);
  return Math.round(days * DAY_MS);
}

/**
 * Whether the popup may show now.
 *
 * Fails CLOSED if the record cannot be read: a broken store must not turn the
 * popup into something that fires after every lesson. A malformed record is
 * treated as no history — it self-heals on the next write, so it costs at most
 * one extra showing rather than uncapping it.
 */
export async function canShowReferralPopup(userId: string): Promise<boolean> {
  try {
    const record = await loadRecord(userId);
    if (!record) return true;
    const now = Date.now();
    if (record.sharedUntil !== undefined && now < record.sharedUntil) return false;
    if (record.nextAt !== undefined && now < record.nextAt) return false;
    if (record.ym === currentMonthKey() && record.count >= MAX_SHOWINGS_PER_MONTH) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Spends one showing and schedules the next one 8–10 days out. Called only once
 * the popup is actually presented — dismissing and tapping through both count
 * the same, and yielding to another prompt costs nothing.
 */
export async function recordReferralPopupShown(userId: string): Promise<void> {
  try {
    const ym = currentMonthKey();
    const record = await loadRecord(userId);
    const count = record && record.ym === ym ? record.count + 1 : 1;
    await saveRecord(userId, {
      ym,
      count,
      nextAt: Date.now() + randomGapMs(),
      ...(record?.sharedUntil !== undefined ? { sharedUntil: record.sharedUntil } : {}),
    });
  } catch {
    // A failed write would re-offer the popup next lesson. Acceptable: the
    // server-side eligibility check and the give-slot cap still bound it.
  }
}

/**
 * The user sent their code from the share sheet. No more popups until their
 * current billing period ends (`period_end` from /referral/eligibility).
 */
export async function recordReferralCodeShared(
  userId: string,
  periodEnd: string | null,
): Promise<void> {
  try {
    const now = Date.now();
    const parsedEnd = periodEnd ? Date.parse(periodEnd) : NaN;
    const sharedUntil =
      Number.isFinite(parsedEnd) && parsedEnd > now
        ? parsedEnd
        : now + FALLBACK_SHARED_SUPPRESS_DAYS * DAY_MS;
    const record = await loadRecord(userId);
    const ym = currentMonthKey();
    await saveRecord(userId, {
      ym: record?.ym ?? ym,
      count: record?.count ?? 0,
      ...(record?.nextAt !== undefined ? { nextAt: record.nextAt } : {}),
      sharedUntil,
    });
  } catch {
    // Worst case the popup is offered once more after its normal gap.
  }
}
