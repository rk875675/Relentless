export type ReminderSlot = "main" | "last_chance";

export const DEFAULT_MAIN_HOUR = 8;
export const LAST_CHANCE_HOUR = 20;
/** Last chance only when the main reminder already went out before 6pm. */
export const LAST_CHANCE_IF_MAIN_BEFORE = 18;
const OFFSET_MS = 23.5 * 60 * 60 * 1000;

export type ReminderFacts = {
  slot: ReminderSlot;
  trial: boolean;
  lessonCount: number;
  programDay: number | null;
  packTitle: string | null;
  streak: number;
  lastActivityDate: string | null;
  localDate: string;
  freezeUsedOn: string | null;
  lastTemplateKey: string | null;
};

export type ReminderCopy = {
  templateKey: string;
  body: string;
};

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "vs"]);

/** Pack title for the middle of a sentence. The part before a colon, not in all caps. */
export function shortPackTitle(title: string | null | undefined): string | null {
  const full = (title ?? "").trim().replace(/\s+/g, " ");
  if (!full) return null;
  const beforeColon = full.split(/:\s/)[0]?.trim() ?? full;
  const short = (beforeColon.length >= 3 ? beforeColon : full).slice(0, 48);
  if (!/[A-Z]/.test(short) || short !== short.toUpperCase()) return short;
  return short
    .toLowerCase()
    .split(" ")
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

export function calendarDaysBetween(lastDate: string, localDate: string): number {
  const a = Date.parse(lastDate + "T00:00:00Z");
  const b = Date.parse(localDate + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/** Monday of the calendar week that contains this YYYY-MM-DD, as YYYY-MM-DD. */
export function mondayOf(ymd: string): string {
  const [y, m, d] = ymd.split("-").map((part) => Number(part));
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  const weekday = dt.getUTCDay();
  const delta = weekday === 0 ? 6 : weekday - 1;
  dt.setUTCDate(dt.getUTCDate() - delta);
  return dt.toISOString().slice(0, 10);
}

/** This week's freeze is unused. Weeks start Monday, matching the streak rule. */
export function freezeIsAvailable(usedOn: string | null, localDate: string): boolean {
  if (!usedOn) return true;
  return mondayOf(usedOn) < mondayOf(localDate);
}

/**
 * The stored streak still covers today: they trained yesterday, or the one
 * missed day can still be covered by this week's freeze.
 */
export function streakIsAlive(
  lastActivityDate: string | null,
  localDate: string,
  freezeAvailable: boolean,
): boolean {
  if (!lastActivityDate) return false;
  const days = calendarDaysBetween(lastActivityDate, localDate);
  if (days < 0) return false;
  if (days <= 1) return true;
  return days === 2 && freezeAvailable;
}

export function zonedHour(date: Date, timeZone: string): number | null {
  try {
    const raw = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      hour12: false,
    }).format(date);
    const hour = parseInt(raw, 10);
    if (Number.isNaN(hour)) return null;
    return hour === 24 ? 0 : hour;
  } catch {
    return null;
  }
}

/**
 * Hour of the main reminder.
 * A time they picked wins. Otherwise about 23.5 hours after the last real
 * session, kept inside 7am–8pm. Otherwise 8am.
 */
export function resolveMainHour(
  reminderHour: number | null,
  lastCompletedAt: Date | null,
  timeZone: string,
): number {
  if (reminderHour != null && reminderHour >= 0 && reminderHour <= 23) return reminderHour;
  if (lastCompletedAt && !Number.isNaN(lastCompletedAt.getTime())) {
    const hour = zonedHour(new Date(lastCompletedAt.getTime() + OFFSET_MS), timeZone);
    if (hour != null && hour >= 7 && hour <= LAST_CHANCE_HOUR) return hour;
  }
  return DEFAULT_MAIN_HOUR;
}

/** Which send this local hour is, if any. Quiet once today's session is done. */
export function slotForHour(
  localHour: number,
  mainHour: number,
  completedToday: boolean,
): ReminderSlot | null {
  if (completedToday) return null;
  if (localHour === mainHour) return "main";
  if (localHour === LAST_CHANCE_HOUR && mainHour < LAST_CHANCE_IF_MAIN_BEFORE) return "last_chance";
  return null;
}

type Variant = { key: string; body: string };

function pick(variants: Variant[], lastKey: string | null): ReminderCopy {
  const found = variants.findIndex((variant) => variant.key === lastKey);
  const index = found === -1 ? 0 : (found + 1) % variants.length;
  const chosen = variants[index] ?? variants[0];
  return { templateKey: chosen.key, body: chosen.body };
}

function gapDays(facts: ReminderFacts): number | null {
  if (!facts.lastActivityDate) return null;
  const gap = calendarDaysBetween(facts.lastActivityDate, facts.localDate);
  return gap < 0 ? null : gap;
}

/** No real session yet. Day 1 with lessons already done uses the regular lines. */
function isFirstSession(facts: ReminderFacts): boolean {
  return facts.trial && facts.lessonCount <= 0;
}

function morningLines(day: number, pack: string, gap: number | null): Variant[] {
  const onSchedule: Variant[] = [
    { key: "sched_this", body: `This is day ${day} of ${pack}.` },
    { key: "sched_minutes", body: `Day ${day} of ${pack} takes a few minutes.` },
    { key: "sched_in", body: `In ${pack}, today is day ${day}.` },
    { key: "sched_continue", body: `Continue at day ${day} of ${pack}.` },
    { key: "sched_next", body: `The next session is day ${day} of ${pack}.` },
  ];
  if (gap === 1) {
    return [
      { key: "sched_yesterday", body: `You did a session yesterday. Day ${day} of ${pack} is next.` },
      ...onSchedule,
    ];
  }
  if (gap != null && gap >= 2 && gap <= 3) {
    return [
      { key: "miss_short_since", body: `${gap} days since the last session. Day ${day} of ${pack} is next.` },
      { key: "miss_short_still", body: `${pack} is still on day ${day}.` },
      { key: "miss_short_last", body: `Last session was ${gap} days ago. Next is day ${day} of ${pack}.` },
      { key: "miss_short_unfinished", body: `Day ${day} of ${pack} is still unfinished after ${gap} days.` },
    ];
  }
  if (gap != null && gap >= 4) {
    return [
      { key: "miss_long_since", body: `${gap} days since the last session. Day ${day} of ${pack} is still next.` },
      { key: "miss_long_left", body: `${pack} left off at day ${day}.` },
      { key: "miss_long_open", body: `Open day ${day} of ${pack}.` },
      { key: "miss_long_where", body: `Where you left off in ${pack} is day ${day}.` },
    ];
  }
  return onSchedule;
}

function eveningLines(day: number, pack: string, streak: number | null, freeze: boolean, gap: number | null): Variant[] {
  if (streak != null && freeze) {
    return [
      { key: "eve_streak_count", body: `The streak is ${streak} days. Day ${day} of ${pack} isn't done.` },
      { key: "eve_freeze_left", body: `A streak freeze is left, and day ${day} of ${pack} isn't done.` },
      { key: "eve_next_streak", body: `Next is day ${day} of ${pack}, on a ${streak}-day streak.` },
      { key: "eve_freeze_unused", body: `This week's streak freeze is unused, and ${pack} is on day ${day}.` },
    ];
  }
  if (streak != null && !freeze && gap === 1) {
    return [
      { key: "eve_freeze_used", body: `This week's streak freeze is already used, and day ${day} of ${pack} isn't done.` },
      { key: "eve_skip", body: `Skip day ${day} of ${pack} tonight and the ${streak}-day streak ends.` },
      { key: "eve_freeze_spent", body: `Day ${day} of ${pack} isn't done, and the streak freeze is used.` },
    ];
  }
  return [
    { key: "eve_not_done", body: `Day ${day} of ${pack} isn't done yet.` },
    { key: "eve_still", body: `${pack} is still on day ${day} tonight.` },
    { key: "eve_leave", body: `Leave a few minutes tonight for day ${day} of ${pack}.` },
    { key: "eve_8pm", body: `It's 8pm, and day ${day} of ${pack} isn't done.` },
    { key: "eve_minutes", body: `A few minutes is enough for day ${day} of ${pack}.` },
    { key: "eve_tonight", body: `Tonight, do day ${day} of ${pack}.` },
  ];
}

/**
 * One line for the morning reminder or the 8pm note.
 * A number is always named: program day plus pack, days since a session, or the streak.
 * The streak and the streak freeze are mentioned only while the streak is still alive.
 */
export function resolveReminderCopy(facts: ReminderFacts): ReminderCopy {
  const pack = shortPackTitle(facts.packTitle);
  const day = facts.programDay != null && facts.programDay >= 1 ? facts.programDay : null;
  const firstSession = isFirstSession(facts);
  const freezeAvailable = freezeIsAvailable(facts.freezeUsedOn, facts.localDate);
  const alive = streakIsAlive(facts.lastActivityDate, facts.localDate, freezeAvailable);
  const streak = alive && facts.streak >= 2 ? facts.streak : null;
  const gap = gapDays(facts);
  const last = facts.lastTemplateKey;

  if (!pack || !day) {
    if (facts.slot === "last_chance") {
      return pick([
        { key: "eve_plain_not_done", body: "Tonight's session isn't done yet." },
        { key: "eve_plain_minutes", body: "A few minutes is enough for tonight's session." },
        { key: "eve_plain_evening", body: "It's evening, and today's session isn't done." },
      ], last);
    }
    if (firstSession) {
      return pick([
        { key: "first_ready_plain", body: "The first session is ready." },
        { key: "first_start_plain", body: "Start with one short session." },
        { key: "first_minutes_plain", body: "The first session takes a few minutes." },
      ], last);
    }
    return pick([
      { key: "morn_ready", body: "A session is ready." },
      { key: "morn_minutes", body: "The session takes a few minutes." },
      { key: "morn_none", body: "No session is done yet today." },
    ], last);
  }

  if (facts.slot === "main" && firstSession) {
    return pick([
      { key: "first_ready", body: "The first session is ready." },
      { key: "first_start", body: `Start with day ${day} of ${pack}.` },
      { key: "first_minutes", body: `Day ${day} of ${pack} takes a few minutes.` },
      { key: "first_not_started", body: `${pack} hasn't been started.` },
      { key: "first_short", body: `One short session starts ${pack}.` },
    ], last);
  }

  if (facts.slot === "main") {
    return pick(morningLines(day, pack, gap), last);
  }

  return pick(eveningLines(day, pack, streak, alive && freezeAvailable, gap), last);
}
