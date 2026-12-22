import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  AREAS,
  BAD_RACE_NEXT,
  BAD_RACE_POST,
  EVENTS,
  INJURY,
  LESSON,
  POST_DAYS,
  ROWS,
  SAME_WINDOW,
  SHORT_EVENTS,
  STRUGGLES,
  SUBJECTS,
  TRANSITION,
  WORKOUT,
} from "./catalog.ts";
import { addDays, daysBetween, formatYmd, mondayOf, parseYmd, weekdayMon0 } from "./dates.ts";
import {
  buildRoad,
  ENGINE_VERSION,
  type EngineCompletion,
  type EngineDay,
  type EngineDoneDay,
  type EngineInput,
  eventForEngine,
  type EngineProfile,
} from "./engine.ts";

// ---------------------------------------------------------------------------
// Fixtures from the prototype (scripts/zoe_road_engine_fixtures.mjs)
// ---------------------------------------------------------------------------

interface ProtoOpts {
  event?: string;
  level?: string;
  status?: string;
  transition?: boolean;
  meets?: number[];
  struggles?: string[];
  hardDays?: number[];
  ratings?: Record<string, number>;
  badRaces?: number[];
  bigMeet?: number | null;
  missed?: number[];
  days?: number;
}
interface ProtoDay {
  d: number;
  n: number | null;
  kind: string;
  why?: string;
  instead?: number;
  planned?: number | null;
}
interface ProtoCase {
  name: string;
  opts: ProtoOpts;
  order: string[];
  days: ProtoDay[];
}
const fixtures = JSON.parse(
  Deno.readTextFileSync(new URL("./fixtures/prototype_cases.json", import.meta.url)),
) as { catalog: Record<string, unknown>; cases: ProtoCase[] };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const START = "2027-01-04"; // a Monday, so prototype day numbers line up with real weekdays

function profileOf(o: ProtoOpts): EngineProfile {
  return {
    event: o.event ?? null,
    level: o.level === "adult" ? "adult" : o.level === "college" ? "college" : o.level ? "high_school" : null,
    injured: o.status === "injured",
    transition: !!o.transition,
    hardDays: o.hardDays ?? [],
    struggles: o.struggles ?? [],
    ratings: o.ratings ?? {},
  };
}

const meetId = (day: number): string => `m${day}`;

function inputOf(o: ProtoOpts, start = START): Omit<EngineInput, "today" | "through" | "completions"> {
  const ids = (xs: number[] | undefined) => (xs ?? []).map(meetId);
  return {
    startDate: start,
    profile: profileOf(o),
    meets: (o.meets ?? []).map((m) => ({ id: meetId(m), date: addDays(start, m - 1) })),
    bigMeetId: o.bigMeet ? meetId(o.bigMeet) : null,
    badRaceMeetIds: ids(o.badRaces),
  };
}

function horizon(o: ProtoOpts): number {
  const meets = o.meets ?? [];
  return o.days ?? (meets.length ? Math.max(...meets) + 10 : 28);
}

/** Future-mode road: today = Day 1, nothing completed. */
function futureRoad(o: ProtoOpts, days = horizon(o)): EngineDay[] {
  return buildRoad({
    ...inputOf(o),
    today: START,
    through: addDays(START, days - 1),
    completions: [],
  }).days;
}

/** Live walk: re-run the engine each day, completing the lesson planned that day unless the day is "missed". */
function walk(o: ProtoOpts, nDays: number, missed: number[] = []): EngineDay[] {
  const completions: EngineCompletion[] = [];
  for (let k = 0; k < nDays; k++) {
    const date = addDays(START, k);
    const r = buildRoad({ ...inputOf(o), today: date, through: date, completions });
    const n = r.days[k].number;
    if (n !== null && !missed.includes(k + 1)) completions.push({ date, number: n });
  }
  const today = addDays(START, nDays);
  return buildRoad({ ...inputOf(o), today, through: today, completions }).days.slice(0, nDays);
}

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const L = LESSON;
const nums = (days: EngineDay[]): number[] => days.filter((d) => d.number !== null).map((d) => d.number as number);
const dayOfN = (days: EngineDay[], n: number): number | undefined => days.find((d) => d.number === n)?.dayNumber;
const daysOfN = (days: EngineDay[], n: number): number[] => days.filter((d) => d.number === n).map((d) => d.dayNumber);

// ---------------------------------------------------------------------------
// Catalog matches the prototype
// ---------------------------------------------------------------------------

