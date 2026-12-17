import { assert, assertEquals, assertStrictEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveReminderCopy, type ReminderFacts } from "./copy.ts";
import {
  addRoadCompletion,
  localDateWindow,
  parseRoadFlag,
  reminderFactsFor,
  ROAD_PROGRAM_ID,
  roadCandidateIds,
  roadDoneToday,
  roadIsAvailable,
  type RoadCompletions,
  roadUserIds,
} from "./road.ts";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

Deno.test("road program id matches the road function", () => {
  assertEquals(ROAD_PROGRAM_ID, "54a672c5-8b06-532a-bb6b-dd4c0efcf302");
});

Deno.test("parseRoadFlag: missing row is off with no testers", () => {
  assertEquals(parseRoadFlag(null), { enabled: false, testerIds: [] });
  assertEquals(parseRoadFlag(undefined), { enabled: false, testerIds: [] });
});

Deno.test("parseRoadFlag: only a true enabled counts; bad tester_ids are ignored", () => {
  assertEquals(parseRoadFlag({ enabled: "true", metadata: null }).enabled, false);
  assertEquals(parseRoadFlag({ enabled: true, metadata: {} }), { enabled: true, testerIds: [] });
  assertEquals(parseRoadFlag({ enabled: false, metadata: { tester_ids: "x" } }).testerIds, []);
  assertEquals(parseRoadFlag({ enabled: false, metadata: { tester_ids: [A, 5, null, B] } }).testerIds, [A, B]);
});

Deno.test("availability: switch on, or listed tester", () => {
  assert(roadIsAvailable({ enabled: true, testerIds: [] }, A));
  assert(roadIsAvailable({ enabled: false, testerIds: [A] }, A));
  assert(!roadIsAvailable({ enabled: false, testerIds: [A] }, B));
});

Deno.test("roadCandidateIds: all when on, only testers when off", () => {
  assertEquals(roadCandidateIds({ enabled: true, testerIds: [] }, [A, B]), [A, B]);
  assertEquals(roadCandidateIds({ enabled: false, testerIds: [B] }, [A, B, C]), [B]);
  assertEquals(roadCandidateIds({ enabled: false, testerIds: [] }, [A, B]), []);
});

Deno.test("roadUserIds: active profile AND available", () => {
  assertEquals([...roadUserIds({ enabled: true, testerIds: [] }, [A, B])].sort(), [A, B]);
  assertEquals([...roadUserIds({ enabled: false, testerIds: [A] }, [A, B])], [A]);
  assertEquals(roadUserIds({ enabled: false, testerIds: [] }, [A, B]).size, 0);
  assertEquals(roadUserIds({ enabled: true, testerIds: [] }, []).size, 0);
});

const base: ReminderFacts & { programTitle: string | null; lessonId: string | null } = {
  slot: "main",
  trial: false,
  lessonCount: 4,
  programDay: 4,
  packTitle: "Race Day Ready: nerves",
  streak: 12,
  lastActivityDate: "2026-11-03",
  localDate: "2026-11-04",
  freezeUsedOn: null,
  lastTemplateKey: null,
  programTitle: "Race Day Ready: nerves",
  lessonId: "11111111-1111-4111-8111-111111111111",
};

Deno.test("reminderFactsFor: non-road returns the very same object", () => {
  const facts: { programTitle: string | null; programDay: number | null; lessonId: string | null; other: number } =
    { programTitle: "Pack", programDay: 3, lessonId: "x", other: 1 };
  assertStrictEquals(reminderFactsFor(facts, false), facts);
});

Deno.test("reminderFactsFor: road drops pack, day and lesson, keeps the rest", () => {
  const facts: { programTitle: string | null; programDay: number | null; lessonId: string | null; other: number } =
    { programTitle: "Pack", programDay: 3, lessonId: "x", other: 1 };
  const out = reminderFactsFor(facts, true);
  assertEquals(out, { programTitle: null, programDay: null, lessonId: null, other: 1 });
  assertEquals(facts.programTitle, "Pack");
});

function copyFor(isRoad: boolean, slot: "main" | "last_chance", trial = false, lessonCount = 4) {
  const f = reminderFactsFor(
    { programTitle: base.programTitle, programDay: base.programDay as number | null, lessonId: base.lessonId },
    isRoad,
  );
  return resolveReminderCopy({
    ...base,
    slot,
    trial,
    lessonCount,
    programDay: f.programDay,
    packTitle: f.programTitle,
  });
}

Deno.test("road main reminder uses the existing plain lines, none name a pack", () => {
  const plain = ["A session is ready.", "The session takes a few minutes.", "No session is done yet today."];
  const copy = copyFor(true, "main");
  assertEquals(copy.templateKey, "morn_ready");
  assert(plain.includes(copy.body));
});

Deno.test("road last chance uses the existing plain evening lines", () => {
  assertEquals(copyFor(true, "last_chance").templateKey, "eve_plain_not_done");
  assertEquals(copyFor(true, "last_chance").body, "Tonight's session isn't done yet.");
});

Deno.test("road trial with no lessons gets the plain first-session line", () => {
  assertEquals(copyFor(true, "main", true, 0).templateKey, "first_ready_plain");
});

Deno.test("non-road copy is unchanged and names the pack", () => {
  const copy = copyFor(false, "main");
  assert(copy.body.includes("Race Day Ready"));
  assertEquals(copy, resolveReminderCopy(base));
});

Deno.test("localDateWindow covers every time zone's today", () => {
  assertEquals(localDateWindow(new Date("2026-12-17T03:00:00Z")), { from: "2026-12-16", to: "2026-12-18" });
  assertEquals(localDateWindow(new Date("2026-12-31T23:59:00Z")), { from: "2026-12-30", to: "2027-01-01" });
});

Deno.test("roadDoneToday: matches the local date per user", () => {
  const done: RoadCompletions = new Map();
  addRoadCompletion(done, A, "2026-12-17");
  addRoadCompletion(done, A, "2026-12-16");
  addRoadCompletion(done, A, null);
  addRoadCompletion(done, B, "2026-12-16");
  assert(roadDoneToday(done, A, "2026-12-17"));
  assert(!roadDoneToday(done, A, "2026-12-18"));
  assert(!roadDoneToday(done, B, "2026-12-17"));
  assert(!roadDoneToday(done, C, "2026-12-17"));
});
