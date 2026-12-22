// Zoe Road scheduler, v1. Port of marketing/coach-journey-mockup/algorithm-v1-engine.js.
// The prototype counts "day numbers"; here Day 1 is `startDate`, day index d = daysBetween + 1,
// and weekday / week come from the real calendar date. Rule names (plan, queuePick, resolve,
// satisfied, inWindow, ratingQ, ptr) refer to the prototype. Pure: no I/O, no clock.

import {
  BAD_RACE_NEXT,
  BAD_RACE_POST,
  INJURY,
  lessonNumbersOf,
  lessonOf,
  LESSON,
  POST_DAYS,
  SAME_WINDOW,
  SHORT_EVENTS,
  SUBJECTS,
  TRANSITION,
  WORKOUT,
} from "./catalog.ts";
import { addDays, daysBetween, mondayOf, parseYmd, weekdayMon0 } from "./dates.ts";

export const ENGINE_VERSION = "v1-2026-12-22";
export type Ymd = string;

export interface EngineProfile {
  event: string | null; // one of EVENTS or null
  level: "high_school" | "college" | "adult" | null;
  injured: boolean;
  transition: boolean;
  hardDays: number[]; // 0=Mon..6=Sun; empty => [1] like the prototype
  struggles: string[]; // topic names
  ratings: Record<string, number>; // topic -> rating, missing = 3 (prototype default)
}
export interface EngineMeet {
  id: string;
  date: Ymd;
}
export interface EngineCompletion {
  date: Ymd;
  number: number;
}
export interface EngineInput {
  startDate: Ymd; // the road's Day 1
  today: Ymd; // athlete's local today (>= startDate)
  through: Ymd; // last date to compute (>= today)
  profile: EngineProfile;
  meets: EngineMeet[]; // meets and time trials; dates before startDate ignored; same date -> first in input order
  bigMeetId: string | null;
  badRaceMeetIds: string[];
  completions: EngineCompletion[]; // real road-lesson completions
  // Days already shown as done (road_done_days). Each stays done with that lesson when later answers
  // re-plan it; ignored unless the lesson was really completed that date, and outside startDate..today.
  doneDays?: readonly EngineDoneDay[];
}
export interface EngineDoneDay {
  date: Ymd;
  number: number;
  kind: EngineDayKind;
}
export type EngineDayStatus = "done" | "missed" | "free" | "today_todo" | "today_done" | "upcoming";
export type EngineDayKind =
  | "first"
  | "race"
  | "weekly"
  | "rating"
  | "personal"
  | "subject"
  | "swap"
  | "free";
export interface EngineDay {
  date: Ymd;
  dayNumber: number;
  number: number | null; // the lesson planned for that date
  kind: EngineDayKind;
  why: string; // "" on free days
  instead: number | null;
  meetId: string | null; // meet on that date
  status: EngineDayStatus;
  completed: number[]; // real completions that date (sorted)
}
export interface EngineResult {
  version: string;
  days: EngineDay[]; // startDate..through, one per date
  order: string[]; // topic order the prototype computes
  doneNumbers: number[]; // distinct numbers with a REAL completion on or before today
  seasonComplete: boolean; // lesson 10 has a REAL completion on or before today
}

const MAX_LESSON = 100;

interface Cand {
  n: number;
  why: string;
  kind: EngineDayKind;
}
interface Pick {
  n: number;
  why: string;
  kind?: EngineDayKind; // only "personal" picks carry one; the rest are plain "subject"
}
interface Plan {
  n: number;
  why: string;
  kind: EngineDayKind;
  instead: number | null;
}

/** Prototype options, already translated to day numbers (Day 1 = 1). */
interface Config {
  meets: number[]; // ascending, unique, >= 1
  bigMeet: number | null;
  badRaces: number[];
  hardDays: number[]; // ascending, non-empty
  struggles: string[];
  ratings: Record<string, number>;
  injured: boolean;
  transition: boolean;
  event: string | null;
  adult: boolean;
}

interface Scheduler {
  order: string[];
  plan(d: number, date: Ymd): Plan | null;
  complete(n: number, d: number, date: Ymd): void;
  endOfDay(): void;
}