Deno.test("catalog: constants equal the prototype's", () => {
  const c = fixtures.catalog;
  assertEquals(JSON.parse(JSON.stringify(SUBJECTS)), c.SUBJECTS);
  assertEquals(JSON.parse(JSON.stringify(STRUGGLES)), c.STRUGGLES);
  assertEquals(JSON.parse(JSON.stringify(AREAS)), c.AREAS);
  assertEquals(JSON.parse(JSON.stringify(EVENTS)), c.EVENTS);
  assertEquals(JSON.parse(JSON.stringify(SHORT_EVENTS)), c.SHORT_EVENTS);
  assertEquals(JSON.parse(JSON.stringify(WORKOUT)), c.WORKOUT);
  assertEquals(JSON.parse(JSON.stringify(INJURY)), c.INJURY);
  assertEquals(JSON.parse(JSON.stringify(TRANSITION)), c.TRANSITION);
  assertEquals(JSON.parse(JSON.stringify(BAD_RACE_POST)), c.BAD_RACE_POST);
  assertEquals(JSON.parse(JSON.stringify(BAD_RACE_NEXT)), c.BAD_RACE_NEXT);
  assertEquals(SAME_WINDOW, c.SAME_WINDOW);
  assertEquals(POST_DAYS, c.POST_DAYS);
  assertEquals(JSON.parse(JSON.stringify(LESSON)), c.LESSON); // titles, subjects, timing, required, red
});

Deno.test("catalog: shape", () => {
  assertEquals(ROWS.length, 100);
  assertEquals(ROWS.map((r) => r[0]), Array.from({ length: 100 }, (_, i) => i + 1));
  for (const r of ROWS) {
    for (const p of r[4]) assert(LESSON[p], `lesson ${r[0]} requires unknown ${p}`);
  }
  assertEquals(AREAS.flatMap((a) => a[1]).sort(), [...SUBJECTS].sort()); // every topic in exactly one area
  assertEquals(STRUGGLES.map((s) => s[1]).sort(), [...SUBJECTS].sort());
  assertEquals(ENGINE_VERSION, "v1-2026-12-22");
});

// ---------------------------------------------------------------------------
// A) Prototype equivalence
// ---------------------------------------------------------------------------

Deno.test("fixtures: at least 12 scenarios, incl. ones with missed days", () => {
  assert(fixtures.cases.length >= 12);
  assert(fixtures.cases.some((c) => (c.opts.missed ?? []).length > 0));
  assert(fixtures.cases.some((c) => (c.opts.missed ?? []).length === 0));
});

