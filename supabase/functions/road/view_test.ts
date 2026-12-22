import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { lessonNumbersOf, LESSON } from "../_shared/road/catalog.ts";
import { addDays, daysBetween } from "../_shared/road/dates.ts";
import {
  buildRoad,
  ENGINE_VERSION,
  type EngineCompletion,
  type EngineDoneDay,
  excludedLessons,
} from "../_shared/road/engine.ts";
import { scoreRScore } from "./rscore.ts";
import type { RoadDay } from "./types.ts";
import {
  type ActiveRoadInput,
  buildActiveRoad,
  buildPreview,
  buildRecalibration,
  courseOf,
  dropAdultTopics,
  effectiveToday,
  engineProfileOf,
  makeQuote,
  projectRScore,
  type RoadLessonRow,
  type RoadMeetRow,
  type RoadProfileRow,
  type RoadSnapshot,
  runRoad,
  unrecordedDoneDays,
  weekdayName,
} from "./view.ts";

// 2026-12-14 is a Monday; 2026-12-17 a Thursday.
const MON = "2026-12-14";
const THU = "2026-12-17";

const LESSONS: RoadLessonRow[] = Array.from({ length: 100 }, (_, i) => ({
  id: `lesson-${i + 1}`,
  sequence: i + 1,
  title: `Row title ${i + 1}`,
  duration_seconds: 180,
}));

function profile(over: Partial<RoadProfileRow> = {}): RoadProfileRow {
  return {
    source: "onboarding",
    started_local_date: MON,
    event_group: "track_distance",
    event: "5000 m",
    level: "college",
    health: "healthy",
    transition: null,
    hard_days: null,
    struggle_area: null,
    struggles: [],
    weak_topics: [],
    big_meet_id: null,
    finish_setup_done: false,
    ...over,
  };
}

function meet(id: string, date: string, over: Partial<RoadMeetRow> = {}): RoadMeetRow {
  return { id, kind: "meet", name: null, meet_date: date, result: null, reflected_at: null, created_at: id, ...over };
}

function snap(over: Partial<RoadSnapshot> = {}): RoadSnapshot {
  return { profile: profile(), meets: [], completions: [], lessons: LESSONS, ...over };
}

const NO_EXTRAS: Pick<ActiveRoadInput, "scores" | "quoteAnswer" | "oldPack"> = {
  scores: null,
  quoteAnswer: null,
  oldPack: null,
};