function createScheduler(cfg: Config): Scheduler {
  const { meets, badRaces, hardDays, struggles, ratings, injured } = cfg;
  const hard = hardDays[0]; // prototype: smallest hard day drives Key Workout Plan
  const nervesEarly = struggles.includes("Nerves");
  const boost: number[] = [];
  if (injured) boost.push(...INJURY);
  if (cfg.transition) boost.push(...TRANSITION);
  const moveUp: string[] = [];
  if (injured) moveUp.push("Confidence", "Motivation");
  if (badRaces.length) moveUp.push("Confidence");

  const excluded = new Set<number>();
  if (cfg.event !== null && SHORT_EVENTS.includes(cfg.event)) excluded.add(28);
  if (cfg.adult) lessonNumbersOf("Student-Athlete Balance").forEach((n) => excluded.add(n));
  const lessonsCache = new Map<string, number[]>();
  const lessonsOf = (s: string): number[] => {
    let v = lessonsCache.get(s);
    if (!v) {
      v = lessonNumbersOf(s).filter((n) => !excluded.has(n));
      lessonsCache.set(s, v);
    }
    return v;
  };

  const rest = SUBJECTS.filter((s) => !struggles.includes(s))
    .map((s, i): [string, number] => [s, i])
    .sort((a, b) => (ratings[a[0]] || 3) - (ratings[b[0]] || 3) || a[1] - b[1])
    .map((x) => x[0]);
  const first = SUBJECTS.filter((s) => struggles.includes(s));
  const order = [...first, ...moveUp.filter((s) => !first.includes(s)), ...rest.filter((s) => !moveUp.includes(s))]
    .filter((s, i, a) => a.indexOf(s) === i && lessonsOf(s).length);
  const last = meets.length ? meets[meets.length - 1] : null;

  const lastDone: Record<number, number> = {};
  const weekDone: Record<string, boolean> = {};
  const rated: Record<string, boolean> = {};
  const ratingQ: string[] = [];
  let eosDone = false;
  let ptr = 0;

  const done = (n: number): boolean => lastDone[n] !== undefined;
  // lesson n was last done on day >= x
  const since = (n: number, x: number): boolean => {
    const v = lastDone[n];
    return v !== undefined && v >= x;
  };
  const inPre = (d: number): boolean => meets.some((m) => d >= m - SAME_WINDOW && d <= m - 1);
  const inPost = (d: number): boolean => meets.some((m) => d >= m + 1 && d <= m + POST_DAYS);

  function inWindow(n: number, d: number, wd: number): boolean {
    const tm = lessonOf(n).tm;
    if (tm === "pre") return inPre(d);
    if (tm === "post") return inPost(d);
    if (tm === "sow") return wd <= 2;
    return true;
  }

  // nightBefore rule "zoe": Night Before is never dropped; the Cue Card shows even with no Pre-Race Plan.
  function satisfied(p: number, forN: number, d: number): boolean {
    if (forN === 6 || (forN === 7 && p === 5)) return true;
    if (!done(p)) return false;
    if (lessonOf(p).red && lessonOf(forN).red) return since(p, d - SAME_WINDOW);
    return true;
  }

  // A blocked lesson is replaced by its first missing required lesson.
  function resolve(n: number, d: number): number {
    for (const p of lessonOf(n).rq) if (!satisfied(p, n, d)) return resolve(p, d);
    return n;
  }

  function queuePick(d: number, wd: number): Pick | null {
    if (boost.length) {
      const n = boost.find((x) => !done(x) && !excluded.has(x));
      if (n !== undefined) {
        return {
          n,
          why: INJURY.includes(n) && injured
            ? "Injured / coming back: Zoe's setback set"
            : "In a transition: Zoe's identity set",
          kind: "personal",
        };
      }
    }
    for (const m of badRaces) {
      if (d > m) {
        const n = BAD_RACE_NEXT.find((x) => !done(x));
        if (n !== undefined) return { n, why: "Bad race: Zoe's follow-up", kind: "personal" };
      }
    }
    if (hardDays.includes(wd)) {
      const cands = order.flatMap((s) => lessonsOf(s).filter((x) => WORKOUT.includes(x) && !done(x) && inWindow(x, d, wd)));
      const n = cands.find((x) => resolve(x, d) === x) ?? cands[0];
      if (n !== undefined) return { n, why: "Hard workout day: a lesson built around training", kind: "personal" };
    }
    for (let i = 0; i <= Math.min(ptr, order.length - 1); i++) {
      const s = order[i];
      for (const n of lessonsOf(s)) {
        const tm = LESSON[n].tm;
        if (!done(n) && tm !== "any" && tm !== "sow" && inWindow(n, d, wd)) {
          return {
            n,
            why: tm === "pre"
              ? "Race-week lesson: only shows in the 7 days before a meet"
              : "Post-race lesson: only shows in the 3 days after a meet",
          };
        }
      }
    }
    while (ptr < order.length) {
      const s = order[ptr];
      const rem = lessonsOf(s).filter((n) => !done(n));
      const now = rem.find((n) => inWindow(n, d, wd));
      if (now !== undefined) {
        let why = `${s}: next in Zoe's order`;
        if (struggles.includes(s)) why = `${s}: they picked this struggle`;
        else if (moveUp.includes(s)) why = `${s}: moved up (${injured ? "injury" : "bad race"})`;
        else if (ratings[s] && ratings[s] < 3) why = `${s}: a weak spot on their Day 1 Performance Profile`;
        return { n: now, why };
      }
      ptr++;
    }
    return null;
  }

  function plan(d: number, date: Ymd): Plan | null {
    const wd = weekdayMon0(date);
    const w = mondayOf(date);
    const c: Cand[] = [];
    if (d === 1) c.push({ n: 1, why: "Day 1 is always Performance Profile", kind: "first" });
    for (const m of meets) {
      if (d === m) c.push({ n: 7, why: done(5) ? "Meet day" : "Meet day: no card yet, so they write it this morning", kind: "race" });
      if (d === m - 1) c.push({ n: 6, why: "Night before the meet", kind: "race" });
    }
    for (const m of meets) {
      if (d >= m + 1 && d <= m + POST_DAYS && !since(8, m + 1)) {
        c.push({ n: 8, why: d === m + 1 ? "Day after the meet" : "Post Race slid (allowed up to 3 days after)", kind: "race" });
      }
    }
    for (const m of badRaces) {
      if (d >= m + 1 && d <= m + POST_DAYS && since(8, m + 1)) {
        const n = BAD_RACE_POST.find((x) => !since(x, m + 1));
        if (n !== undefined) c.push({ n, why: "Post Race said it went badly", kind: "personal" });
      }
    }
    if (last !== null && d > last && !eosDone && (since(8, last + 1) || d > last + POST_DAYS)) {
      c.push({ n: 10, why: "Last meet is done: season review", kind: "race" });
    }
    for (const m of meets) {
      const [lo, hi] = nervesEarly ? [5, 3] : [4, 2];
      if (d >= m - lo && d <= m - hi && !since(5, m - SAME_WINDOW)) {
        c.push({
          n: 5,
          why: nervesEarly
            ? "Earlier for Nerves athletes (Mon-Wed for a Saturday meet)"
            : "2-4 days before the meet (Tue-Thu for a Saturday meet)",
          kind: "race",
        });
      }
      if (m === cfg.bigMeet && d >= m - SAME_WINDOW && d <= m - 2 && !since(45, m - 2 * SAME_WINDOW)) {
        c.push({ n: 45, why: "Their biggest meet: Create your Pressure Plan", kind: "personal" });
      }
    }
    if (ratingQ.length) c.push({ n: 9, why: `Finished every ${ratingQ[0]} lesson`, kind: "rating" });
    if (!weekDone[`${w}:2`]) c.push({ n: 2, why: wd === 0 ? "Start of the week" : "Set Your Week slid from Monday", kind: "weekly" });
    if (wd >= hard && !weekDone[`${w}:4`]) {
      c.push({ n: 4, why: wd === hard ? "Their hard workout day" : "Key Workout Plan slid from the hard workout day", kind: "weekly" });
    }
    if (wd === 6 && !weekDone[`${w}:3`]) c.push({ n: 3, why: "End of the week", kind: "weekly" });

    if (c.length) {
      const top = c[0];
      const r = resolve(top.n, d);
      if (r !== top.n) return swap(r, top.n);
      return { n: top.n, why: top.why, kind: top.kind, instead: null };
    }
    const q = queuePick(d, wd);
    if (!q) return null;
    const r = resolve(q.n, d);
    if (r !== q.n) return swap(r, q.n);
    return { n: q.n, why: q.why, kind: q.kind ?? "subject", instead: null };
  }

  function swap(n: number, instead: number): Plan {
    return { n, kind: "swap", why: `Moved in: ${lessonOf(instead).t} requires it`, instead };
  }

  function complete(n: number, d: number, date: Ymd): void {
    lastDone[n] = d;
    if (n === 2 || n === 3 || n === 4) weekDone[`${mondayOf(date)}:${n}`] = true;
    if (n === 9) {
      const s = ratingQ.shift();
      if (s !== undefined) rated[s] = true;
    }
    if (n === 10) eosDone = true;
  }

  // End-of-day ratingQ push: a topic whose lessons are all done queues a Topic Rating.
  function endOfDay(): void {
    for (const s of SUBJECTS) {
      if (!rated[s] && !ratingQ.includes(s) && lessonsOf(s).length && lessonsOf(s).every(done)) ratingQ.push(s);
    }
  }

  return { order, plan, complete, endOfDay };
}

