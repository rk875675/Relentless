import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Eligibility, eligibilityFromSport } from "./eligibility.ts";

const cases: [string | null | undefined, Eligibility, string][] = [
  [null, "other", "null"],
  [undefined, "other", "undefined"],
  ["", "other", "empty"],
  ["   ", "other", "blank"],
  ["Track & Field, Cross Country", "distance", "preset pair"],
  ["Cross Country", "distance", "cross country alone"],
  ["cross-country", "distance", "hyphenated"],
  ["CROSS COUNTRY", "distance", "upper case"],
  ["Track & Field", "track_only", "track only"],
  ["Track and Field", "track_only", "'and' spelling"],
  ["track", "track_only", "bare track"],
  ["Track & Field, Sprints", "track_only", "track plus a non-distance free text"],
  ["Basketball", "other", "other sport"],
  ["Soccer, Swimming", "other", "two other sports"],
  ["Distance running", "distance", "starts with Distance running"],
  ["Distance running · 5K", "distance", "value written by road setup"],
  ["distance running", "distance", "lower case"],
  ["Marathon", "distance", "marathon"],
  ["Half Marathon", "distance", "half marathon"],
  ["Ultra", "distance", "ultra"],
  ["Trail", "distance", "trail"],
  ["5K", "distance", "5k"],
  ["10k", "distance", "10k"],
  ["800m", "distance", "800m with suffix"],
  ["1600 meters", "distance", "1600 meters"],
  ["1500", "distance", "bare 1500"],
  ["10,000", "distance", "10,000 with comma"],
  ["Steeplechase", "distance", "steeplechase"],
  ["Mile", "distance", "mile"],
  ["I'm a runner", "distance", "runner in free text"],
  ["Running", "distance", "running"],
  ["Road race", "distance", "road race"],
  ["XC", "distance", "xc whole word"],
  ["Track & Field, Mile", "distance", "track plus a distance event"],
  ["Soccer, Running", "distance", "other sport plus running"],
  // Whole-word: keywords inside longer words do not count.
  ["Ultrasound tech", "other", "ultra inside a word"],
  ["Trailer hitch", "other", "trail inside a word"],
  ["Miles Davis fan", "other", "mile inside a word"],
  ["Auxc", "other", "xc inside a word"],
  ["5000m", "distance", "5000m"],
  ["18000", "other", "a number that merely contains 8000"],
  // "Running back" is a football position. It is NOT a distance runner: the phrase is
  // blanked out before keyword matching, so a football player stays on today's app.
  ["Football, Running back", "other", "Football + Running back (position, not a runner)"],
  ["Running back", "other", "Running back alone"],
  ["Football, Running backs", "other", "Running backs plural"],
  ["Track & Field, Running back", "track_only", "Running back does not make a track athlete a distance runner"],
  ["Running back, Running", "distance", "a genuine running token elsewhere still counts"],
  ["Football, Cross Country", "distance", "multi-sport with XC"],
];

for (const [sport, expected, label] of cases) {
  Deno.test(`eligibility: ${label} (${JSON.stringify(sport)}) -> ${expected}`, () => {
    assertEquals(eligibilityFromSport(sport), expected);
  });
}

Deno.test("eligibility: at least 15 cases are covered", () => {
  assertEquals(cases.length >= 15, true);
});
