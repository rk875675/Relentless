import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  AnswersRequestSchema,
  EventRequestSchema,
  FinishSetupRequestSchema,
  MeetInputSchema,
  MeetPatchSchema,
  PreviewRequestSchema,
  ReflectionInputSchema,
  SetupRequestSchema,
} from "./schemas.ts";

const ok = (s: { safeParse(v: unknown): { success: boolean } }, v: unknown) => s.safeParse(v).success;

const ANSWERS = {
  event_group: "track_distance",
  event: "1600 m",
  level: "college",
  health: "healthy",
  struggle_area: "before_races",
  struggles: ["Nerves"],
  weak_topics: ["Goals", "Identity"],
  eval: { refocus_mid_run: 3, hard_feelings_stay: 4, do_the_work: 5, after_bad_race: 1 },
  meets: [{ kind: "meet", name: "Conference", date: "2026-12-30" }],
};

Deno.test("MeetInput: valid, name rules, dates", () => {
  assert(ok(MeetInputSchema, { kind: "meet", name: "Regionals", date: "2026-12-30" }));
  assert(ok(MeetInputSchema, { kind: "time_trial", name: null, date: "2026-12-30" }));
  assert(ok(MeetInputSchema, { kind: "meet", name: "a".repeat(80), date: "2026-12-30" }));
  assert(!ok(MeetInputSchema, { kind: "meet", name: "a".repeat(81), date: "2026-12-30" }));
  assert(!ok(MeetInputSchema, { kind: "meet", name: "", date: "2026-12-30" }));
  assert(!ok(MeetInputSchema, { kind: "meet", name: "   ", date: "2026-12-30" }));
  assert(!ok(MeetInputSchema, { kind: "race", name: null, date: "2026-12-30" }));
  assert(!ok(MeetInputSchema, { kind: "meet", name: null, date: "2026-02-30" })); // not a real date
  assert(!ok(MeetInputSchema, { kind: "meet", name: null, date: "2026-13-01" }));
  assert(!ok(MeetInputSchema, { kind: "meet", name: null, date: "12/30/2026" }));
  assert(!ok(MeetInputSchema, { kind: "meet", name: null, date: "2026-12-30T00:00:00Z" }));
  assert(!ok(MeetInputSchema, { kind: "meet", name: null })); // date required
  assert(!ok(MeetInputSchema, { kind: "meet", name: null, date: "2026-12-30", extra: 1 })); // strict
  assert(ok(MeetInputSchema, { kind: "meet", name: null, date: "2028-02-29" })); // leap day
});

Deno.test("MeetPatch: partial, at least one field, strict", () => {
  assert(ok(MeetPatchSchema, { name: "New" }));
  assert(ok(MeetPatchSchema, { name: null }));
  assert(ok(MeetPatchSchema, { kind: "time_trial" }));
  assert(ok(MeetPatchSchema, { date: "2027-01-02" }));
  assert(ok(MeetPatchSchema, { kind: "meet", name: null, date: "2027-01-02" }));
  assert(!ok(MeetPatchSchema, {}));
  assert(!ok(MeetPatchSchema, { name: "" }));
  assert(!ok(MeetPatchSchema, { date: "2027-02-31" }));
  assert(!ok(MeetPatchSchema, { id: "x" }));
});

Deno.test("SetupRequest: a full valid body", () => {
  assert(ok(SetupRequestSchema, { mode: "onboarding", answers: ANSWERS }));
  assert(ok(SetupRequestSchema, { mode: "migrated", answers: { ...ANSWERS, eval: null, meets: [] } }));
  assert(ok(SetupRequestSchema, {
    mode: "switched",
    answers: { ...ANSWERS, level: null, health: null, struggle_area: null, struggles: [], weak_topics: [] },
  }));
});

Deno.test("SetupRequest: mode, strictness, limits", () => {
  assert(!ok(SetupRequestSchema, { mode: "other", answers: ANSWERS }));
  assert(!ok(SetupRequestSchema, { mode: "onboarding", answers: ANSWERS, extra: true }));
  assert(!ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, extra: true } }));
  assert(!ok(SetupRequestSchema, { mode: "onboarding" }));
  assert(!ok(SetupRequestSchema, { answers: ANSWERS }));
});

Deno.test("SetupRequest: event must be one of its group's events", () => {
  assert(ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, event_group: "cross_country", event: "5K" } }));
  assert(!ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, event_group: "cross_country", event: "1600 m" } }));
  assert(!ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, event: "1600m" } }));
  assert(!ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, event_group: "nope" } }));
  const groups: [string, string][] = [
    ["cross_country", "6K"],
    ["track_distance", "10,000 m"],
    ["track_distance", "Steeplechase"],
    ["marathon_beyond", "Half marathon"],
    ["marathon_beyond", "Trail"],
    ["for_the_love", "A first 5K"],
    ["for_the_love", "Coming back"],
  ];
  for (const [event_group, event] of groups) {
    assert(ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, event_group, event } }), event);
  }
  assert(!ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, event_group: "for_the_love", event: "Marathon" } }));
});

