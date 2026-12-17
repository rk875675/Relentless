// Pure calendar helpers on `YYYY-MM-DD` strings. All arithmetic is UTC epoch-day
// math, so the machine's local timezone / DST can never shift a date.

export type Ymd = string;

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Parse a strict `YYYY-MM-DD` (real calendar date) into numeric parts. Throws on bad input. */
export function parseYmd(s: Ymd): { y: number; m: number; d: number } {
  const match = YMD_RE.exec(s);
  if (!match) throw new RangeError(`Invalid YYYY-MM-DD date: ${s}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (formatYmd(y, m, d) !== s) throw new RangeError(`Invalid calendar date: ${s}`);
  return { y, m, d };
}

/** Format numeric parts as `YYYY-MM-DD`, normalising overflow (e.g. month 13). */
export function formatYmd(y: number, m: number, d: number): Ymd {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d); // setUTCFullYear avoids the 0-99 => 1900s quirk of Date.UTC
  const yy = String(t.getUTCFullYear()).padStart(4, "0");
  const mm = String(t.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(t.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** Days since 1970-01-01 (UTC) for a `YYYY-MM-DD`. */
export function toEpochDay(s: Ymd): number {
  const { y, m, d } = parseYmd(s);
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return Math.round(t.getTime() / MS_PER_DAY);
}

export function fromEpochDay(n: number): Ymd {
  const t = new Date(n * MS_PER_DAY);
  return formatYmd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function addDays(s: Ymd, n: number): Ymd {
  return fromEpochDay(toEpochDay(s) + n);
}

/** `b - a` in whole days (positive when b is later). */
export function daysBetween(a: Ymd, b: Ymd): number {
  return toEpochDay(b) - toEpochDay(a);
}

/** Monday = 0 .. Sunday = 6. 1970-01-01 was a Thursday (3). */
export function weekdayMon0(s: Ymd): number {
  return (((toEpochDay(s) + 3) % 7) + 7) % 7;
}

/** The Monday (`YYYY-MM-DD`) of the calendar week containing `s`. */
export function mondayOf(s: Ymd): Ymd {
  return addDays(s, -weekdayMon0(s));
}

export function isYmd(s: string): boolean {
  try {
    parseYmd(s);
    return true;
  } catch {
    return false;
  }
}
