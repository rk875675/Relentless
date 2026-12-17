import type { Weekday, Ymd } from './types';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;

const WEEKDAY_FULL: Record<Weekday, string> = {
  Mon: 'MONDAY',
  Tue: 'TUESDAY',
  Wed: 'WEDNESDAY',
  Thu: 'THURSDAY',
  Fri: 'FRIDAY',
  Sat: 'SATURDAY',
  Sun: 'SUNDAY',
};

function parseYmd(ymd: Ymd): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** "MAR 5" */
export function monthDayUpper(ymd: Ymd): string {
  const p = parseYmd(ymd);
  if (!p || p.m < 1 || p.m > 12) return ymd;
  return `${MONTHS[p.m - 1]} ${p.d}`;
}

/** Day of month, e.g. 5. */
export function dayOfMonth(ymd: Ymd): number | null {
  return parseYmd(ymd)?.d ?? null;
}

/** "THURSDAY" */
export function weekdayFullUpper(weekday: Weekday): string {
  return WEEKDAY_FULL[weekday] ?? String(weekday).toUpperCase();
}

/** Whole calendar days from `from` to `to` (both YYYY-MM-DD), timezone-free. */
export function diffDays(from: Ymd, to: Ymd): number | null {
  const a = parseYmd(from);
  const b = parseYmd(to);
  if (!a || !b) return null;
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
}
