/**
 * Device-local calendar date (YYYY-MM-DD) for program / catch-up logic.
 */
export function getDeviceLocalCalendarYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Whole calendar days from today (device-local) to a YYYY-MM-DD date; negative
 * when past, null when unparseable. Computed on UTC day numbers so DST shifts
 * can't round a count up or down.
 */
export function calendarDaysUntilYmd(ymd: string | null | undefined): number | null {
  const m = ymd ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd) : null;
  if (!m) return null;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const target = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((target - today) / 86400000);
}

/** Send on Home-tab requests so the server sets `program_start_date` on first visit. */
export const HOME_PROGRAM_ANCHOR_HEADERS = {
  'X-Program-Anchor': 'home',
} as const;