function active(
  s: RoadSnapshot,
  today = THU,
  extra: Partial<Pick<ActiveRoadInput, "scores" | "quoteAnswer" | "oldPack">> = {},
) {
  return buildActiveRoad({ snapshot: s, today, ...NO_EXTRAS, ...extra });
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

Deno.test("helpers: weekdayName, courseOf, effectiveToday", () => {
  assertEquals(weekdayName(MON), "Mon");
  assertEquals(weekdayName("2026-12-20"), "Sun");
  assertEquals(courseOf("cross_country"), "xc");
  assertEquals(courseOf("track_distance"), "track");
  assertEquals(courseOf("marathon_beyond"), "marathon");
  assertEquals(courseOf("for_the_love"), "marathon");
  assertEquals(courseOf(null), "marathon");
  assertEquals(effectiveToday("2026-12-17", "2026-12-16"), "2026-12-17");
  assertEquals(effectiveToday("2026-12-17", "2026-12-19"), "2026-12-19");
});

Deno.test("helpers: dropAdultTopics only affects adults", () => {
  assertEquals(dropAdultTopics("adult", ["Nerves", "Student-Athlete Balance"]), ["Nerves"]);
  assertEquals(dropAdultTopics("college", ["Nerves", "Student-Athlete Balance"]), ["Nerves", "Student-Athlete Balance"]);
  assertEquals(dropAdultTopics(null, ["Student-Athlete Balance"]), ["Student-Athlete Balance"]);
});

Deno.test("makeQuote: trims, caps at 160 with an ellipsis, null for blank", () => {
  assertEquals(makeQuote(null), null);
  assertEquals(makeQuote("   \n "), null);
  assertEquals(makeQuote("  I stayed calm.  "), "I stayed calm.");
  assertEquals(makeQuote("a".repeat(160)), "a".repeat(160));
  const long = makeQuote("b".repeat(300))!;
  assertEquals(Array.from(long).length, 160);
  assert(long.endsWith("\u2026"));
  assertEquals(long.slice(0, 159), "b".repeat(159));
});

Deno.test("excludedLessons mirrors the engine: lesson 28 for short events, topic 84-87 for adults", () => {
  assertEquals(excludedLessons({ event: "800m", level: "college" }), [28]);
  assertEquals(excludedLessons({ event: "1600m / mile", level: null }), [28]);
  assertEquals(excludedLessons({ event: "3200m", level: "high_school" }), []);
  assertEquals(excludedLessons({ event: null, level: "adult" }), lessonNumbersOf("Student-Athlete Balance"));
  assertEquals(excludedLessons({ event: "800m", level: "adult" }), [28, 84, 85, 86, 87]);
});

Deno.test("engine never plans an excluded lesson (excludedLessons stays in sync)", () => {
  for (const [event, level] of [["800m", "adult"], ["1600m / mile", "college"], ["3200m", "adult"]] as const) {
    const p = profile({ event: event === "800m" ? "800 m" : event === "1600m / mile" ? "1600 m" : "3200 m", level });
    const r = runRoad(snap({ profile: p }), MON, addDays(MON, 140));
    const ex = new Set(excludedLessons(engineProfileOf(p)));
    for (const d of r.days) assert(d.number === null || !ex.has(d.number), `${event}/${level} planned ${d.number}`);
  }
});

Deno.test("engineProfileOf: maps rows to the engine profile", () => {
  const e = engineProfileOf(profile({
    event: "Half marathon",
    health: "injured",
    transition: true,
    hard_days: [2, 4],
    struggles: ["Nerves"],
    weak_topics: ["Goals"],
  }));
  assertEquals(e, {
    event: "10K+",
    level: "college",
    injured: true,
    transition: true,
    hardDays: [2, 4],
    struggles: ["Nerves"],
    ratings: { Goals: 1 },
  });
  assertEquals(engineProfileOf(profile({ event: "Run club" })).event, null);
  assertEquals(engineProfileOf(profile({ transition: null })).transition, false);
  assertEquals(engineProfileOf(profile({ hard_days: null })).hardDays, []);
});

Deno.test("three weak topics all rate 1 and move ahead of every non-weak topic in Zoe's order", () => {
  const weak = ["Identity", "Visualization", "Mindfulness"]; // the last three catalog topics
  const orderFor = (weak_topics: string[]) =>
    buildRoad({
      startDate: MON,
      today: MON,
      through: addDays(MON, 7),
      profile: engineProfileOf(profile({ weak_topics })),
      meets: [],
      bigMeetId: null,
      badRaceMeetIds: [],
      completions: [],
    }).order;
  assertEquals(engineProfileOf(profile({ weak_topics: weak })).ratings, { Identity: 1, Visualization: 1, Mindfulness: 1 });
  const base = orderFor([]);
  const order = orderFor(weak);
  assertEquals(order.slice(0, 3), weak); // ties keep catalog order
  const rest = order.slice(3);
  assertEquals(rest, base.filter((t) => !weak.includes(t))); // the others keep their relative order
  for (const t of weak) assert(order.indexOf(t) < Math.min(...rest.map((r) => order.indexOf(r))), t);
  // the same set of topics, nothing dropped or duplicated
  assertEquals([...order].sort(), [...base].sort());
});

// ---------------------------------------------------------------------------
// Lesson cards
// ---------------------------------------------------------------------------

Deno.test("card: Core lessons are gold for 5-8, grey otherwise, no area, no topic progress", () => {
  const r = active(snap(), MON); // day 1 = lesson 1
  const c1 = r.today.lesson!;
  assertEquals(c1.number, 1);
  assertEquals(c1.topic, "Core");
  assertEquals(c1.area, null);
  assertEquals(c1.color, "grey");
  assertEquals(c1.topic_progress, null);
  assertEquals(c1.id, "lesson-1");
  assertEquals(c1.title, "Row title 1");
  assertEquals(c1.minutes, 3);

  const pre = buildPreview(
    {
      event_group: "track_distance",
      event: "5000 m",
      level: "college",
      health: "healthy",
      struggle_area: null,
      struggles: [],
      weak_topics: [],
      eval: null,
      meets: [{ kind: "meet", name: null, date: addDays(MON, 6) }],
    },
    MON,
    LESSONS,
  );
  const byNumber = new Map(pre.days.filter((d) => d.lesson).map((d) => [d.lesson!.number, d.lesson!]));
  assertEquals(byNumber.get(7)!.color, "gold"); // race day (meet day)
  assertEquals(byNumber.get(6)!.color, "gold");
  assertEquals(byNumber.get(2)?.color ?? "grey", "grey");
});

Deno.test("card: area colors and topic progress", () => {
  // Struggling with Nerves -> Nerves lessons first. Before races = blue.
  const s = snap({ profile: profile({ struggles: ["Nerves"] }) });
  const r = active(s, addDays(MON, 3));
  const nerves = r.days.map((d) => d.lesson).find((l) => l && l.topic === "Nerves");
  assert(nerves, "a Nerves lesson is on the road");
  assertEquals(nerves!.area, "Before races");
  assertEquals(nerves!.color, "blue");
  assertEquals(nerves!.topic_progress!.total, lessonNumbersOf("Nerves").length);
  assertEquals(nerves!.topic_progress!.done, 0);
});

Deno.test("card: topic_progress total excludes engine-excluded lessons", () => {
  const s800 = snap({ profile: profile({ event: "800 m", struggles: ["Present Moment + Focus"] }) });
  const road = active(s800, addDays(MON, 3));
  const focus = road.days.map((d) => d.lesson).find((l) => l && l.topic === "Present Moment + Focus");
  assert(focus, "focus lesson on road");
  assertEquals(focus!.topic_progress!.total, lessonNumbersOf("Present Moment + Focus").length - 1);

  const adult = active(snap({ profile: profile({ level: "adult", struggles: ["Goals"] }) }), addDays(MON, 3));
  const anyBalance = adult.days.some((d) => d.lesson?.topic === "Student-Athlete Balance");
  assertEquals(anyBalance, false);
});

Deno.test("card: topic_progress.done counts real completions in that topic", () => {
  // Goals (11-16) first via struggle. Complete 1 and 11 on Day 1 and Day 2.
  const s = snap({
    profile: profile({ struggles: ["Goals"] }),
    completions: [{ date: MON, number: 1 }, { date: addDays(MON, 1), number: 11 }],
  });
  const r = active(s, addDays(MON, 2));
  const goals = r.days.map((d) => d.lesson).find((l) => l && l.topic === "Goals");
  assert(goals);
  assertEquals(goals!.topic_progress!.done, 1);
});

Deno.test("card: missing row -> id null, catalog title, 1 minute", () => {
  const s = snap({ lessons: LESSONS.filter((l) => l.sequence !== 1) });
  const c = active(s, MON).today.lesson!;
  assertEquals(c.id, null);
  assertEquals(c.title, LESSON[1].t);
  assertEquals(c.minutes, 1);
});

Deno.test("card: minutes = max(1, round(seconds/60))", () => {
  const mk = (sec: number | null) => {
    const rows = LESSONS.map((l) => l.sequence === 1 ? { ...l, duration_seconds: sec } : l);
    return active(snap({ lessons: rows }), MON).today.lesson!.minutes;
  };
  assertEquals(mk(10), 1);
  assertEquals(mk(0), 1);
  assertEquals(mk(null), 1);
  assertEquals(mk(89), 1);
  assertEquals(mk(90), 2);
  assertEquals(mk(600), 10);
});

Deno.test("card: null/empty row title falls back to the catalog title", () => {
  const rows = LESSONS.map((l) => l.sequence === 1 ? { ...l, title: "" } : l);
  assertEquals(active(snap({ lessons: rows }), MON).today.lesson!.title, "Performance Profile");
});

// ---------------------------------------------------------------------------
// Active road
// ---------------------------------------------------------------------------

Deno.test("active: no meets -> days from start through today+7, week Mon-Sun, day numbers", () => {
  const r = active(snap(), THU);
  assertEquals(r.source, "onboarding");
  assertEquals(r.started_on, MON);
  assertEquals(r.day_number, 4);
  assertEquals(r.course, "track");
  assertEquals(r.event_group, "track_distance");
  assertEquals(r.event, "5000 m");
  assertEquals(r.next_meet, null);
  // days: start (3 days before today, within 7) .. today + 7
  assertEquals(r.days[0].date, MON);
  assertEquals(r.days[0].day_number, 1);
  assertEquals(r.days[r.days.length - 1].date, addDays(THU, 7));
  assertEquals(r.days.length, 4 + 7);
  assertEquals(r.today.date, THU);
  assertEquals(r.today.status, "today_todo");
  assertEquals(r.today.weekday, "Thu");
  assertEquals(r.week.map((w) => w.weekday), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assertEquals(r.week[0].date, MON);
  assertEquals(r.week[6].date, "2026-12-20");
  assertEquals(r.week[3].status, "today_todo");
  assertEquals(r.week[4].status, "upcoming");
  assertEquals(r.week[0].status, "missed"); // Day 1's lesson was not completed
});

Deno.test("active: past days are capped at the last 7", () => {
  const today = addDays(MON, 20);
  const r = active(snap(), today);
  assertEquals(r.days[0].date, addDays(today, -7));
  assertEquals(r.days[0].day_number, 14);
});

Deno.test("active: week strip marks dates before the start as before_start", () => {
  const start = "2026-12-16"; // Wednesday
  const r = active(snap({ profile: profile({ started_local_date: start }) }), THU);
  assertEquals(r.week.map((w) => w.status), [
    "before_start",
    "before_start",
    "missed",
    "today_todo",
    "upcoming",
    "upcoming",
    "upcoming",
  ]);
  assertEquals(r.days[0].date, start);
});

Deno.test("active: horizon is the next meet; next_meet, meets, days_until", () => {
  const m1 = meet("m1", addDays(THU, 5));
  const m2 = meet("m2", addDays(THU, 12), { kind: "time_trial", name: "TT" });
  const past = meet("m0", addDays(THU, -2), { result: "great", reflected_at: "2026-12-16T10:00:00Z" });
  const r = active(snap({ meets: [m2, past, m1] }), THU);
  assertEquals(r.next_meet!.id, "m1");
  assertEquals(r.next_meet!.days_until, 5);
  assertEquals(r.days[r.days.length - 1].date, addDays(THU, 5));
  assertEquals(r.meets.map((m) => m.id), ["m0", "m1", "m2"]);
  assertEquals(r.meets[0].days_until, -2);
  assertEquals(r.meets[0].reflected, true);
  assertEquals(r.meets[0].result, "great");
  assertEquals(r.meets[2].kind, "time_trial");
  assertEquals(r.meets[2].name, "TT");
  // the meet attaches to its day
  const day = r.days.find((d) => d.date === m1.meet_date)!;
  assertEquals(day.meet!.id, "m1");
  assertEquals(day.lesson!.number, 7); // meet day card
  assertEquals(day.kind, "race");
});

Deno.test("active: a meet today is the next meet (date >= today) with days_until 0", () => {
  const r = active(snap({ meets: [meet("m1", THU)] }), THU);
  assertEquals(r.next_meet!.days_until, 0);
  assertEquals(r.days[r.days.length - 1].date, THU);
  assertEquals(r.today.meet!.id, "m1");
});

Deno.test("active: the engine runs through Sunday so the week strip is complete even when the meet is earlier", () => {
  const r = active(snap({ meets: [meet("m1", addDays(THU, 1))] }), THU);
  assertEquals(r.days[r.days.length - 1].date, addDays(THU, 1)); // visible horizon
  assertEquals(r.week[6].status, "upcoming"); // Sunday still computed
});

Deno.test("active: pending_reflection = most recent unreflected meet within the last 7 days", () => {
  const old = meet("old", addDays(THU, -8));
  const a = meet("a", addDays(THU, -5));
  const b = meet("b", addDays(THU, -1));
  const done = meet("c", addDays(THU, -1), { reflected_at: "2026-12-16T00:00:00Z", created_at: "z" });
  assertEquals(active(snap({ meets: [old, a, b] })).pending_reflection!.id, "b");
  assertEquals(active(snap({ meets: [old, a, done] })).pending_reflection!.id, "a");
  assertEquals(active(snap({ meets: [old] })).pending_reflection, null);
  assertEquals(active(snap({ meets: [meet("t", THU)] })).pending_reflection, null); // today is not passed
  assertEquals(active(snap({ meets: [meet("edge", addDays(THU, -7))] })).pending_reflection!.id, "edge");
});

Deno.test("active: needs_finish_setup needs lesson 1 done and the step unanswered", () => {
  const done1 = [{ date: MON, number: 1 }];
  assertEquals(active(snap()).needs_finish_setup, false);
  assertEquals(active(snap({ completions: done1 })).needs_finish_setup, true);
  assertEquals(
    active(snap({ completions: done1, profile: profile({ finish_setup_done: true }) })).needs_finish_setup,
    false,
  );
});

Deno.test("active: today done -> quote and status today_done", () => {
  const s = snap({ completions: [{ date: MON, number: 1 }] });
  const r = active(s, MON, { quoteAnswer: "  I stay calm.  " });
  assertEquals(r.today.status, "today_done");
  assertEquals(r.quote, "I stay calm.");
  // not done -> no quote even if an answer exists
  assertEquals(active(snap(), MON, { quoteAnswer: "text" }).quote, null);
  // done with no answer -> null
  assertEquals(active(s, MON).quote, null);
});

Deno.test("active: today's lesson is decided before today (finishing it never changes today)", () => {
  const before = active(snap(), addDays(MON, 1));
  const after = active(snap({ completions: [{ date: addDays(MON, 1), number: before.today.lesson!.number }] }), addDays(MON, 1));
  assertEquals(after.today.lesson!.number, before.today.lesson!.number);
  assertEquals(after.today.status, "today_done");
});

Deno.test("active: season_complete once lesson 10 is really completed", () => {
  assertEquals(active(snap()).season_complete, false);
  assertEquals(active(snap({ completions: [{ date: MON, number: 10 }] })).season_complete, true);
});

Deno.test("active: r_score from user_progress, rounded and clamped; null without a row", () => {
  assertEquals(active(snap()).r_score, null);
  assertEquals(
    active(snap(), THU, { scores: { mindfulness: 20.4, acceptance: 30, commitment: 40 } }).r_score,
    { value: 30, mindfulness: 20, acceptance: 30, commitment: 40 },
  );
  assertEquals(
    active(snap(), THU, { scores: { mindfulness: 120, acceptance: -4, commitment: 40 } }).r_score,
    { value: 47, mindfulness: 100, acceptance: 0, commitment: 40 },
  );
});

Deno.test("active: profile answers and old_pack are passed through", () => {
  const pack = { program_id: "p", title: "Pack", day: 3, total: 30 };
  const r = active(
    snap({
      profile: profile({
        source: "migrated",
        level: "adult",
        health: "injured",
        transition: true,
        hard_days: [1, 3],
        struggle_area: "before_races",
        struggles: ["Nerves"],
        weak_topics: ["Goals"],
        big_meet_id: "x",
      }),
    }),
    THU,
    { oldPack: pack },
  );
  assertEquals(r.source, "migrated");
  assertEquals(r.old_pack, pack);
  assertEquals(r.profile, {
    level: "adult",
    health: "injured",
    transition: true,
    hard_days: [1, 3],
    struggle_area: "before_races",
    struggles: ["Nerves"],
    weak_topics: ["Goals"],
    big_meet_id: "x",
  });
});

Deno.test("active: clock skew (today before the start) is treated as the start day", () => {
  const r = active(snap({ profile: profile({ started_local_date: "2026-12-18" }) }), THU);
  assertEquals(r.today.date, "2026-12-18");
  assertEquals(r.day_number, 1);
  assertEquals(r.today.lesson!.number, 1);
});

Deno.test("active: toolkit groups finished lessons by topic in Zoe's order, Core last, by number", () => {
  const s = snap({
    completions: [
      { date: MON, number: 1 },
      { date: addDays(MON, 1), number: 12 },
      { date: addDays(MON, 2), number: 11 },
      { date: addDays(MON, 2), number: 31 },
      { date: addDays(MON, 3), number: 11 }, // redo: last_done moves to the latest date
      { date: addDays(MON, 3), number: 5 },
    ],
  });
  const r = active(s, addDays(MON, 3));
  assertEquals(r.toolkit.map((g) => g.topic), ["Goals", "Nerves", "Core"]);
  const goals = r.toolkit[0];
  assertEquals(goals.area, "Training");
  assertEquals(goals.color, "cream");
  assertEquals(goals.lessons, [
    { id: "lesson-11", number: 11, title: "Row title 11", last_done: addDays(MON, 3) },
    { id: "lesson-12", number: 12, title: "Row title 12", last_done: addDays(MON, 1) },
  ]);
  assertEquals(r.toolkit[1].color, "blue");
  const core = r.toolkit[2];
  assertEquals(core.area, null);
  assertEquals(core.color, "grey");
  assertEquals(core.lessons.map((l) => l.number), [1, 5]);
});

Deno.test("active: toolkit ignores completions after today and skips lessons with no row", () => {
  const s = snap({
    lessons: LESSONS.filter((l) => l.sequence !== 11),
    completions: [{ date: MON, number: 11 }, { date: addDays(THU, 1), number: 12 }, { date: MON, number: 13 }],
  });
  const r = active(s, THU);
  assertEquals(r.toolkit.length, 1);
  assertEquals(r.toolkit[0].lessons.map((l) => l.number), [13]);
});

Deno.test("active: toolkit is empty with no completions", () => {
  assertEquals(active(snap()).toolkit, []);
});

Deno.test("active: a bad-race reflection changes the road (engine badRaces)", () => {
  const m = meet("m1", addDays(MON, 6));
  const completions = [{ date: addDays(MON, 7), number: 8 }]; // Post Race Reflection the day after
  const today = addDays(MON, 8);
  const good = active(snap({ meets: [m], completions }), today);
  const bad = active(
    snap({ meets: [{ ...m, result: "bad", reflected_at: "2026-12-21T00:00:00Z" }], completions }),
    today,
  );
  assertEquals(bad.today.lesson!.number, 42); // Bad Race? Now What?
  assert(good.today.lesson!.number !== 42);
});

Deno.test("active: matches the engine for the same inputs", () => {
  const s = snap({ meets: [meet("m1", addDays(THU, 9))], completions: [{ date: MON, number: 1 }] });
  const r = active(s, THU);
  const e = buildRoad({
    startDate: MON,
    today: THU,
    through: addDays(THU, 9),
    profile: engineProfileOf(s.profile),
    meets: [{ id: "m1", date: addDays(THU, 9) }],
    bigMeetId: null,
    badRaceMeetIds: [],
    completions: [{ date: MON, number: 1 }],
  });
  for (const d of r.days) {
    const ed = e.days.find((x) => x.date === d.date)!;
    assertEquals(d.lesson?.number ?? null, ed.number);
    assertEquals(d.status, ed.status);
    assertEquals(d.kind, ed.kind);
    assertEquals(d.day_number, ed.dayNumber);
  }
  assertEquals(daysBetween(MON, THU) + 1, r.day_number);
});

// ---------------------------------------------------------------------------
// Recalibration
// ---------------------------------------------------------------------------

Deno.test("recalibration: identical states -> unchanged, today..today+7", () => {
  const s = snap();
  const r = buildRecalibration(s, s, THU);
  assertEquals(r.changed, false);
  assertEquals(r.days[0].date, THU);
  assertEquals(r.days[r.days.length - 1].date, addDays(THU, 7));
  assertEquals(r.days.length, 8);
  for (const d of r.days) assertEquals(d.changed, false);
  assertEquals(r.days[0].weekday, "Thu");
});

Deno.test("recalibration: adding a meet changes upcoming days and extends to the later horizon", () => {
  const before = snap();
  const after = snap({ meets: [meet("m1", addDays(THU, 10))] });
  const r = buildRecalibration(before, after, THU);
  assertEquals(r.changed, true);
  assertEquals(r.days[r.days.length - 1].date, addDays(THU, 10));
  const day = r.days.find((d) => d.date === addDays(THU, 10))!;
  assertEquals(day.after!.number, 7);
  assert(day.before === null || day.before.number !== 7);
  assertEquals(day.changed, true);
  const nightBefore = r.days.find((d) => d.date === addDays(THU, 9))!;
  assertEquals(nightBefore.after!.number, 6);
});

Deno.test("recalibration: removing the meet extends to the earlier-horizon's later date", () => {
  const before = snap({ meets: [meet("m1", addDays(THU, 10))] });
  const after = snap();
  const r = buildRecalibration(before, after, THU);
  assertEquals(r.days[r.days.length - 1].date, addDays(THU, 10));
  assertEquals(r.changed, true);
});

Deno.test("recalibration: Finish your road (hard days) changes days; `changed` is per day", () => {
  const before = snap({ completions: [{ date: MON, number: 1 }] });
  const after = snap({
    completions: [{ date: MON, number: 1 }],
    profile: profile({ hard_days: [4], transition: true, finish_setup_done: true }),
  });
  const r = buildRecalibration(before, after, THU);
  assertEquals(r.changed, true);
  for (const d of r.days) assertEquals(d.changed, (d.before?.number ?? null) !== (d.after?.number ?? null));
});

Deno.test("recalibration: starts today, with today's plan before the change", () => {
  const before = snap({ completions: [{ date: MON, number: 1 }] });
  const after = snap({ completions: [{ date: MON, number: 1 }], profile: profile({ struggles: ["Nerves"] }) });
  const r = buildRecalibration(before, after, THU);
  assertEquals(r.days[0].date, THU);
  assert(r.days[0].before !== null);
});

/** Lives `n` days from MON: each day today's lesson is done and recorded, like the road function does. */
function liveRoad(s: RoadSnapshot, n: number) {
  const completions: EngineCompletion[] = [];
  const doneDays: EngineDoneDay[] = [];
  for (let k = 0; k < n; k++) {
    const date = addDays(MON, k);
    const day = runRoad({ ...s, completions }, date, date).days[k];
    if (day.number === null) continue;
    completions.push({ date, number: day.number });
    doneDays.push({ date, number: day.number, kind: day.kind });
  }
  return { completions, doneDays, today: addDays(MON, n - 1) };
}

Deno.test("done days: Finish your road on day 12 only re-plans what is still ahead", () => {
  const lived = liveRoad(snap(), 12);
  const answered = profile({ transition: true, hard_days: [3], finish_setup_done: true });
  const shown = (s: RoadSnapshot) => active(s, lived.today).days.filter((d) => d.date <= lived.today).map((d) => [d.date, d.lesson?.number ?? null, d.status]);

  const asLived = shown(snap({ completions: lived.completions, doneDays: lived.doneDays }));
  assert(
    JSON.stringify(shown(snap({ completions: lived.completions, profile: answered }))) !== JSON.stringify(asLived),
    "without recorded days the answers re-plan history",
  );
  const before = snap({ completions: lived.completions, doneDays: lived.doneDays });
  const after = snap({ completions: lived.completions, doneDays: lived.doneDays, profile: answered });
  assertEquals(shown(after), asLived);
  assertEquals(active(after, lived.today).today.status, "today_done");

  const r = buildRecalibration(before, after, lived.today);
  assertEquals(r.days[0].date, lived.today);
  assertEquals(r.days[0].changed, false);
  assertEquals(r.changed, true); // the transition set is still ahead
});

Deno.test("unrecordedDoneDays: done days not recorded yet, oldest first; recorded, missed and free days skipped", () => {
  const mon = { date: MON, number: 1 };
  const wed = addDays(MON, 2);
  const wedPlan = runRoad(snap({ completions: [mon] }), wed, wed).days[2].number!;
  const thuPlan = runRoad(snap({ completions: [mon, { date: wed, number: wedPlan }] }), THU, THU).days[3].number!;
  const s = snap({
    completions: [mon, { date: wed, number: wedPlan }, { date: THU, number: thuPlan }], // Tuesday missed
    doneDays: [{ date: MON, number: 1, kind: "first" }],
  });
  const days = runRoad(s, THU, THU).days;
  assertEquals(unrecordedDoneDays(s, THU), [
    { date: wed, number: wedPlan, kind: days[2].kind },
    { date: THU, number: thuPlan, kind: days[3].kind },
  ]);
  assertEquals(unrecordedDoneDays({ ...s, doneDays: [...s.doneDays!, ...unrecordedDoneDays(s, THU)] }, THU), []);
  assertEquals(unrecordedDoneDays(snap(), THU), []);
});

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

const ANSWERS = {
  event_group: "cross_country" as const,
  event: "5K",
  level: "high_school" as const,
  health: "healthy" as const,
  struggle_area: "before_races" as const,
  struggles: ["Nerves"],
  weak_topics: [],
  eval: { refocus_mid_run: 5, hard_feelings_stay: 4, do_the_work: 5, after_bad_race: 4 } as Record<string, unknown>,
  meets: [] as { kind: "meet" | "time_trial"; name: string | null; date: string }[],
};

Deno.test("preview: no meets -> Day 1 = today through today+7, no completions", () => {
  const p = buildPreview(ANSWERS, THU, LESSONS);
  assertEquals(p.engine_version, ENGINE_VERSION);
  assertEquals(p.today, THU);
  assertEquals(p.first_meet, null);
  assertEquals(p.days.length, 8);
  assertEquals(p.days[0].date, THU);
  assertEquals(p.days[0].day_number, 1);
  assertEquals(p.days[0].lesson!.number, 1);
  assertEquals(p.days[0].status, "today_todo");
  assertEquals(p.days[1].status, "upcoming");
  assertEquals(p.r_score, { value: 54, mindfulness: 54, acceptance: 48, commitment: 60 });
});

Deno.test("preview: eval null scores like an empty answer set (35)", () => {
  assertEquals(buildPreview({ ...ANSWERS, eval: null }, THU, LESSONS).r_score.value, 35);
});

Deno.test("preview: first meet, ids preview-<index>, horizon", () => {
  const p = buildPreview(
    {
      ...ANSWERS,
      meets: [
        { kind: "meet", name: "Late", date: addDays(THU, 20) },
        { kind: "time_trial", name: null, date: addDays(THU, 9) },
        { kind: "meet", name: "Past", date: addDays(THU, -3) },
      ],
    },
    THU,
    LESSONS,
  );
  assertEquals(p.first_meet, {
    id: "preview-1",
    kind: "time_trial",
    name: null,
    date: addDays(THU, 9),
    days_until: 9,
    result: null,
    reflected: false,
  });
  assertEquals(p.days[p.days.length - 1].date, addDays(THU, 9));
  assertEquals(p.days.length, 10);
  assertEquals(p.days[9].meet!.id, "preview-1");
  assertEquals(p.days[9].lesson!.number, 7);
});

Deno.test("preview: same-date meets keep input order", () => {
  const p = buildPreview(
    {
      ...ANSWERS,
      meets: [
        { kind: "meet", name: "A", date: addDays(THU, 5) },
        { kind: "meet", name: "B", date: addDays(THU, 5) },
      ],
    },
    THU,
    LESSONS,
  );
  assertEquals(p.first_meet!.id, "preview-0");
});

Deno.test("preview: a meet today is the first meet", () => {
  const p = buildPreview({ ...ANSWERS, meets: [{ kind: "meet", name: null, date: THU }] }, THU, LESSONS);
  assertEquals(p.first_meet!.days_until, 0);
  assertEquals(p.days.length, 1);
  assertEquals(p.days[0].meet!.id, "preview-0");
});

Deno.test("preview: adults never get Student-Athlete Balance (even if named as a struggle)", () => {
  const p = buildPreview(
    { ...ANSWERS, level: "adult", struggles: ["Student-Athlete Balance", "Goals"], weak_topics: ["Student-Athlete Balance"] },
    THU,
    LESSONS,
  );
  assertEquals(p.days.some((d) => d.lesson?.topic === "Student-Athlete Balance"), false);
});

Deno.test("preview: hard day defaults to Tuesday and transition is off", () => {
  const p = buildPreview(ANSWERS, THU, LESSONS);
  // From Thursday: Key Workout Plan (4) needs a hard day <= weekday; default Tue so it is allowed to slide in.
  assert(p.days.some((d) => d.lesson?.number === 4 || d.lesson?.number === 62));
  assertEquals(p.days.some((d) => d.kind === "personal" && d.lesson?.topic === "Identity"), false);
});

Deno.test("a start date after the local date is clamped (no throw); runRoad itself rejects today before start", () => {
  buildActiveRoad({ snapshot: snap({ profile: profile({ started_local_date: "2027-01-01" }) }), today: THU, ...NO_EXTRAS });
  assertThrows(() => runRoad(snap(), "2026-12-01", "2026-12-02")); // today before start: engine guard
});

// ---------------------------------------------------------------------------
// Projection (R Score if every day's lesson is done)
// ---------------------------------------------------------------------------

const ALL3 = ["mindfulness", "acceptance", "commitment"] as const;

function tagged(tags: (n: number) => readonly ("mindfulness" | "acceptance" | "commitment")[]): RoadLessonRow[] {
  return LESSONS.map((l) => ({ ...l, tags: tags(l.sequence) }));
}

/** n consecutive days from THU; `lessonOn` gives the lesson number for a day index (null = no lesson). */
function fakeDays(n: number, lessonOn: (i: number) => number | null = (i) => i + 1) {
  return Array.from({ length: n }, (_, i) => {
    const num = lessonOn(i);
    return {
      date: addDays(THU, i),
      day_number: i + 1,
      weekday: weekdayName(addDays(THU, i)),
      status: "upcoming" as const,
      kind: "weekly" as const,
      lesson: num === null ? null : { number: num } as unknown as RoadDay["lesson"],
      meet: null,
    };
  });
}

const S35 = { mindfulness: 35, acceptance: 35, commitment: 35 };

Deno.test("projection: all-three-tag lessons add +8 to each part per day", () => {
  const p = projectRScore(S35, fakeDays(3), tagged(() => ALL3));
  assertEquals(p.start, { value: 35, mindfulness: 35, acceptance: 35, commitment: 35 });
  assertEquals(p.points, [
    { date: THU, value: 35 }, // Day 1 before any lesson
    { date: THU, value: 43 },
    { date: addDays(THU, 1), value: 51 },
    { date: addDays(THU, 2), value: 59 },
  ]);
  assertEquals(p.end, { value: 59, mindfulness: 59, acceptance: 59, commitment: 59 });
});

Deno.test("projection: a single-tag lesson adds +8 to one part (about +2.67 R)", () => {
  const p = projectRScore(S35, fakeDays(3), tagged(() => ["acceptance"]));
  // parts: A 43, 51, 59 with M = C = 35 -> R = round((70 + A) / 3)
  assertEquals(p.points.map((x) => x.value), [35, 38, 40, 43]);
  assertEquals(p.end, { value: 43, mindfulness: 35, acceptance: 59, commitment: 35 });
});

Deno.test("projection: each part is capped at 100", () => {
  const p = projectRScore({ mindfulness: 95, acceptance: 50, commitment: 100 }, fakeDays(2), tagged(() => ALL3));
  assertEquals(p.end, { value: Math.round((100 + 66 + 100) / 3), mindfulness: 100, acceptance: 66, commitment: 100 });
  const full = projectRScore({ mindfulness: 100, acceptance: 100, commitment: 100 }, fakeDays(5), tagged(() => ALL3));
  assertEquals(full.points.map((x) => x.value), [100, 100, 100, 100, 100, 100]);
});

Deno.test("projection: no-lesson days and untagged lessons repeat the previous value", () => {
  const days = fakeDays(4, (i) => (i === 1 ? null : i === 2 ? 3 : 1));
  const p = projectRScore(S35, days, tagged((n) => (n === 3 ? [] : ALL3)));
  assertEquals(p.points.map((x) => x.value), [35, 43, 43, 43, 51]);
  assertEquals(p.points.length, days.length + 1);
  assertEquals(projectRScore(S35, fakeDays(2), LESSONS).points.map((x) => x.value), [35, 35, 35]); // no tags loaded
});

Deno.test("projection: start override is rounded and clamped; points follow it", () => {
  const p = projectRScore({ mindfulness: 20.4, acceptance: 30, commitment: 140 }, fakeDays(1), tagged(() => ["mindfulness"]));
  assertEquals(p.start, { value: 50, mindfulness: 20, acceptance: 30, commitment: 100 });
  assertEquals(p.end, { value: 53, mindfulness: 28, acceptance: 30, commitment: 100 });
  assertEquals(p.points, [{ date: THU, value: 50 }, { date: THU, value: 53 }]);
});

Deno.test("projection: R rounds the part average (no drift from fractions)", () => {
  // M 1 -> 9 with A = C = 1: R = round(11 / 3) = 4; two days: M 17 -> round(19 / 3) = 6.
  const p = projectRScore({ mindfulness: 1, acceptance: 1, commitment: 1 }, fakeDays(2), tagged(() => ["mindfulness"]));
  assertEquals(p.points.map((x) => x.value), [1, 4, 6]);
});

Deno.test("projection: no days -> no points, end = start", () => {
  const p = projectRScore(S35, [], tagged(() => ALL3));
  assertEquals(p.points, []);
  assertEquals(p.end, p.start);
});

Deno.test("preview: projection starts from the eval scores, runs through every preview day, and ends capped", () => {
  const lessons = tagged(() => ALL3);
  const p = buildPreview({ ...ANSWERS, eval: null, meets: [{ kind: "meet", name: null, date: addDays(THU, 13) }] }, THU, lessons);
  assertEquals(p.days.length, 14);
  assertEquals(p.projection.start, { value: 35, mindfulness: 35, acceptance: 35, commitment: 35 });
  assertEquals(p.projection.points.length, 15);
  assertEquals(p.projection.points[0], { date: THU, value: 35 });
  assertEquals(p.projection.points[1], { date: THU, value: 43 });
  assertEquals(p.projection.points[14].date, addDays(THU, 13));
  assertEquals(p.projection.points[14].value, 100);
  assertEquals(p.projection.end, { value: 100, mindfulness: 100, acceptance: 100, commitment: 100 });
  assertEquals(p.r_score.value, 35);
});

Deno.test("preview: start overrides the eval as the projection start (r_score still from the eval)", () => {
  const p = buildPreview(ANSWERS, THU, tagged(() => ["commitment"]), { mindfulness: 10, acceptance: 20, commitment: 30 });
  assertEquals(p.projection.start, { value: 20, mindfulness: 10, acceptance: 20, commitment: 30 });
  assertEquals(p.r_score, { value: 54, mindfulness: 54, acceptance: 48, commitment: 60 });
  assertEquals(p.projection.points.length, p.days.length + 1);
  const last = p.projection.end;
  assertEquals([last.mindfulness, last.acceptance, last.commitment], [10, 20, Math.min(100, 30 + 8 * p.days.filter((d) => d.lesson).length)]);
  assertEquals(buildPreview(ANSWERS, THU, LESSONS, null).projection.start, scoreRScore(ANSWERS.eval));
});
