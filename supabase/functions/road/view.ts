// Turns engine results plus database rows into the API payloads in types.ts.
// PURE: no I/O, no clock. Every date is passed in as `YYYY-MM-DD`.

import { lessonNumbersOf, lessonOf, SUBJECTS } from "../_shared/road/catalog.ts";
import { addDays, daysBetween, mondayOf, weekdayMon0 } from "../_shared/road/dates.ts";
import {
  buildRoad,
  ENGINE_VERSION,
  type EngineCompletion,
  type EngineDay,
  type EngineDoneDay,
  type EngineProfile,
  type EngineResult,
  eventForEngine,
  excludedLessons,
} from "../_shared/road/engine.ts";
import { areaOfSubject } from "./catalog_view.ts";
import { rScoreFromScores, scoreRScore } from "./rscore.ts";
import type {
  ActiveRoad,
  Course,
  EventGroup,
  LessonCard,
  Meet,
  MeetKind,
  MeetResult,
  OldPack,
  PreviewResponse,
  Recalibration,
  RecalibrationDay,
  RoadDay,
  RoadProfileAnswers,
  RoadSource,
  RScore,
  SetupAnswers,
  StruggleArea,
  TopicColor,
  ToolkitGroup,
  WeekDay,
  Weekday,
  Ymd,
} from "./types.ts";

// ---------------------------------------------------------------------------
// Row shapes (what data.ts reads from the database)
// ---------------------------------------------------------------------------

export interface RoadLessonRow {
  id: string;
  sequence: number;
  title: string | null;
  duration_seconds: number | null;
  /** MAC tags from lesson_categories; absent or empty means the lesson moves no score. */
  tags?: readonly MacTag[];
}

export const MAC_TAGS = ["mindfulness", "acceptance", "commitment"] as const;
export type MacTag = (typeof MAC_TAGS)[number];

export interface RoadProfileRow {
  source: RoadSource;
  started_local_date: Ymd;
  event_group: EventGroup | null;
  event: string | null;
  level: "high_school" | "college" | "adult" | null;
  health: "healthy" | "injured" | null;
  transition: boolean | null;
  hard_days: number[] | null;
  struggle_area: StruggleArea | null;
  struggles: string[];
  weak_topics: string[];
  big_meet_id: string | null;
  finish_setup_done: boolean;
}

export interface RoadMeetRow {
  id: string;
  kind: MeetKind;
  name: string | null;
  meet_date: Ymd;
  result: MeetResult | null;
  reflected_at: string | null;
  created_at?: string | null;
}

