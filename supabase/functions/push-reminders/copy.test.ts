import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  freezeIsAvailable,
  mondayOf,
  resolveMainHour,
  resolveReminderCopy,
  shortPackTitle,
  slotForHour,
  streakIsAlive,
  type ReminderFacts,
} from "./copy.ts";

const TODAY = "2026-11-04";

function facts(overrides: Partial<ReminderFacts> = {}): ReminderFacts {
  return {
    slot: "main",
    trial: false,
    lessonCount: 4,
    programDay: 4,
    packTitle: "Race Day Ready: nerves",
    streak: 12,
    lastActivityDate: "2026-11-03",
    localDate: TODAY,
    freezeUsedOn: null,
    lastTemplateKey: null,
    ...overrides,
  };
}

Deno.test("short pack title drops the subtitle and all-caps shouting", () => {
  assertEquals(shortPackTitle("Race Day Ready: nerves"), "Race Day Ready");
  assertEquals(shortPackTitle("RACE DAY READY"), "Race Day Ready");
  assertEquals(shortPackTitle("  "), null);
});

Deno.test("freeze renews on Monday", () => {
  assertEquals(mondayOf("2026-11-08"), "2026-11-02");
  assertEquals(freezeIsAvailable(null, TODAY), true);
  assertEquals(freezeIsAvailable("2026-11-02", "2026-11-08"), false);
  assertEquals(freezeIsAvailable("2026-11-02", "2026-11-09"), true);
});

Deno.test("streak is alive for one missed day only when a freeze is left", () => {
  assertEquals(streakIsAlive("2026-11-03", TODAY, false), true);
  assertEquals(streakIsAlive("2026-11-02", TODAY, true), true);
  assertEquals(streakIsAlive("2026-11-02", TODAY, false), false);
  assertEquals(streakIsAlive("2026-10-20", TODAY, true), false);
  assertEquals(streakIsAlive(null, TODAY, true), false);
});

Deno.test("main hour prefers a chosen time, then 23.5h inside 7am-8pm, else 8am", () => {
  assertEquals(resolveMainHour(15, new Date("2026-11-03T16:00:00Z"), "America/Chicago"), 15);
  // 10:00am Chicago on Nov 3 + 23.5h = 9:30am Chicago on Nov 4.
  assertEquals(resolveMainHour(null, new Date("2026-11-03T16:00:00Z"), "America/Chicago"), 9);
  // 11:00pm Chicago on Nov 3 + 23.5h = 10:30pm, which is past 8pm.
  assertEquals(resolveMainHour(null, new Date("2026-11-04T05:00:00Z"), "America/Chicago"), 8);
  assertEquals(resolveMainHour(null, null, "America/Chicago"), 8);
});

Deno.test("one slot per hour, and nothing after today's session", () => {
  assertEquals(slotForHour(8, 8, false), "main");
  assertEquals(slotForHour(20, 8, false), "last_chance");
  assertEquals(slotForHour(20, 8, true), null);
  assertEquals(slotForHour(20, 19, false), null);
  assertEquals(slotForHour(20, 20, false), "main");
  assertEquals(slotForHour(14, 8, false), null);
});

Deno.test("a first session names the day and the pack, and rotates", () => {
  const base = {
    trial: true,
    lessonCount: 0,
    programDay: 1,
    packTitle: "Race Day Ready",
    lastActivityDate: null,
    streak: 0,
  };
  const first = resolveReminderCopy(facts(base));
  assertEquals(first, { templateKey: "first_ready", body: "The first session is ready." });
  const next = resolveReminderCopy(facts({ ...base, lastTemplateKey: first.templateKey }));
  assertEquals(next.body, "Start with day 1 of Race Day Ready.");
});

Deno.test("day 1 with a lesson already done uses the regular morning line", () => {
  assertEquals(
    resolveReminderCopy(facts({
      trial: true,
      lessonCount: 1,
      programDay: 1,
      packTitle: "Race Day Ready",
    })).body,
    "You did a session yesterday. Day 1 of Race Day Ready is next.",
  );
});

Deno.test("morning copy follows the gap, and a stuck day keeps changing shape", () => {
  const pack = "30-Day Sprint";
  const stuck = {
    packTitle: pack,
    programDay: 4,
    streak: 12,
    freezeUsedOn: null as string | null,
  };
  assertEquals(
    resolveReminderCopy(facts({ ...stuck, lastActivityDate: "2026-11-15", localDate: "2026-11-16" })).body,
    "You did a session yesterday. Day 4 of 30-Day Sprint is next.",
  );
  const short = resolveReminderCopy(facts({
    ...stuck,
    lastActivityDate: "2026-11-15",
    localDate: "2026-11-17",
  }));
  assertEquals(short.body, "2 days since the last session. Day 4 of 30-Day Sprint is next.");
  assertEquals(
    resolveReminderCopy(facts({
      ...stuck,
      lastActivityDate: "2026-11-15",
      localDate: "2026-11-17",
      lastTemplateKey: short.templateKey,
    })).body,
    "30-Day Sprint is still on day 4.",
  );
  assertEquals(
    resolveReminderCopy(facts({ ...stuck, lastActivityDate: "2026-11-15", localDate: "2026-11-19" })).body,
    "4 days since the last session. Day 4 of 30-Day Sprint is still next.",
  );
  assertEquals(
    resolveReminderCopy(facts({
      ...stuck,
      lastActivityDate: "2026-11-15",
      localDate: "2026-11-20",
      lastTemplateKey: "miss_long_since",
    })).body,
    "30-Day Sprint left off at day 4.",
  );
});

Deno.test("no session on record skips the yesterday line", () => {
  assertEquals(
    resolveReminderCopy(facts({ lastActivityDate: null, streak: 0 })).body,
    "This is day 4 of Race Day Ready.",
  );
});

Deno.test("8pm names the streak and the freeze only while they are real", () => {
  assertEquals(
    resolveReminderCopy(facts({ slot: "last_chance" })).body,
    "The streak is 12 days. Day 4 of Race Day Ready isn't done.",
  );
  assertEquals(
    resolveReminderCopy(facts({
      slot: "last_chance",
      freezeUsedOn: "2026-11-02",
      lastActivityDate: "2026-11-03",
    })).body,
    "This week's streak freeze is already used, and day 4 of Race Day Ready isn't done.",
  );
  assertEquals(
    resolveReminderCopy(facts({
      slot: "last_chance",
      streak: 12,
      lastActivityDate: "2026-10-20",
    })).body,
    "Day 4 of Race Day Ready isn't done yet.",
  );
  assertEquals(
    resolveReminderCopy(facts({
      slot: "last_chance",
      freezeUsedOn: "2026-11-04",
      lastActivityDate: "2026-11-04",
    })).body,
    "Day 4 of Race Day Ready isn't done yet.",
  );
});

Deno.test("8pm lines do not open with Today or Your", () => {
  const bodies = [
    resolveReminderCopy(facts({ slot: "last_chance" })).body,
    resolveReminderCopy(facts({ slot: "last_chance", streak: 0, lastActivityDate: "2026-10-20" })).body,
    resolveReminderCopy(facts({ slot: "last_chance", programDay: null, packTitle: null })).body,
  ];
  for (const body of bodies) {
    const first = body.split(/\s/)[0] ?? "";
    assertEquals(first === "Today" || first === "Today's" || first === "Your" || first === "You're", false);
  }
});

Deno.test("a paid reminder after yesterday names the day and the pack", () => {
  assertEquals(
    resolveReminderCopy(facts()).body,
    "You did a session yesterday. Day 4 of Race Day Ready is next.",
  );
});
