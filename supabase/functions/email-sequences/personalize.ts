/**
 * Turns what the database knows about a person (email_seq_contexts) into the
 * fields an email template can use. Plain TypeScript so the tests run under Node.
 *
 * Fields available to copy:
 *   first_name, sport, is_runner, competition_word ("race" / "game" / "match" / "meet" / "tournament" / "competition")
 *   plan ("monthly" / "annual"), plan_period ("month" / "year")
 *   access_end_date ("Tuesday, November 4"), access_end_short ("Tuesday" / "November 14")
 *   access_end_relative ("today" / "tomorrow" / "on Tuesday" / "on November 14"), days_left
 *   lessons_done, lessons_label ("1 lesson" / "4 lessons"), current_streak
 *   program_name (their current pack as the app titles it, only while it's live), coach_name (that pack's coach)
 *   program_short (the pack title for sentences: before any colon, and not in all caps)
 *   pack_lessons_total, pack_lessons_done (lessons in that pack, and how many they've finished)
 *   next_lesson (the first lesson in the pack they haven't done), next_lesson_length ("about 4 minutes")
 *   race_days, race_when ("tomorrow" / "in 12 days"), days_since_signup
 *   trial_only (had a free trial and never paid), program_count, coach_count
 *   offer_code, offer_period, offer_discount (only when an offer code is set)
 *
 * pack_photo_url is also set, for the [pack] card in render.ts. It isn't meant for copy.
 */

import type { TemplateContext } from "./template.ts";

export type RawContext = {
  email?: string | null;
  display_name?: string | null;
  sport?: string | null;
  competition_date?: string | null;
  program_name?: string | null;
  coach_name?: string | null;
  pack_photo_url?: string | null;
  pack_lessons_total?: number | null;
  pack_lessons_done?: number | null;
  next_lesson_title?: string | null;
  next_lesson_seconds?: number | null;
  product_id?: string | null;
  access_ends_at?: string | null;
  lessons_done?: number | null;
  current_streak?: number | null;
  paid_ever?: boolean | null;
  started_with_free_trial?: boolean | null;
  program_count?: number | null;
  coach_count?: number | null;
  signed_up_at?: string | null;
};

export type OfferSettings = {
  offer_code_monthly: string | null;
  offer_code_annual: string | null;
  offer_discount_label: string;
};

const DAY_MS = 86_400_000;

const RUNNER = /(track|cross[\s-]?country|\bxc\b|\btf\b|t&f|running|runner|\brun\b|marathon|\b5k\b|\b10k\b|\bmile\b|distance|steeple|hurdle)/i;

export function isRunner(sport: string | null | undefined): boolean {
  return !!sport && RUNNER.test(sport);
}

// Checked in order, after running. The sport field is a list like
// "Track & Field, Cross Country" or free text.
const COMPETITION_WORDS: [RegExp, string][] = [
  [/(swim|diving)/i, "meet"],
  [/(triathlon|rowing|crew|cycling|biking|hyrox|sailing|spartan|kayak|canoe|ski)/i, "race"],
  [/(wrestl|tennis|padel|squash|badminton|pickleball|boxing|fencing|karate|jiu[\s-]?jitsu|judo|taekwondo|\bmma\b|cricket|rugby)/i, "match"],
  [/(soccer|football|basketball|hockey|baseball|softball|volleyball|lacrosse|water polo|handball|netball|esports)/i, "game"],
  [/golf/i, "tournament"],
  [/(gymnast|weightlift|powerlift|cheer)/i, "meet"],
];

/** What the person calls a competition in their sport, for copy like "your next race". */
export function competitionWord(sport: string | null | undefined): string {
  if (isRunner(sport)) return "race";
  const found = COMPETITION_WORDS.find(([pattern]) => pattern.test(sport ?? ""));
  return found ? found[1] : "competition";
}

/** Lesson titles use em dashes ("Box Breathing — Level 1"), which the emails never do. */
export function cleanTitle(title: string | null | undefined): string {
  return (title ?? "").trim().replace(/\s*—\s*/g, ": ").replace(/\s+–\s+/g, ": ");
}

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "vs"]);