function sortedUnique(xs: number[]): number[] {
  return [...new Set(xs)].sort((a, b) => a - b);
}

function toConfig(input: EngineInput): { cfg: Config; meetIdByDate: Map<Ymd, string> } {
  const { startDate, profile } = input;
  const dayOf = (date: Ymd): number => daysBetween(startDate, date) + 1;

  // Same date -> one meet (first in input order); dates before startDate are ignored.
  const meetIdByDate = new Map<Ymd, string>();
  for (const m of input.meets) {
    parseYmd(m.date);
    if (dayOf(m.date) >= 1 && !meetIdByDate.has(m.date)) meetIdByDate.set(m.date, m.id);
  }
  // An id may point at a meet that lost the same-date tiebreak; its date is still a meet day.
  const dayById = (id: string): number | null => {
    const m = input.meets.find((x) => x.id === id);
    if (!m) return null;
    const d = dayOf(m.date);
    return d >= 1 ? d : null;
  };
  const meets = sortedUnique([...meetIdByDate.keys()].map(dayOf));
  const bigMeet = input.bigMeetId === null ? null : dayById(input.bigMeetId);
  const badRaces: number[] = [];
  for (const id of input.badRaceMeetIds) {
    const d = dayById(id);
    if (d !== null && !badRaces.includes(d)) badRaces.push(d);
  }
  const hardDays = sortedUnique(profile.hardDays.filter((x) => Number.isInteger(x) && x >= 0 && x <= 6));

  return {
    cfg: {
      meets,
      bigMeet,
      badRaces,
      hardDays: hardDays.length ? hardDays : [1],
      struggles: profile.struggles,
      ratings: profile.ratings,
      injured: profile.injured,
      transition: profile.transition,
      event: profile.event,
      adult: profile.level === "adult",
    },
    meetIdByDate,
  };
}

