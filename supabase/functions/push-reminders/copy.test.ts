import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  calendarDaysBetween,
  legacyReminderBody,
  resolveTrialReminder,
  trialCompletedToday,
  type TrialLessonProgress,
} from "./copy.ts";

const TODAY = "2026-10-24";

function progress(overrides: Partial<TrialLessonProgress> = {}): TrialLessonProgress {
  return {
    count: 0,
    lastLocalDate: null,
    nudgedBefore: false,
    ...overrides,
  };
}

Deno.test("calendarDaysBetween counts whole local days", () => {
  assertEquals(calendarDaysBetween("2026-10-24", "2026-10-24"), 0);
  assertEquals(calendarDaysBetween("2026-10-23", "2026-10-24"), 1);
  assertEquals(calendarDaysBetween("2026-10-22", "2026-10-24"), 2);
});

Deno.test("trialCompletedToday is true when any completion signal is today", () => {
  assertEquals(trialCompletedToday("2026-10-24", null, null, TODAY), true);
  assertEquals(trialCompletedToday(null, "2026-10-24", null, TODAY), true);
  assertEquals(trialCompletedToday(null, null, "2026-10-24", TODAY), true);
  assertEquals(trialCompletedToday("2026-10-23", "2026-10-23", null, TODAY), false);
  assertEquals(trialCompletedToday(null, null, null, TODAY), false);
});

Deno.test("legacy reminder copy is unchanged", () => {
  assertEquals(legacyReminderBody("evening_nudge", 0), "Your daily workout is waiting.");
  assertEquals(
    legacyReminderBody("multi_day_miss", 4),
    "It's been 4 days since your last workout. Pick up where you left off.",
  );
});

Deno.test("trial copy: no lessons yet", () => {
  assertEquals(resolveTrialReminder(progress(), TODAY, false), {
    type: "trial_progress",
    days: 0,
    body: "Your first workout is waiting.",
  });
  assertEquals(resolveTrialReminder(progress({ nudgedBefore: true }), TODAY, false), {
    type: "trial_progress",
    days: 0,
    body: "Your first workout is still waiting.",
  });
});

Deno.test("trial copy: one or two lessons, not today", () => {
  assertEquals(
    resolveTrialReminder(progress({ count: 1, lastLocalDate: "2026-10-23" }), TODAY, false),
    { type: "trial_progress", days: 0, body: "Your second workout is waiting." },
  );
  assertEquals(
    resolveTrialReminder(progress({ count: 1, lastLocalDate: "2026-10-22" }), TODAY, false),
    {
      type: "trial_progress",
      days: 2,
      body: "It's been 2 days. Your second workout is waiting.",
    },
  );
  assertEquals(
    resolveTrialReminder(progress({ count: 2, lastLocalDate: "2026-10-23" }), TODAY, false),
    { type: "trial_progress", days: 0, body: "Your third workout is waiting." },
  );
  assertEquals(
    resolveTrialReminder(progress({ count: 2, lastLocalDate: "2026-10-19" }), TODAY, false),
    {
      type: "trial_progress",
      days: 5,
      body: "It's been 5 days. Your third workout is waiting.",
    },
  );
});

Deno.test("trial copy: already did a lesson today", () => {
  assertEquals(resolveTrialReminder(progress({ count: 1, lastLocalDate: TODAY }), TODAY, true), {
    type: "trial_progress",
    days: 0,
    body: "Today's done. Come back tomorrow for the second.",
  });
  assertEquals(resolveTrialReminder(progress({ count: 2, lastLocalDate: TODAY }), TODAY, true), {
    type: "trial_progress",
    days: 0,
    body: "Today's done. Come back tomorrow for the third.",
  });
  assertEquals(resolveTrialReminder(progress({ count: 3, lastLocalDate: TODAY }), TODAY, true), {
    type: "trial_progress",
    days: 0,
    body: "Today's done. Come back tomorrow.",
  });
  assertEquals(resolveTrialReminder(progress({ count: 0 }), TODAY, true), {
    type: "trial_progress",
    days: 0,
    body: "Today's done. Come back tomorrow.",
  });
});

Deno.test("trial copy: 3 or more lessons and nothing today keeps the legacy reminder", () => {
  assertEquals(
    resolveTrialReminder(progress({ count: 3, lastLocalDate: "2026-10-23" }), TODAY, false),
    null,
  );
  assertEquals(
    resolveTrialReminder(progress({ count: 8, lastLocalDate: "2026-10-20" }), TODAY, false),
    null,
  );
});

Deno.test("a future completion date does not produce a negative day count", () => {
  assertEquals(
    resolveTrialReminder(progress({ count: 1, lastLocalDate: "2026-10-25" }), TODAY, false),
    { type: "trial_progress", days: 0, body: "Your second workout is waiting." },
  );
});