/** A pack title for the middle of a sentence: the part before any colon, and not in all caps. */
export function shortTitle(title: string | null | undefined): string {
  const full = cleanTitle(title);
  const beforeColon = full.split(/:\s/)[0].trim();
  const short = beforeColon.length >= 3 ? beforeColon : full;
  if (!/[A-Z]/.test(short) || short !== short.toUpperCase()) return short;
  return short
    .toLowerCase()
    .split(" ")
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

export function lessonLength(seconds: number | null | undefined): string {
  const value = Number(seconds ?? 0);
  if (!(value > 0)) return "a few minutes";
  const minutes = Math.max(1, Math.round(value / 60));
  return minutes === 1 ? "about 1 minute" : `about ${minutes} minutes`;
}

/** First word of the display name, if it looks like a real first name. */
export function firstName(displayName: string | null | undefined): string {
  const word = (displayName ?? "").trim().split(/\s+/)[0] ?? "";
  // Digits, @ or underscores mean a username or an email, not a name.
  if (/[\d@_]/.test(word)) return "";
  const cleaned = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
  if (!/^\p{L}[\p{L}'’-]{0,23}$/u.test(cleaned)) return "";
  const isOneCase = cleaned === cleaned.toLowerCase() || cleaned === cleaned.toUpperCase();
  return isOneCase ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase() : cleaned;
}

export function planOf(productId: string | null | undefined): "monthly" | "annual" | "" {
  const id = (productId ?? "").toLowerCase();
  if (id.includes("annual")) return "annual";
  if (id.includes("monthly")) return "monthly";
  return "";
}

/** Calendar day number of an instant in a time zone, for whole-day differences. */
export function dayNumber(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Math.round(Date.UTC(get("year"), get("month") - 1, get("day")) / DAY_MS);
}

function format(date: Date, timeZone: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, ...options }).format(date);
}

export function chooseOffer(plan: string, offer: OfferSettings): { code: string; period: string } | null {
  if (plan === "annual" && offer.offer_code_annual) return { code: offer.offer_code_annual, period: "year" };
  if (offer.offer_code_monthly) return { code: offer.offer_code_monthly, period: "month" };
  if (offer.offer_code_annual) return { code: offer.offer_code_annual, period: "year" };
  return null;
}

export function buildTemplateContext(
  raw: RawContext,
  options: {
    now: Date;
    timeZone: string;
    offer: OfferSettings;
    // The access end recorded when the person entered the sequence. Preferred
    // over the live entitlement, which can move for unrelated reasons.
    accessEndsAt?: string | null;
  },
): TemplateContext {
  const { now, timeZone, offer } = options;
  const ctx: TemplateContext = {};
  const today = dayNumber(now, timeZone);

  ctx.first_name = firstName(raw.display_name);
  ctx.sport = (raw.sport ?? "").trim();
  ctx.is_runner = isRunner(raw.sport);
  ctx.competition_word = competitionWord(raw.sport);

  const plan = planOf(raw.product_id);
  ctx.plan = plan;
  ctx.plan_period = plan === "annual" ? "year" : plan === "monthly" ? "month" : "";

  const endIso = options.accessEndsAt ?? raw.access_ends_at ?? null;
  const end = endIso ? new Date(endIso) : null;
  if (end && !Number.isNaN(end.getTime())) {
    const diff = dayNumber(end, timeZone) - today;
    const weekday = format(end, timeZone, { weekday: "long" });
    const monthDay = format(end, timeZone, { month: "long", day: "numeric" });
    ctx.access_end_date = format(end, timeZone, { weekday: "long", month: "long", day: "numeric" });
    ctx.access_end_short = diff <= 0 ? "today" : diff === 1 ? "tomorrow" : diff <= 6 ? weekday : monthDay;
    ctx.access_end_relative = diff === 0
      ? "today"
      : diff === 1
      ? "tomorrow"
      : diff > 1 && diff <= 6
      ? `on ${weekday}`
      : `on ${monthDay}`;
    ctx.days_left = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY_MS));
  }

  const lessons = Number(raw.lessons_done ?? 0) || 0;
  ctx.lessons_done = lessons;
  ctx.lessons_label = lessons === 1 ? "1 lesson" : `${lessons} lessons`;
  ctx.current_streak = Number(raw.current_streak ?? 0) || 0;
  ctx.program_name = (raw.program_name ?? "").trim();
  ctx.program_short = shortTitle(raw.program_name);
  ctx.coach_name = (raw.coach_name ?? "").trim();
  ctx.pack_photo_url = (raw.pack_photo_url ?? "").trim();

  // Progress only means something while the pack itself is live.
  const packTotal = ctx.program_name ? Number(raw.pack_lessons_total ?? 0) || 0 : 0;
  ctx.pack_lessons_total = packTotal;
  ctx.pack_lessons_done = Math.min(Number(raw.pack_lessons_done ?? 0) || 0, packTotal);
  ctx.next_lesson = packTotal ? cleanTitle(raw.next_lesson_title) : "";
  ctx.next_lesson_length = ctx.next_lesson ? lessonLength(raw.next_lesson_seconds) : "";

  if (raw.competition_date && /^\d{4}-\d{2}-\d{2}$/.test(raw.competition_date)) {
    const [y, m, d] = raw.competition_date.split("-").map(Number);
    const raceDiff = Math.round(Date.UTC(y, m - 1, d) / DAY_MS) - today;
    if (raceDiff >= 1 && raceDiff <= 180) {
      ctx.race_days = raceDiff;
      ctx.race_when = raceDiff === 1 ? "tomorrow" : `in ${raceDiff} days`;
    }
  }

  if (raw.signed_up_at) {
    const signedUp = new Date(raw.signed_up_at);
    if (!Number.isNaN(signedUp.getTime())) ctx.days_since_signup = today - dayNumber(signedUp, timeZone);
  }

  ctx.trial_only = !!raw.started_with_free_trial && !raw.paid_ever;
  ctx.program_count = Number(raw.program_count ?? 0) || 0;
  ctx.coach_count = Number(raw.coach_count ?? 0) || 0;

  const chosen = chooseOffer(plan, offer);
  if (chosen) {
    ctx.offer_code = chosen.code;
    ctx.offer_period = chosen.period;
    ctx.offer_discount = offer.offer_discount_label;
  }

  return ctx;
}