/** Real completions inside [startDate, today] with a valid lesson number, grouped by date. */
function groupCompletions(input: EngineInput): Map<Ymd, number[]> {
  const byDate = new Map<Ymd, number[]>();
  for (const c of input.completions) {
    parseYmd(c.date);
    if (!Number.isInteger(c.number) || c.number < 1 || c.number > MAX_LESSON) continue;
    if (c.date < input.startDate || c.date > input.today) continue; // YYYY-MM-DD sorts lexically
    byDate.set(c.date, [...(byDate.get(c.date) ?? []), c.number]);
  }
  for (const [date, ns] of byDate) byDate.set(date, sortedUnique(ns));
  return byDate;
}

/** Recorded done days inside [startDate, today] whose lesson has a real completion that date; first per date wins. */
function groupDoneDays(input: EngineInput, completions: Map<Ymd, number[]>): Map<Ymd, EngineDoneDay> {
  const byDate = new Map<Ymd, EngineDoneDay>();
  for (const k of input.doneDays ?? []) {
    parseYmd(k.date);
    if (k.date < input.startDate || k.date > input.today || byDate.has(k.date)) continue;
    if ((completions.get(k.date) ?? []).includes(k.number)) byDate.set(k.date, k);
  }
  return byDate;
}

const KEPT_WHY = "Done that day; the road was re-planned later";