Deno.test("SetupRequest: topics must be real; struggles at most 2, weak_topics at most 3", () => {
  const with_ = (over: Record<string, unknown>) => ({ mode: "onboarding", answers: { ...ANSWERS, ...over } });
  assert(ok(SetupRequestSchema, with_({ struggles: ["Nerves", "Goals"] })));
  assert(!ok(SetupRequestSchema, with_({ struggles: ["Nerves", "Goals", "Identity"] })));
  assert(!ok(SetupRequestSchema, with_({ struggles: ["Not a topic"] })));
  assert(!ok(SetupRequestSchema, with_({ struggles: ["nerves"] }))); // exact names only
  assert(!ok(SetupRequestSchema, with_({ weak_topics: ["Core"] })));
  assert(ok(SetupRequestSchema, with_({ weak_topics: ["Goals", "Identity", "Nerves"] })));
  assert(!ok(SetupRequestSchema, with_({ weak_topics: ["Goals", "Identity", "Nerves", "Confidence"] })));
  assert(!ok(SetupRequestSchema, with_({ weak_topics: ["Goals", "Identity", "Not a topic"] })));
  assert(ok(SetupRequestSchema, with_({ weak_topics: [] })));
  assert(ok(SetupRequestSchema, with_({ struggles: ["Student-Athlete Balance"] }))); // stripped for adults server-side
});

Deno.test("SetupRequest: enums for level, health, struggle_area", () => {
  const with_ = (over: Record<string, unknown>) => ({ mode: "onboarding", answers: { ...ANSWERS, ...over } });
  assert(!ok(SetupRequestSchema, with_({ level: "pro" })));
  assert(!ok(SetupRequestSchema, with_({ health: "coming_back" })));
  assert(!ok(SetupRequestSchema, with_({ struggle_area: "everything" })));
  assert(ok(SetupRequestSchema, with_({ level: "adult", health: "injured", struggle_area: "believing" })));
});

Deno.test("SetupRequest: eval keys and values", () => {
  const with_ = (e: unknown) => ({ mode: "onboarding", answers: { ...ANSWERS, eval: e } });
  assert(ok(SetupRequestSchema, with_(null)));
  assert(ok(SetupRequestSchema, with_({})));
  assert(ok(SetupRequestSchema, with_({ refocus_mid_run: 1 })));
  assert(!ok(SetupRequestSchema, with_({ refocus_mid_run: 0 })));
  assert(!ok(SetupRequestSchema, with_({ refocus_mid_run: 6 })));
  assert(!ok(SetupRequestSchema, with_({ refocus_mid_run: 2.5 })));
  assert(!ok(SetupRequestSchema, with_({ refocus_mid_run: "3" })));
  assert(!ok(SetupRequestSchema, with_({ unknown_key: 3 })));
  assert(!ok(SetupRequestSchema, with_({ refocus_mid_run: 3, hard_feelings_stay: 3, do_the_work: 3, after_bad_race: 3, x: 1 })));
});

Deno.test("SetupRequest: up to 20 meets", () => {
  const meets = (n: number) => Array.from({ length: n }, () => ({ kind: "meet", name: null, date: "2026-12-30" }));
  assert(ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, meets: meets(20) } }));
  assert(!ok(SetupRequestSchema, { mode: "onboarding", answers: { ...ANSWERS, meets: meets(21) } }));
  assert(!ok(SetupRequestSchema, {
    mode: "onboarding",
    answers: { ...ANSWERS, meets: [{ kind: "meet", name: null, date: "nope" }] },
  }));
});

Deno.test("PreviewRequest wraps the same answers", () => {
  assert(ok(PreviewRequestSchema, { answers: ANSWERS }));
  assert(!ok(PreviewRequestSchema, { answers: { ...ANSWERS, event: "x" } }));
  assert(!ok(PreviewRequestSchema, { answers: ANSWERS, mode: "onboarding" }));
  assert(!ok(PreviewRequestSchema, ANSWERS));
});