/** Everything the engine and the payload builders need for one user at one moment. */
export interface RoadSnapshot {
  profile: RoadProfileRow;
  meets: readonly RoadMeetRow[];
  completions: readonly EngineCompletion[];
  lessons: readonly RoadLessonRow[];
  /** road_done_days: days already shown as done; they keep their lesson when later answers re-plan the road. */
  doneDays?: readonly EngineDoneDay[];
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const WEEKDAYS: readonly Weekday[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function weekdayName(date: Ymd): Weekday {
  return WEEKDAYS[weekdayMon0(date)];
}

export function courseOf(group: EventGroup | null): Course {
  switch (group) {
    case "cross_country":
      return "xc";
    case "track_distance":
      return "track";
    default:
      return "marathon"; // marathon_beyond, for_the_love, and a missing group
  }
}

const AREA_COLOR: Readonly<Record<StruggleArea, TopicColor>> = {
  before_races: "blue",
  during_races: "coral",
  training_life: "cream",
  believing: "green",
};

/** The athlete's local date, never earlier than the road's start (clock skew guard). */
export function effectiveToday(start: Ymd, localToday: Ymd): Ymd {
  return localToday < start ? start : localToday;
}

/** Sunday of the calendar week containing `date`. */
function sundayOf(date: Ymd): Ymd {
  return addDays(mondayOf(date), 6);
}

function maxYmd(a: Ymd, b: Ymd): Ymd {
  return a >= b ? a : b;
}

/** Adults never see Student-Athlete Balance. */
export function dropAdultTopics(level: string | null, topics: readonly string[]): string[] {
  return level === "adult" ? topics.filter((t) => t !== "Student-Athlete Balance") : [...topics];
}

function sortMeetRows(rows: readonly RoadMeetRow[]): RoadMeetRow[] {
  return [...rows].sort((a, b) =>
    a.meet_date < b.meet_date ? -1 : a.meet_date > b.meet_date ? 1 : (a.created_at ?? "") < (b.created_at ?? "")
      ? -1
      : (a.created_at ?? "") > (b.created_at ?? "")
      ? 1
      : a.id < b.id
      ? -1
      : a.id > b.id
      ? 1
      : 0
  );
}

export function toMeet(row: RoadMeetRow, today: Ymd): Meet {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    date: row.meet_date,
    days_until: daysBetween(today, row.meet_date),
    result: row.result,
    reflected: row.reflected_at !== null,
  };
}

/** Today's quote: trimmed, at most 160 characters, ending in an ellipsis when cut. */
export function makeQuote(raw: string | null): string | null {
  if (raw === null) return null;
  const t = raw.trim();
  if (t.length === 0) return null;
  const chars = Array.from(t);
  if (chars.length <= 160) return t;
  return chars.slice(0, 159).join("").trimEnd() + "\u2026";
}

// ---------------------------------------------------------------------------
// Engine glue
// ---------------------------------------------------------------------------

export function engineProfileOf(p: RoadProfileRow): EngineProfile {
  const ratings: Record<string, number> = {};
  // A topic the athlete named as their weakest is a weak spot (rating 1; the engine default is 3).
  for (const t of p.weak_topics) ratings[t] = 1;
  return {
    event: eventForEngine(p.event),
    level: p.level,
    injured: p.health === "injured",
    transition: p.transition === true,
    hardDays: p.hard_days ? [...p.hard_days] : [],
    struggles: [...p.struggles],
    ratings,
  };
}

export function runRoad(s: RoadSnapshot, today: Ymd, through: Ymd): EngineResult {
  const meets = sortMeetRows(s.meets);
  return buildRoad({
    startDate: s.profile.started_local_date,
    today,
    through,
    profile: engineProfileOf(s.profile),
    meets: meets.map((m) => ({ id: m.id, date: m.meet_date })),
    bigMeetId: s.profile.big_meet_id,
    badRaceMeetIds: meets.filter((m) => m.result === "bad").map((m) => m.id),
    completions: [...s.completions],
    doneDays: s.doneDays,
  });
}

/** Days through today that the road shows as done but road_done_days does not have yet, oldest first. */
export function unrecordedDoneDays(s: RoadSnapshot, localToday: Ymd): EngineDoneDay[] {
  const today = effectiveToday(s.profile.started_local_date, localToday);
  const recorded = new Set((s.doneDays ?? []).map((d) => d.date));
  const out: EngineDoneDay[] = [];
  for (const d of runRoad(s, today, today).days) {
    if ((d.status === "done" || d.status === "today_done") && d.number !== null && !recorded.has(d.date)) {
      out.push({ date: d.date, number: d.number, kind: d.kind });
    }
  }
  return out;
}

/** First meet with date >= today (by date, then creation order). */
function nextMeetRow(meets: readonly RoadMeetRow[], today: Ymd): RoadMeetRow | null {
  return sortMeetRows(meets).find((m) => m.meet_date >= today) ?? null;
}

/** Last date the road shows: the next meet, else today + 7. */
function horizonOf(meets: readonly RoadMeetRow[], today: Ymd): Ymd {
  return nextMeetRow(meets, today)?.meet_date ?? addDays(today, 7);
}

// ---------------------------------------------------------------------------
// Lesson cards
// ---------------------------------------------------------------------------

type CardFactory = (n: number) => LessonCard;

function makeCardFactory(
  lessons: readonly RoadLessonRow[],
  profile: RoadProfileRow,
  doneNumbers: readonly number[],
): CardFactory {
  const bySeq = new Map<number, RoadLessonRow>();
  for (const l of lessons) bySeq.set(l.sequence, l);
  const excluded = new Set(excludedLessons({ event: eventForEngine(profile.event), level: profile.level }));
  const done = new Set(doneNumbers);
  return (n: number): LessonCard => {
    const cat = lessonOf(n);
    const row = bySeq.get(n);
    const area = cat.s === "Core" ? null : areaOfSubject(cat.s);
    const color: TopicColor = cat.s === "Core"
      ? (n >= 5 && n <= 8 ? "gold" : "grey")
      : area
      ? AREA_COLOR[area.key]
      : "grey";
    let topicProgress: LessonCard["topic_progress"] = null;
    if (cat.s !== "Core") {
      const inTopic = lessonNumbersOf(cat.s).filter((x) => !excluded.has(x));
      topicProgress = { done: inTopic.filter((x) => done.has(x)).length, total: inTopic.length };
    }
    return {
      id: row?.id ?? null,
      number: n,
      title: row?.title && row.title.length > 0 ? row.title : cat.t,
      topic: cat.s,
      area: area?.label ?? null,
      color,
      minutes: Math.max(1, Math.round((row?.duration_seconds ?? 0) / 60)),
      topic_progress: topicProgress,
    };
  };
}

function toRoadDay(d: EngineDay, card: CardFactory, meetsById: ReadonlyMap<string, Meet>): RoadDay {
  return {
    date: d.date,
    day_number: d.dayNumber,
    weekday: weekdayName(d.date),
    status: d.status,
    kind: d.kind,
    lesson: d.number === null ? null : card(d.number),
    meet: d.meetId === null ? null : meetsById.get(d.meetId) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Toolkit
// ---------------------------------------------------------------------------

/** Finished road lessons grouped by topic in SUBJECTS order, Core last; lessons by number. */
function buildToolkit(
  s: RoadSnapshot,
  today: Ymd,
  card: CardFactory,
): ToolkitGroup[] {
  const start = s.profile.started_local_date;
  const lastDone = new Map<number, Ymd>();
  for (const c of s.completions) {
    if (c.date < start || c.date > today) continue;
    const prev = lastDone.get(c.number);
    if (prev === undefined || c.date > prev) lastDone.set(c.number, c.date);
  }
  const idBySeq = new Map<number, RoadLessonRow>();
  for (const l of s.lessons) idBySeq.set(l.sequence, l);

  const groups: ToolkitGroup[] = [];
  for (const topic of [...SUBJECTS, "Core"]) {
    const lessons: ToolkitGroup["lessons"] = [];
    const inTopic = new Set(lessonNumbersOf(topic));
    for (const n of [...lastDone.keys()].sort((a, b) => a - b)) {
      if (!inTopic.has(n)) continue;
      const row = idBySeq.get(n);
      if (!row) continue; // a lesson with no row cannot be opened
      lessons.push({ id: row.id, number: n, title: card(n).title, last_done: lastDone.get(n)! });
    }
    if (lessons.length === 0) continue;
    const area = topic === "Core" ? null : areaOfSubject(topic);
    groups.push({
      topic,
      area: area?.label ?? null,
      color: area ? AREA_COLOR[area.key] : "grey",
      lessons,
    });
  }
  return groups;
}

// ---------------------------------------------------------------------------
// GET /road
// ---------------------------------------------------------------------------

export interface ActiveRoadInput {
  snapshot: RoadSnapshot;
  /** The athlete's local date; clamped up to the road's start. */
  today: Ymd;
  /** From user_progress; null when the user has no row. */
  scores: { mindfulness: number; acceptance: number; commitment: number } | null;
  /** The latest journal_prompt answer for today's lesson on today's date (raw, untrimmed). */
  quoteAnswer: string | null;
  oldPack: OldPack | null;
}

export function profileAnswersOf(p: RoadProfileRow): RoadProfileAnswers {
  return {
    level: p.level,
    health: p.health,
    transition: p.transition,
    hard_days: p.hard_days ? [...p.hard_days] : null,
    struggle_area: p.struggle_area,
    struggles: [...p.struggles],
    weak_topics: [...p.weak_topics],
    big_meet_id: p.big_meet_id,
  };
}

export function buildActiveRoad(input: ActiveRoadInput): ActiveRoad {
  const s = input.snapshot;
  const start = s.profile.started_local_date;
  const today = effectiveToday(start, input.today);
  const meetRows = sortMeetRows(s.meets);
  const meets = meetRows.map((m) => toMeet(m, today));
  const meetsById = new Map(meets.map((m) => [m.id, m] as const));
  const next = nextMeetRow(meetRows, today);
  const nextMeet = next ? meetsById.get(next.id)! : null;

  const through = horizonOf(meetRows, today);
  const engineThrough = maxYmd(through, sundayOf(today)); // the week strip must be complete
  const result = runRoad(s, today, engineThrough);
  const card = makeCardFactory(s.lessons, s.profile, result.doneNumbers);

  const firstShown = maxYmd(start, addDays(today, -7));
  const days = result.days
    .filter((d) => d.date >= firstShown && d.date <= through)
    .map((d) => toRoadDay(d, card, meetsById));
  const todayEngine = result.days.find((d) => d.date === today);
  if (!todayEngine) throw new RangeError("Engine result has no entry for today");
  const todayDay = toRoadDay(todayEngine, card, meetsById);

  const monday = mondayOf(today);
  const week: WeekDay[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i);
    const e = date < start ? null : result.days.find((d) => d.date === date);
    week.push({ date, weekday: WEEKDAYS[i], status: e ? e.status : "before_start" });
  }

  const pending = [...meetRows].reverse().find((m) =>
    m.meet_date < today && m.meet_date >= addDays(today, -7) && m.reflected_at === null
  );

  return {
    source: s.profile.source,
    started_on: start,
    day_number: daysBetween(start, today) + 1,
    event_group: s.profile.event_group,
    event: s.profile.event,
    course: courseOf(s.profile.event_group),
    r_score: input.scores
      ? rScoreFromScores(input.scores.mindfulness, input.scores.acceptance, input.scores.commitment)
      : null,
    next_meet: nextMeet,
    week,
    days,
    today: todayDay,
    quote: todayDay.status === "today_done" ? makeQuote(input.quoteAnswer) : null,
    needs_finish_setup: !s.profile.finish_setup_done && result.doneNumbers.includes(1),
    pending_reflection: pending ? meetsById.get(pending.id)! : null,
    season_complete: result.seasonComplete,
    meets,
    toolkit: buildToolkit(s, today, card),
    old_pack: input.oldPack,
    profile: profileAnswersOf(s.profile),
  };
}

// ---------------------------------------------------------------------------
// Recalibration (before vs after a change)
// ---------------------------------------------------------------------------

/**
 * Both snapshots are run for the same `today` through the later of their two visible horizons,
 * so a day is `null` only when the engine plans nothing (a free day) in that state.
 */
export function buildRecalibration(before: RoadSnapshot, after: RoadSnapshot, localToday: Ymd): Recalibration {
  const today = effectiveToday(after.profile.started_local_date, localToday);
  const beforeToday = effectiveToday(before.profile.started_local_date, localToday);
  const last = maxYmd(horizonOf(before.meets, beforeToday), horizonOf(after.meets, today));
  const b = runRoad(before, beforeToday, last);
  const a = runRoad(after, today, last);
  const bCard = makeCardFactory(before.lessons, before.profile, b.doneNumbers);
  const aCard = makeCardFactory(after.lessons, after.profile, a.doneNumbers);
  const days: RecalibrationDay[] = [];
  for (let date = today; date <= last; date = addDays(date, 1)) {
    const bd = b.days.find((d) => d.date === date);
    const ad = a.days.find((d) => d.date === date);
    const bn = bd?.number ?? null;
    const an = ad?.number ?? null;
    days.push({
      date,
      weekday: weekdayName(date),
      before: bn === null ? null : bCard(bn),
      after: an === null ? null : aCard(an),
      changed: bn !== an,
    });
  }
  return { changed: days.some((d) => d.changed), days };
}

// ---------------------------------------------------------------------------
// POST /preview (pre-signup, no database state)
// ---------------------------------------------------------------------------

export type SetupAnswersInput = Omit<SetupAnswers, "eval"> & { eval: Record<string, unknown> | null };

/** First completion of a tag in a day: the first step of complete_lesson's [8, 3.5, 2, 1, 0.5] gains. */
const FIRST_COMPLETION_GAIN = 8;

export type Projection = PreviewResponse["projection"];

/**
 * R Score if the athlete does every day's lesson. One lesson a day, so each of its tags is always the
 * first completion of that tag that day (+8, capped at 100); they never miss, so no decay.
 * points[0] = the first day before any lesson, then one point per day (value after that day).
 */
export function projectRScore(
  start: { mindfulness: number; acceptance: number; commitment: number },
  days: readonly RoadDay[],
  lessons: readonly RoadLessonRow[],
): Projection {
  const tagsBySeq = new Map<number, readonly MacTag[]>();
  for (const l of lessons) tagsBySeq.set(l.sequence, l.tags ?? []);

  const startScore = rScoreFromScores(start.mindfulness, start.acceptance, start.commitment);
  const parts: Record<MacTag, number> = {
    mindfulness: startScore.mindfulness,
    acceptance: startScore.acceptance,
    commitment: startScore.commitment,
  };
  const now = (): RScore => rScoreFromScores(parts.mindfulness, parts.acceptance, parts.commitment);

  const points: Projection["points"] = [];
  if (days.length > 0) points.push({ date: days[0].date, value: startScore.value });
  let end = startScore;
  for (const d of days) {
    if (d.lesson !== null) {
      for (const tag of tagsBySeq.get(d.lesson.number) ?? []) {
        parts[tag] = Math.min(100, parts[tag] + FIRST_COMPLETION_GAIN);
      }
    }
    end = now();
    points.push({ date: d.date, value: end.value });
  }
  return { start: startScore, end, points };
}

/**
 * Day 1 = today, nothing completed, profile from the answers, meets `preview-<index>`.
 * `start` (an existing athlete's current M/A/C) overrides the R Score answers as the projection's start.
 */
export function buildPreview(
  answers: SetupAnswersInput,
  today: Ymd,
  lessons: readonly RoadLessonRow[],
  start?: { mindfulness: number; acceptance: number; commitment: number } | null,
): PreviewResponse {
  const profile: RoadProfileRow = {
    source: "onboarding",
    started_local_date: today,
    event_group: answers.event_group,
    event: answers.event,
    level: answers.level,
    health: answers.health,
    transition: false,
    hard_days: null, // engine default
    struggle_area: answers.struggle_area,
    struggles: dropAdultTopics(answers.level, answers.struggles),
    weak_topics: dropAdultTopics(answers.level, answers.weak_topics),
    big_meet_id: null,
    finish_setup_done: false,
  };
  const meetRows: RoadMeetRow[] = answers.meets.map((m, i) => ({
    id: `preview-${i}`,
    kind: m.kind,
    name: m.name,
    meet_date: m.date,
    result: null,
    reflected_at: null,
    created_at: String(i).padStart(4, "0"), // keeps input order for same-date meets
  }));
  const snapshot: RoadSnapshot = { profile, meets: meetRows, completions: [], lessons };
  const through = horizonOf(meetRows, today);
  const result = runRoad(snapshot, today, through);
  const card = makeCardFactory(lessons, profile, result.doneNumbers);
  const upcoming = meetRows.filter((m) => m.meet_date >= today);
  const meetsById = new Map(upcoming.map((m) => [m.id, toMeet(m, today)] as const));
  const next = nextMeetRow(upcoming, today);
  const days = result.days.map((d) => toRoadDay(d, card, meetsById));
  const rScore = scoreRScore(answers.eval);
  return {
    engine_version: ENGINE_VERSION,
    today,
    r_score: rScore,
    first_meet: next ? meetsById.get(next.id)! : null,
    days,
    projection: projectRScore(start ?? rScore, days, lessons),
  };
}