export function buildRoad(input: EngineInput): EngineResult {
  const { startDate, today, through } = input;
  parseYmd(startDate);
  parseYmd(today);
  parseYmd(through);
  if (today < startDate) throw new RangeError("today must be >= startDate");
  if (through < today) throw new RangeError("through must be >= today");

  const { cfg, meetIdByDate } = toConfig(input);
  const completions = groupCompletions(input);
  const doneDays = groupDoneDays(input, completions);
  const sched = createScheduler(cfg);
  const days: EngineDay[] = [];
  const span = daysBetween(startDate, through);

  for (let i = 0; i <= span; i++) {
    const date = addDays(startDate, i);
    const d = i + 1;
    const p = sched.plan(d, date); // state at the start of the day: today's plan ignores today's completions
    const completed = completions.get(date) ?? [];
    const kept = doneDays.get(date);
    const isDone = kept !== undefined || (p !== null && completed.includes(p.n));
    let status: EngineDayStatus;

    if (date < today) {
      status = isDone ? "done" : p === null ? "free" : "missed";
      for (const n of completed) sched.complete(n, d, date);
    } else if (date === today) {
      status = isDone ? "today_done" : p === null ? "free" : "today_todo";
      for (const n of completed) sched.complete(n, d, date);
      if (p !== null && !isDone) sched.complete(p.n, d, date); // simulate: today gets done
    } else {
      status = "upcoming";
      if (p !== null) sched.complete(p.n, d, date);
    }
    sched.endOfDay();

    // a recorded day whose plan has since changed shows the lesson that was done
    const shown = kept !== undefined && (p === null || p.n !== kept.number) ? kept : null;
    days.push({
      date,
      dayNumber: d,
      number: shown ? shown.number : p ? p.n : null,
      kind: shown ? shown.kind : p ? p.kind : "free",
      why: shown ? KEPT_WHY : p ? p.why : "",
      instead: shown ? null : p ? p.instead : null,
      meetId: meetIdByDate.get(date) ?? null,
      status,
      completed: [...completed],
    });
  }

  const doneNumbers = sortedUnique([...completions.values()].flat());
  return {
    version: ENGINE_VERSION,
    days,
    order: sched.order,
    doneNumbers,
    seasonComplete: doneNumbers.includes(10),
  };
}

const EVENT_MAP: Readonly<Record<string, string>> = {
  "800 m": "800m",
  "1500 m": "1600m / mile",
  "1600 m": "1600m / mile",
  "3000 m": "3200m",
  "3200 m": "3200m",
  "3200+": "3200m",
  "Steeplechase": "3200m",
  "5000 m": "5K / XC",
  "5K": "5K / XC",
  "6K": "5K / XC",
  "A first 5K": "5K / XC",
  "8K": "10K+",
  "10K": "10K+",
  "10,000 m": "10K+",
  "Half marathon": "10K+",
  "Marathon": "10K+",
  "Ultra": "10K+",
  "Trail": "10K+",
};

/**
 * Lesson numbers the scheduler never plans for this profile. Mirrors the `excluded` set in
 * createScheduler: lesson 28 (Mile Check-in) for SHORT_EVENTS, and the whole
 * Student-Athlete Balance topic for adults. `event` is an engine event (see eventForEngine).
 */
export function excludedLessons(profile: { event: string | null; level: EngineProfile["level"] }): number[] {
  const out = new Set<number>();
  if (profile.event !== null && SHORT_EVENTS.includes(profile.event)) out.add(28);
  if (profile.level === "adult") lessonNumbersOf("Student-Athlete Balance").forEach((n) => out.add(n));
  return [...out].sort((a, b) => a - b);
}

/** Map an app sub-event to one of the engine's EVENTS (null when unknown). */
export function eventForEngine(subEvent: string | null): string | null {
  if (subEvent === null) return null;
  return Object.hasOwn(EVENT_MAP, subEvent) ? EVENT_MAP[subEvent] : null;
}