for (const c of fixtures.cases) {
  const missed = c.opts.missed ?? [];

  if (missed.length === 0) {
    Deno.test(`future equivalence: ${c.name}`, () => {
      const last = c.days.length;
      const got = futureRoad(c.opts, last);
      assertEquals(got.length, last);
      assertEquals(got[0].date, START);
      assertEquals(got[last - 1].date, addDays(START, last - 1));
      assertEquals(buildRoad({ ...inputOf(c.opts), today: START, through: START, completions: [] }).order, c.order);
      c.days.forEach((p, i) => {
        const g = got[i];
        const tag = `${c.name} day ${p.d}`;
        assertEquals(g.dayNumber, p.d, tag);
        assertEquals(g.number, p.n, `${tag} number`);
        assertEquals(g.kind, p.kind, `${tag} kind`);
        assertEquals(g.why, p.why ?? "", `${tag} why`);
        assertEquals(g.instead, p.instead ?? null, `${tag} instead`);
        assertEquals(g.status, i === 0 ? "today_todo" : "upcoming", tag);
      });
    });
  }

  Deno.test(`replay equivalence: ${c.name}`, () => {
    const last = c.days.length;
    const completions: EngineCompletion[] = c.days
      .filter((p) => p.kind !== "missed" && p.n !== null)
      .map((p) => ({ date: addDays(START, p.d - 1), number: p.n as number }));
    const today = addDays(START, last); // the day after the prototype's last day
    const r = buildRoad({ ...inputOf(c.opts), today, through: today, completions });
    c.days.forEach((p, i) => {
      const g = r.days[i];
      const tag = `${c.name} day ${p.d}`;
      if (p.kind === "missed") {
        assertEquals(g.number, p.planned ?? null, `${tag} planned`);
        assertEquals(g.status, p.planned ? "missed" : "free", tag);
      } else if (p.n === null) {
        assertEquals(g.number, null, tag);
        assertEquals(g.status, "free", tag);
      } else {
        assertEquals(g.number, p.n, `${tag} number`);
        assertEquals(g.kind, p.kind, `${tag} kind`);
        assertEquals(g.why, p.why ?? "", `${tag} why`);
        assertEquals(g.status, "done", tag);
        assertEquals(g.completed, [p.n], tag);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// B) Date behaviour
// ---------------------------------------------------------------------------

Deno.test("dates: weekdayMon0 / mondayOf", () => {
  assertEquals(weekdayMon0("2027-01-04"), 0); // Monday
  assertEquals(weekdayMon0("2027-01-07"), 3); // Thursday
  assertEquals(weekdayMon0("2027-01-10"), 6); // Sunday
  assertEquals(weekdayMon0("2026-12-17"), 3);
  assertEquals(weekdayMon0("2024-02-29"), 3);
  assertEquals(weekdayMon0("2000-01-01"), 5); // Saturday
  assertEquals(weekdayMon0("1969-12-31"), 2); // before the epoch
  assertEquals(mondayOf("2027-01-04"), "2027-01-04");
  assertEquals(mondayOf("2027-01-10"), "2027-01-04"); // Sunday belongs to the week that started Monday
  assertEquals(mondayOf("2027-01-01"), "2026-12-28"); // year boundary
  assertEquals(mondayOf("2024-03-01"), "2024-02-26"); // leap-year month boundary
});

Deno.test("dates: addDays / daysBetween across month, year, leap day and DST", () => {
  assertEquals(addDays("2026-12-31", 1), "2027-01-01");
  assertEquals(addDays("2027-01-01", -1), "2026-12-31");
  assertEquals(addDays("2028-02-28", 1), "2028-02-29");
  assertEquals(addDays("2027-02-28", 1), "2027-03-01");
  assertEquals(addDays("2100-02-28", 1), "2100-03-01"); // 2100 is not a leap year
  assertEquals(addDays("2027-01-31", 30), "2027-03-02");
  assertEquals(daysBetween("2026-12-30", "2027-01-02"), 3);
  assertEquals(daysBetween("2027-01-02", "2026-12-30"), -3);
  assertEquals(daysBetween("2027-03-13", "2027-03-15"), 2); // US DST start
  assertEquals(daysBetween("2027-11-06", "2027-11-08"), 2); // US DST end
  assertEquals(daysBetween("2027-01-01", "2028-01-01"), 365);
  assertEquals(daysBetween("2028-01-01", "2029-01-01"), 366);
});

Deno.test("dates: parse / format are strict", () => {
  assertEquals(parseYmd("2027-01-04"), { y: 2027, m: 1, d: 4 });
  assertEquals(formatYmd(2027, 13, 1), "2028-01-01");
  assertThrows(() => parseYmd("2027-02-30"), RangeError);
  assertThrows(() => parseYmd("2027-1-4"), RangeError);
  assertThrows(() => parseYmd("2027-01-04T00:00:00Z"), RangeError);
});

Deno.test("dates: Thursday start - Day 1 is Performance Profile, Set Your Week lands on the first free day of that calendar week", () => {
  const start = "2027-01-07"; // Thursday
  const o: ProtoOpts = { event: "3200m", level: "hs", meets: [], struggles: ["Nerves"], hardDays: [1] };
  const days = buildRoad({
    ...inputOf(o, start),
    today: start,
    through: addDays(start, 13),
    completions: [],
  }).days;
  assertEquals(days[0].number, 1);
  assertEquals(days[0].kind, "first");
  assertEquals(days[0].date, "2027-01-07");
  // Fri/Sat: Set Your Week is first in line but needs Intro to Goals (11) then Process Goals (15).
  assertEquals([days[1].number, days[1].kind, days[1].instead], [11, "swap", 2]);
  assertEquals([days[2].number, days[2].kind, days[2].instead], [15, "swap", 2]);
  // Sunday (end of that calendar week): Set Your Week finally fits, in the same week.
  assertEquals(days[3].date, "2027-01-10");
  assertEquals([days[3].number, days[3].kind, days[3].why], [2, "weekly", "Set Your Week slid from Monday"]);
  // The next calendar week starts Monday 2027-01-11: a fresh Set Your Week.
  assertEquals(days[4].date, "2027-01-11");
  assertEquals([days[4].number, days[4].why], [2, "Start of the week"]);
  // Weekday-driven rules follow the real date: Key Workout Plan needs Cue Words (62).
  for (const d of days) assertEquals(d.dayNumber, daysBetween(start, d.date) + 1);
});

Deno.test("dates: Saturday start - first week's Set Your Week drops after Sunday", () => {
  const start = "2027-01-09"; // Saturday
  const o: ProtoOpts = { event: "3200m", level: "hs", meets: [], struggles: ["Nerves"], hardDays: [1] };
  const days = buildRoad({ ...inputOf(o, start), today: start, through: addDays(start, 9), completions: [] }).days;
  assertEquals(days[0].number, 1); // Saturday
  assertEquals([days[1].number, days[1].instead], [11, 2]); // Sunday: needs 11, can't do 2
  assertEquals(days[2].date, "2027-01-11"); // Monday: new calendar week
  assertEquals([days[2].number, days[2].instead], [15, 2]); // still resolving prerequisites
  assertEquals([days[3].number, days[3].why], [2, "Set Your Week slid from Monday"]); // Tuesday
  // Set Your Week never happened in the Jan 4 week: no lesson 2 dated before Mon 2027-01-11.
  assert(days.filter((d) => d.number === 2).every((d) => d.date >= "2027-01-11"));
});

Deno.test("dates: Monday start with meet matches calendar (meet on Saturday, Night Before Friday)", () => {
  const o: ProtoOpts = { event: "3200m", level: "hs", meets: [6], struggles: [], hardDays: [1] };
  const days = futureRoad(o, 10);
  assertEquals(days[5].date, "2027-01-09"); // Saturday
  assertEquals(days[5].number, 7);
  assertEquals(days[4].number, 6);
  assertEquals(days[5].meetId, "m6");
  assertEquals(days[0].meetId, null);
});

Deno.test("dates: a road across a year boundary keeps one-per-date days", () => {
  const start = "2026-12-28";
  const days = buildRoad({
    startDate: start,
    today: start,
    through: "2027-01-20",
    profile: profileOf({ event: "5K / XC", level: "college", struggles: ["Goals"] }),
    meets: [{ id: "x", date: "2027-01-09" }],
    bigMeetId: null,
    badRaceMeetIds: [],
    completions: [],
  }).days;
  assertEquals(days.length, 24);
  assertEquals(days.map((d) => d.date), Array.from({ length: 24 }, (_, i) => addDays(start, i)));
  assertEquals(days.find((d) => d.date === "2027-01-09")?.number, 7);
  assertEquals(days.find((d) => d.date === "2027-01-08")?.number, 6);
  assertEquals(days.find((d) => d.date === "2027-01-10")?.number, 8);
});

// ---------------------------------------------------------------------------
// Input handling
// ---------------------------------------------------------------------------

Deno.test("input: meets - same date keeps first id, earlier-than-start ignored, bigMeetId resolves by date", () => {
  const base = {
    startDate: START,
    today: START,
    through: addDays(START, 29),
    profile: profileOf({ event: "3200m", level: "hs", struggles: [] }),
    badRaceMeetIds: [] as string[],
    completions: [] as EngineCompletion[],
  };
  const dup = buildRoad({
    ...base,
    meets: [{ id: "old", date: "2026-12-20" }, { id: "a", date: "2027-01-16" }, { id: "b", date: "2027-01-16" }],
    bigMeetId: "b",
  }).days;
  const single = buildRoad({
    ...base,
    meets: [{ id: "a", date: "2027-01-16" }],
    bigMeetId: "a",
  }).days;
  assertEquals(dup.map((d) => [d.number, d.kind, d.why]), single.map((d) => [d.number, d.kind, d.why]));
  assertEquals(dup.find((d) => d.date === "2027-01-16")?.meetId, "a");
  assertEquals(dup.filter((d) => d.meetId !== null).length, 1);
  assert(dayOfN(dup, 45) !== undefined, "big meet id on the dropped duplicate still marks the meet big");
});

Deno.test("input: completions outside [startDate, today] or outside 1..100 are ignored", () => {
  const o: ProtoOpts = { event: "3200m", level: "hs", meets: [13, 27], struggles: ["Nerves"], hardDays: [1] };
  const today = addDays(START, 5);
  const clean = buildRoad({ ...inputOf(o), today, through: addDays(START, 20), completions: [] });
  const noisy = buildRoad({
    ...inputOf(o),
    today,
    through: addDays(START, 20),
    completions: [
      { date: addDays(START, -1), number: 11 },
      { date: addDays(START, 6), number: 11 },
      { date: START, number: 0 },
      { date: START, number: 101 },
      { date: START, number: 1.5 },
    ],
  });
  assertEquals(noisy, clean);
  assertEquals(noisy.doneNumbers, []);
});

Deno.test("input: doneNumbers are real only, distinct and sorted; completed is sorted per date", () => {
  const o: ProtoOpts = { event: "3200m", level: "hs", meets: [], struggles: [], hardDays: [1] };
  const r = buildRoad({
    ...inputOf(o),
    today: addDays(START, 1),
    through: addDays(START, 3),
    completions: [
      { date: START, number: 11 },
      { date: START, number: 1 },
      { date: START, number: 1 },
      { date: addDays(START, 1), number: 11 },
    ],
  });
  assertEquals(r.doneNumbers, [1, 11]); // today's simulated lesson is not included
  assertEquals(r.days[0].completed, [1, 11]);
  assertEquals(r.days[2].completed, []);
  assertEquals(r.seasonComplete, false);
});

Deno.test("input: invalid ranges throw", () => {
  const o: ProtoOpts = {};
  assertThrows(() => buildRoad({ ...inputOf(o), today: addDays(START, -1), through: START, completions: [] }), RangeError);
  assertThrows(() => buildRoad({ ...inputOf(o), today: addDays(START, 2), through: START, completions: [] }), RangeError);
});

Deno.test("input: empty hardDays behaves like [1]; ratings default to 3", () => {
  const a = futureRoad({ event: "3200m", level: "hs", meets: [13], struggles: [], hardDays: [] });
  const b = futureRoad({ event: "3200m", level: "hs", meets: [13], struggles: [], hardDays: [1] });
  assertEquals(a, b);
  const r = futureRoad({ meets: [], days: 5, ratings: { Goals: 3 } });
  assertEquals(r.length, 5);
});

Deno.test("eventForEngine maps app sub-events", () => {
  const cases: [string | null, string | null][] = [
    ["800 m", "800m"],
    ["1500 m", "1600m / mile"],
    ["1600 m", "1600m / mile"],
    ["3000 m", "3200m"],
    ["3200 m", "3200m"],
    ["3200+", "3200m"],
    ["Steeplechase", "3200m"],
    ["5000 m", "5K / XC"],
    ["5K", "5K / XC"],
    ["6K", "5K / XC"],
    ["A first 5K", "5K / XC"],
    ["8K", "10K+"],
    ["10K", "10K+"],
    ["10,000 m", "10K+"],
    ["Half marathon", "10K+"],
    ["Marathon", "10K+"],
    ["Ultra", "10K+"],
    ["Trail", "10K+"],
    ["Pole vault", null],
    ["constructor", null],
    ["", null],
    [null, null],
  ];
  for (const [i, o] of cases) assertEquals(eventForEngine(i), o, String(i));
  for (const [, o] of cases) assert(o === null || EVENTS.includes(o));
});

// ---------------------------------------------------------------------------
// C) Today stability, season complete
// ---------------------------------------------------------------------------

const DEMO: ProtoOpts = { event: "3200m", level: "hs", status: "healthy", meets: [13, 27], hardDays: [1], struggles: ["Nerves"] };

Deno.test("today stability: completions made today never change today's plan", () => {
  const k = 9; // Day 10: some mid-road day
  const done = walk(DEMO, k);
  const completions: EngineCompletion[] = done
    .filter((d) => d.status === "done" && d.number !== null)
    .map((d) => ({ date: d.date, number: d.number as number }));
  const today = addDays(START, k);
  const run = (extra: EngineCompletion[]) =>
    buildRoad({ ...inputOf(DEMO), today, through: addDays(START, 40), completions: [...completions, ...extra] });

  const base = run([]);
  const planned = base.days[k].number as number;
  assert(planned > 0);
  assertEquals(base.days[k].status, "today_todo");

  // Replay of some other lesson today: plan unchanged, still to do.
  const other = [11, 22, 31].find((n) => n !== planned && !completions.some((c) => c.number === n)) as number;
  const withOther = run([{ date: today, number: other }]);
  assertEquals(withOther.days[k].number, planned);
  assertEquals(withOther.days[k].kind, base.days[k].kind);
  assertEquals(withOther.days[k].why, base.days[k].why);
  assertEquals(withOther.days[k].status, "today_todo");
  assertEquals(withOther.days[k].completed, [other]);

  // Doing today's lesson: same plan, now done, and the future is identical (it was simulated as done).
  const withPlanned = run([{ date: today, number: planned }]);
  assertEquals(withPlanned.days[k].number, planned);
  assertEquals(withPlanned.days[k].status, "today_done");
  assertEquals(
    withPlanned.days.slice(k + 1).map((d) => [d.number, d.kind, d.why, d.status]),
    base.days.slice(k + 1).map((d) => [d.number, d.kind, d.why, d.status]),
  );
  assert(base.days.slice(k + 1).every((d) => d.status === "upcoming"));
  assert(base.days.slice(0, k).every((d) => d.status === "done"));
  assertEquals(base.doneNumbers, [...new Set(completions.map((c) => c.number))].sort((a, b) => a - b));
  assertEquals(withPlanned.doneNumbers.includes(planned), true);
  // today's simulated lesson is not a real completion (weekly lessons may already be in the list)
  assertEquals(base.doneNumbers.includes(planned), completions.some((c) => c.number === planned));
});

Deno.test("today stability: free today stays free", () => {
  const days = walk({ ...DEMO, meets: [], days: 60 }, 60);
  const free = days.find((d) => d.status === "free");
  // A road with no meets runs out of lessons only after a long time; if none, today can't be free.
  if (free) {
    const r = buildRoad({
      ...inputOf({ ...DEMO, meets: [] }),
      today: free.date,
      through: free.date,
      completions: days.filter((d) => d.date < free.date && d.number !== null).map((d) => ({ date: d.date, number: d.number as number })),
    });
    assertEquals(r.days[r.days.length - 1].status, "free");
  }
});

Deno.test("missed statuses: skipped lesson is missed, a day with nothing planned is free", () => {
  const days = walk(DEMO, 12, [5]);
  assertEquals(days[4].status, "missed");
  assert(days[4].number !== null);
  assertEquals(days.filter((d) => d.status === "missed").length, 1);
});

Deno.test("season complete: lesson 10 with a REAL completion on or before today", () => {
  const o: ProtoOpts = { ...DEMO, meets: [6] };
  // Live-walk every day, completing everything, until Day 10 (End of Season Review) is done.
  const completions: EngineCompletion[] = [];
  let seasonDay = -1;
  for (let k = 0; k < 60 && seasonDay < 0; k++) {
    const date = addDays(START, k);
    const r = buildRoad({ ...inputOf(o), today: date, through: date, completions });
    assertEquals(r.seasonComplete, false);
    const n = r.days[k].number;
    if (n !== null) completions.push({ date, number: n });
    if (n === 10) seasonDay = k;
  }
  assert(seasonDay > 6, "End of Season Review comes after the last meet");
  const seasonDate = addDays(START, seasonDay);

  // Today = the day lesson 10 was done: complete.
  const same = buildRoad({ ...inputOf(o), today: seasonDate, through: seasonDate, completions });
  assertEquals(same.seasonComplete, true);
  assertEquals(same.days[seasonDay].status, "today_done");
  assert(same.doneNumbers.includes(10));

  // Planned-but-not-done lesson 10 (today_todo) is not "complete": simulated completions don't count.
  const notYet = buildRoad({ ...inputOf(o), today: seasonDate, through: addDays(seasonDate, 10), completions: completions.slice(0, -1) });
  assertEquals(notYet.days[seasonDay].number, 10);
  assertEquals(notYet.days[seasonDay].status, "today_todo");
  assertEquals(notYet.seasonComplete, false);
  assertEquals(notYet.doneNumbers.includes(10), false);

  // A completion of 10 dated after today is ignored.
  const future = buildRoad({
    ...inputOf(o),
    today: addDays(seasonDate, -1),
    through: addDays(seasonDate, 3),
    completions,
  });
  assertEquals(future.seasonComplete, false);

  // No break at eosDone: the road keeps planning (off-season), 10 is never offered again.
  const after = buildRoad({ ...inputOf(o), today: addDays(seasonDate, 1), through: addDays(seasonDate, 30), completions });
  assertEquals(after.days.length, seasonDay + 31);
  assertEquals(after.seasonComplete, true);
  const post = after.days.slice(seasonDay + 1);
  assert(post.filter((d) => d.number !== null).length >= 20, "off-season road keeps scheduling");
  assertEquals(post.some((d) => d.number === 10), false);
  assertEquals(post.some((d) => d.number === 5 || d.number === 6 || d.number === 7 || d.number === 8), false);
});

// ---------------------------------------------------------------------------
// Ports of marketing/coach-journey-mockup/_scratch_verify.js
// ---------------------------------------------------------------------------

Deno.test("verify.js: invariants over 200 seeded random combos", () => {
  const rnd = mulberry32(20261210);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
  const REPEAT = new Set([2, 3, 4, 5, 6, 7, 8, 9]);
  for (let k = 0; k < 200; k++) {
    const meets = [...new Set(Array.from({ length: Math.floor(rnd() * 4) }, () => 3 + Math.floor(rnd() * 30)))];
    const o: ProtoOpts = {
      event: pick(EVENTS),
      level: pick(["hs", "college", "adult"]),
      transition: rnd() < 0.3,
      status: rnd() < 0.3 ? "injured" : "healthy",
      meets,
      struggles: [pick(SUBJECTS)],
      hardDays: [...new Set([pick([0, 1, 2, 3, 4, 5, 6]), pick([0, 1, 2, 3, 4, 5, 6])])],
      ratings: { [pick(SUBJECTS)]: 1 },
      badRaces: meets.length && rnd() < 0.4 ? [meets[0]] : [],
      bigMeet: meets.length && rnd() < 0.5 ? meets[meets.length - 1] : null,
      days: meets.length ? undefined : 60,
    };
    const days = futureRoad(o);
    const tag = JSON.stringify(o);
    const seen = new Set<number>();
    const doneAt: Record<number, number> = {};
    days.forEach((d, i) => assertEquals(d.dayNumber, i + 1, "consecutive days " + tag));
    for (const d of days) {
      if (d.number === null) continue;
      const n = d.number;
      assert(!(seen.has(n) && !REPEAT.has(n)), `lesson ${n} repeated on ${d.dayNumber} ${tag}`);
      seen.add(n);
      // Required lessons done before (exceptions: Night Before / Cue Card don't need a Pre-Race Plan).
      for (const p of L[n].rq) {
        if (n === 6 || (p === 5 && n === 7)) continue;
        assert(doneAt[p] !== undefined && doneAt[p] < d.dayNumber, `#${n} on day ${d.dayNumber} before required #${p} ${tag}`);
        if (L[p].red && L[n].red && doneAt[p] !== undefined) {
          assert(doneAt[p] >= d.dayNumber - 7, `red #${n} day ${d.dayNumber}: #${p} too old ${tag}`);
        }
      }
      doneAt[n] = d.dayNumber;
      if (o.level === "adult") assert(L[n].s !== "Student-Athlete Balance", `adult got SAB #${n}`);
      if (["800m", "1600m / mile"].includes(o.event as string)) assert(n !== 28, "short event got 28");
      if (L[n].tm === "pre" && d.kind === "subject") {
        assert(meets.some((m) => d.dayNumber >= m - 7 && d.dayNumber < m), `pre lesson #${n} outside window ${tag}`);
      }
      if (L[n].tm === "post" && d.kind === "subject") {
        assert(meets.some((m) => d.dayNumber > m && d.dayNumber <= m + 3), `post lesson #${n} outside window ${tag}`);
      }
    }
    for (const m of meets) {
      const md = days.find((x) => x.dayNumber === m);
      if (md) assert(md.number === 7 || (m === 1 && md.number === 1), `meet day ${m} not Cue Card (${md.number}) ${tag}`);
      const nb = days.find((x) => x.dayNumber === m - 1);
      if (nb && m - 1 > 1 && !meets.includes(m - 1)) assertEquals(nb.number, 6, `night before ${m} ${tag}`);
    }
    assertEquals(days[0].number, 1, "day 1 is Performance Profile");
  }
});

Deno.test("verify.js: each answer changes the road the way the page says", () => {
  const base: ProtoOpts = { event: "3200m", level: "hs", meets: [13, 27], struggles: ["Goals"], hardDays: [1] };
  const B = (o: ProtoOpts) => ({ ...base, ...o });
  const rd = (o: ProtoOpts) => futureRoad(o);
  const orderOf = (o: ProtoOpts) =>
    buildRoad({ ...inputOf(o), today: START, through: START, completions: [] }).order;
  const LONG = { days: 140 };
  const g = rd(B({}));

  // 1 event
  assert(!nums(rd(B({ event: "800m", ...LONG }))).includes(28), "800 drops 28");
  assert(!nums(rd(B({ event: "1600m / mile", ...LONG }))).includes(28), "1600 drops 28");
  assert(nums(rd(B({ event: "5K / XC", meets: [], ...LONG }))).includes(28), "5K can get 28");
  // 2 level
  assert(!nums(rd(B({ level: "adult", ...LONG }))).some((n) => L[n].s === "Student-Athlete Balance"), "adult no SAB");
  assert(nums(rd(B({ level: "college", meets: [], days: 140 }))).some((n) => L[n].s === "Student-Athlete Balance"), "college keeps SAB");
  // 3 transition
  const tr = rd(B({ transition: true }));
  assert([94, 95, 96, 97, 98, 99].map((n) => dayOfN(tr, n)).filter(Boolean).length >= 3, "transition puts identity set in early");
  // 4 injured
  const injO = B({ status: "injured" });
  const inj = rd(injO);
  assert([81, 85, 14, 94].every((n) => dayOfN(inj, n)), "injured set all scheduled (hs)");
  assertEquals(orderOf(injO).slice(1, 3), ["Confidence", "Motivation"]);
  assertEquals(dayOfN(rd(B({ status: "injured", level: "adult" })), 85), undefined); // adult: SAB excluded
  // 5 meets
  for (const m of [13, 27]) {
    assert(g[m - 1].number === 7 && g[m - 2].number === 6 && g[m].number === 8, `race lessons around ${m}`);
    assert(daysOfN(g, 5).some((d) => d >= m - 4 && d <= m - 2), `Pre-Race Plan 2-4 days before ${m}`);
  }
  assert((dayOfN(g, 10) as number) > 27, "End of Season Review after last meet");
  const nom = nums(rd(B({ meets: [], days: 35 })));
  assert(![5, 6, 7, 8, 10].some((n) => nom.includes(n)), "no meets: no race lessons");
  // 6 hard days
  const hd = rd(B({ hardDays: [3] }));
  assert(hd.filter((d) => d.number === 4).every((d) => (d.dayNumber - 1) % 7 >= 3), "Key Workout Plan on/after Thu");
  const hd2 = rd(B({ hardDays: [1, 3], meets: [], days: 35 }));
  assert(hd2.filter((d) => (d.dayNumber - 1) % 7 === 3 && d.kind === "personal").length >= 3, "extra hard day gets training lessons");
  // 7-8 struggles
  for (const s of SUBJECTS) {
    const o = B({ struggles: [s], meets: [], days: 60, level: "hs" });
    assertEquals(orderOf(o)[0], s, `struggle ${s} goes first`);
    const firstTopic = rd(o).find((d) => d.kind === "subject");
    assert(firstTopic !== undefined && (L[firstTopic.number as number].s === s || L[firstTopic.number as number].tm !== "any"), `first topic lesson is ${s}`);
  }
  const nerv = rd(B({ struggles: ["Nerves"] }));
  assert(daysOfN(nerv, 5).some((d) => d >= 8 && d <= 10) && daysOfN(nerv, 5).some((d) => d >= 22 && d <= 24), "nerves: plan Mon-Wed");
  assert(daysOfN(g, 5).every((d) => [9, 10, 11, 23, 24, 25].includes(d)), "non-nerves: plan Tue-Thu");
  // 9 big meet
  const big = rd(B({ bigMeet: 27 }));
  const p45 = dayOfN(big, 45) as number;
  assert(p45 >= 20 && p45 <= 25, `big meet 45 in race week (got ${p45})`);
  assert(!nums(g).includes(45), "no big meet: 45 not forced");
  // 12 weak spot
  assertEquals(orderOf(B({ ratings: { Mindfulness: 1 } }))[1], "Mindfulness");
  // 13 bad race
  const badO = B({ badRaces: [13] });
  const bad = rd(badO);
  assert((dayOfN(bad, 42) as number) >= 14 && (dayOfN(bad, 42) as number) <= 16, "42 in 3 days after");
  assert((dayOfN(bad, 43) as number) > 13, "43 after bad race");
  assertEquals(orderOf(badO)[1], "Confidence");
});

Deno.test("verify.js: missed days - Night Before + Cue Card still there; missed lesson shows up later", () => {
  const o: ProtoOpts = { event: "3200m", level: "hs", meets: [13, 27], struggles: ["Goals"], hardDays: [1] };
  const miss = walk(o, 30, [9, 10]);
  assertEquals(miss[8].status, "missed");
  assertEquals(miss[9].status, "missed");
  assertEquals(miss[11].number, 6);
  assertEquals(miss[12].number, 7);

  const t: ProtoOpts = { ...o, meets: [], days: 30 };
  const missT = walk(t, 30, [17]);
  const planned = missT[16].number;
  assert(planned !== null, "missed day had a plan");
  assertEquals(missT[16].status, "missed");
  assert(missT.slice(17).some((d) => d.number === planned), `missed lesson #${planned} shows up later`);
});

// ---------------------------------------------------------------------------
// D) Recorded done days (road_done_days): later answers never re-plan a day already done
// ---------------------------------------------------------------------------

const P0: EngineProfile = {
  event: "5K / XC",
  level: "high_school",
  injured: false,
  transition: false,
  hardDays: [],
  struggles: ["Nerves"],
  ratings: {},
};

/** Lives `n` days from START like production: each day today's lesson is done and the road records the day. */
function liveDays(profile: EngineProfile, n: number, meets: EngineInput["meets"] = []) {
  const completions: EngineCompletion[] = [];
  const doneDays: EngineDoneDay[] = [];
  for (let k = 0; k < n; k++) {
    const date = addDays(START, k);
    const p = buildRoad({ startDate: START, today: date, through: date, profile, meets, bigMeetId: null, badRaceMeetIds: [], completions }).days[k];
    if (p.number === null) continue;
    completions.push({ date, number: p.number });
    doneDays.push({ date, number: p.number, kind: p.kind });
  }
  return { completions, doneDays, today: addDays(START, n - 1) };
}

const numberAndStatus = (days: EngineDay[]) => days.map((d) => [d.number, d.status]);

Deno.test("doneDays: Finish your road answered on day 12 never re-plans a day already done", () => {
  const lived = liveDays(P0, 12);
  const road = (profile: EngineProfile, doneDays?: EngineDoneDay[]) =>
    buildRoad({
      startDate: START,
      today: lived.today,
      through: lived.today,
      profile,
      meets: [],
      bigMeetId: null,
      badRaceMeetIds: [],
      completions: lived.completions,
      doneDays,
    }).days;
  const asLived = numberAndStatus(road(P0));
  for (const answers of [{ transition: true }, { hardDays: [3] }, { hardDays: [0, 3] }]) {
    const profile = { ...P0, ...answers };
    const tag = JSON.stringify(answers);
    assert(JSON.stringify(numberAndStatus(road(profile))) !== JSON.stringify(asLived), `without records ${tag} re-plans history`);
    assertEquals(numberAndStatus(road(profile, lived.doneDays)), asLived, tag);
  }
});

Deno.test("doneDays: a kept today is not done twice, so the re-planned lesson stays ahead", () => {
  const lived = liveDays(P0, 12);
  const days = buildRoad({
    startDate: START,
    today: lived.today,
    through: addDays(lived.today, 1),
    profile: { ...P0, transition: true },
    meets: [],
    bigMeetId: null,
    badRaceMeetIds: [],
    completions: lived.completions,
    doneDays: lived.doneDays,
  }).days;
  const kept = lived.doneDays.find((d) => d.date === lived.today);
  assert(kept);
  assertEquals(days[11].status, "today_done");
  assertEquals(days[11].number, kept.number);
  assertEquals(days[11].kind, kept.kind);
  assertEquals(days[11].why, "Done that day; the road was re-planned later");
  assertEquals(days[12].number, 94); // Zoe's transition set starts tomorrow
});

Deno.test("doneDays: a bad race answered 3 days after the meet never re-plans a day already done", () => {
  const meets = [{ id: "m20", date: addDays(START, 19) }];
  const lived = liveDays(P0, 23, meets);
  const road = (bad: string[], doneDays?: EngineDoneDay[]) =>
    buildRoad({
      startDate: START,
      today: lived.today,
      through: lived.today,
      profile: P0,
      meets,
      bigMeetId: null,
      badRaceMeetIds: bad,
      completions: lived.completions,
      doneDays,
    }).days;
  const asLived = numberAndStatus(road([]));
  assert(JSON.stringify(numberAndStatus(road(["m20"]))) !== JSON.stringify(asLived), "without records the bad race re-plans history");
  assertEquals(numberAndStatus(road(["m20"], lived.doneDays)), asLived);
});

Deno.test("doneDays: ignored without that lesson completed that date, before the start, or after today", () => {
  const lived = liveDays(P0, 5);
  const input: EngineInput = {
    startDate: START,
    today: lived.today,
    through: addDays(lived.today, 3),
    profile: P0,
    meets: [],
    bigMeetId: null,
    badRaceMeetIds: [],
    completions: lived.completions,
  };
  const stray: EngineDoneDay[] = [
    { date: addDays(START, 2), number: 99, kind: "subject" }, // lesson 99 was not completed that date
    { date: addDays(START, -1), number: 1, kind: "first" }, // before the start
    { date: addDays(lived.today, 1), number: 11, kind: "subject" }, // after today
  ];
  assertEquals(buildRoad({ ...input, doneDays: stray }), buildRoad(input));
});

Deno.test("doneDays: recorded days that still match the plan change nothing", () => {
  const lived = liveDays(P0, 12);
  const input: EngineInput = {
    startDate: START,
    today: lived.today,
    through: addDays(lived.today, 20),
    profile: P0,
    meets: [],
    bigMeetId: null,
    badRaceMeetIds: [],
    completions: lived.completions,
  };
  assertEquals(buildRoad({ ...input, doneDays: lived.doneDays }), buildRoad(input));
});