Deno.test("PreviewRequest start: strict 0-100 M/A/C, rounded, optional or null", () => {
  const start = { mindfulness: 20.4, acceptance: 30.5, commitment: 100 };
  assert(ok(PreviewRequestSchema, { answers: ANSWERS, start: null }));
  assert(ok(PreviewRequestSchema, { answers: ANSWERS, start }));
  const parsed = PreviewRequestSchema.parse({ answers: ANSWERS, start });
  assertEquals(parsed.start, { mindfulness: 20, acceptance: 31, commitment: 100 });
  assert(ok(PreviewRequestSchema, { answers: ANSWERS, start: { mindfulness: 0, acceptance: 0, commitment: 0 } }));
  assert(!ok(PreviewRequestSchema, { answers: ANSWERS, start: { ...start, commitment: 100.5 } }));
  assert(!ok(PreviewRequestSchema, { answers: ANSWERS, start: { ...start, mindfulness: -1 } }));
  assert(!ok(PreviewRequestSchema, { answers: ANSWERS, start: { ...start, acceptance: "5" } }));
  assert(!ok(PreviewRequestSchema, { answers: ANSWERS, start: { mindfulness: 1, acceptance: 1 } }));
  assert(!ok(PreviewRequestSchema, { answers: ANSWERS, start: { ...start, extra: 1 } }));
});

Deno.test("EventRequest", () => {
  assert(ok(EventRequestSchema, { runs_distance: true }));
  assert(ok(EventRequestSchema, { runs_distance: false }));
  assert(!ok(EventRequestSchema, { runs_distance: "yes" }));
  assert(!ok(EventRequestSchema, {}));
  assert(!ok(EventRequestSchema, { runs_distance: true, x: 1 }));
});

Deno.test("FinishSetupRequest: hard days 0-6 unique, uuid or null meet", () => {
  const id = "7d2f8e0a-1b3c-4d5e-8f90-123456789abc";
  assert(ok(FinishSetupRequestSchema, { hard_days: [1, 4], transition: false, big_meet_id: null }));
  assert(ok(FinishSetupRequestSchema, { hard_days: [], transition: true, big_meet_id: id }));
  assert(ok(FinishSetupRequestSchema, { hard_days: [0, 1, 2, 3, 4, 5, 6], transition: true, big_meet_id: null }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [7], transition: false, big_meet_id: null }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [-1], transition: false, big_meet_id: null }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [1, 1], transition: false, big_meet_id: null }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [1.5], transition: false, big_meet_id: null }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [0, 1, 2, 3, 4, 5, 6, 0], transition: false, big_meet_id: null }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [1], transition: "no", big_meet_id: null }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [1], transition: false, big_meet_id: "abc" }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [1], transition: false }));
  assert(!ok(FinishSetupRequestSchema, { hard_days: [1], transition: false, big_meet_id: null, extra: 1 }));
});

Deno.test("ReflectionInput: result enum, 2000-char limits, blank -> null", () => {
  assert(ok(ReflectionInputSchema, { result: "great", went_well: null, was_hard: null }));
  assert(ok(ReflectionInputSchema, { result: "not_my_best", went_well: "x".repeat(2000), was_hard: "y" }));
  assert(!ok(ReflectionInputSchema, { result: "not_my_best", went_well: "x".repeat(2001), was_hard: null }));
  assert(!ok(ReflectionInputSchema, { result: "meh", went_well: null, was_hard: null }));
  assert(!ok(ReflectionInputSchema, { result: "bad", went_well: null }));
  assert(!ok(ReflectionInputSchema, { result: "bad", went_well: null, was_hard: null, extra: 1 }));
  const parsed = ReflectionInputSchema.parse({ result: "bad", went_well: "   ", was_hard: "  tough  " });
  assertEquals(parsed, { result: "bad", went_well: null, was_hard: "tough" });
});

Deno.test("AnswersRequest: uuid, <= 20 answers, 1-4000 chars, block bounds", () => {
  const id = "7d2f8e0a-1b3c-4d5e-8f90-123456789abc";
  const a = (answer: string, block_index = 0, block_type = "journal_prompt") => ({ block_index, block_type, answer });
  assert(ok(AnswersRequestSchema, { lesson_id: id, answers: [a("hello")] }));
  assert(ok(AnswersRequestSchema, { lesson_id: id, answers: [] }));
  assert(ok(AnswersRequestSchema, { lesson_id: id, answers: [a("x".repeat(4000))] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [a("x".repeat(4001))] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [a("")] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: "nope", answers: [a("x")] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: Array.from({ length: 21 }, (_, i) => a("x", i)) }));
  assert(ok(AnswersRequestSchema, { lesson_id: id, answers: Array.from({ length: 20 }, (_, i) => a("x", i)) }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [a("x", -1)] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [a("x", 100)] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [a("x", 1.5)] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [a("x", 0, "")] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [a("x", 0, "t".repeat(41))] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [{ ...a("x"), extra: 1 }] }));
  assert(!ok(AnswersRequestSchema, { lesson_id: id, answers: [a("x")], extra: 1 }));
  // whitespace-only passes the schema (length >= 1) and is skipped by the handler
  assert(ok(AnswersRequestSchema, { lesson_id: id, answers: [a("   ")] }));
});
