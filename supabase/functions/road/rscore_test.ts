import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { EVAL_KEYS, EVAL_QUESTIONS, EVAL_VERSION, rScoreFromScores, scoreRScore } from "./rscore.ts";

// docs/zoe_road_r_score_draft.md section 4 `expected_examples`.
const EXAMPLES = [
  { answers: { refocus_mid_run: 2, hard_feelings_stay: 2, do_the_work: 2, after_bad_race: 1 }, m: 16, a: 16, c: 23, r: 18 },
  { answers: { refocus_mid_run: 3, hard_feelings_stay: 3, do_the_work: 3, after_bad_race: 2 }, m: 29, a: 29, c: 35, r: 31 },
  { answers: { refocus_mid_run: 5, hard_feelings_stay: 4, do_the_work: 5, after_bad_race: 4 }, m: 54, a: 48, c: 60, r: 54 },
  { answers: {}, m: 35, a: 35, c: 35, r: 35 },
];

for (const [i, ex] of EXAMPLES.entries()) {
  Deno.test(`rscore: draft expected example ${i + 1}`, () => {
    assertEquals(scoreRScore(ex.answers), { value: ex.r, mindfulness: ex.m, acceptance: ex.a, commitment: ex.c });
  });
}

Deno.test("rscore: version and question set", () => {
  assertEquals(EVAL_VERSION, "draft-1");
  assertEquals(EVAL_KEYS, ["refocus_mid_run", "hard_feelings_stay", "do_the_work", "after_bad_race"]);
  for (const q of EVAL_QUESTIONS) {
    assertEquals(q.options.map((o) => o.value), [1, 2, 3, 4, 5]);
    assertEquals(q.options.map((o) => o.label), ["Never", "Rarely", "Sometimes", "Often", "Almost always"]);
  }
});

Deno.test("rscore: null and undefined answers score like an empty object", () => {
  assertEquals(scoreRScore(null).value, 35);
  assertEquals(scoreRScore(undefined).value, 35);
});

Deno.test("rscore: invalid values fall back to 3", () => {
  const bad = { refocus_mid_run: 0, hard_feelings_stay: 6, do_the_work: 2.5, after_bad_race: "4" };
  assertEquals(scoreRScore(bad as Record<string, unknown>), scoreRScore({}));
  assertEquals(
    scoreRScore({ refocus_mid_run: NaN, hard_feelings_stay: null, do_the_work: -1, after_bad_race: Infinity }),
    scoreRScore({}),
  );
});

Deno.test("rscore: a missing key counts as 3 while the others are used", () => {
  // after_bad_race missing -> 3; refocus 5 -> M sum 8 -> 48; hard_feelings 1 -> A sum 4 -> 23; do_the_work 1 -> 10.
  const r = scoreRScore({ refocus_mid_run: 5, hard_feelings_stay: 1, do_the_work: 1 });
  assertEquals(r, { value: Math.round((48 + 23 + 10) / 3), mindfulness: 48, acceptance: 23, commitment: 10 });
});

Deno.test("rscore: unknown keys are ignored", () => {
  assertEquals(scoreRScore({ nope: 5, refocus_mid_run: 3 }), scoreRScore({ refocus_mid_run: 3 }));
});

Deno.test("rscore: inherited object keys are not read", () => {
  assertEquals(scoreRScore(Object.create({ do_the_work: 5 })), scoreRScore({}));
});

Deno.test("rscore: floor and ceiling", () => {
  const lo = scoreRScore({ refocus_mid_run: 1, hard_feelings_stay: 1, do_the_work: 1, after_bad_race: 1 });
  assertEquals(lo, { value: 10, mindfulness: 10, acceptance: 10, commitment: 10 });
  const hi = scoreRScore({ refocus_mid_run: 5, hard_feelings_stay: 5, do_the_work: 5, after_bad_race: 5 });
  assertEquals(hi, { value: 60, mindfulness: 60, acceptance: 60, commitment: 60 });
});

Deno.test("rscore: part lookup equals the draft formula for every combination", () => {
  for (let a = 1; a <= 5; a++) {
    for (let b = 1; b <= 5; b++) {
      for (let c = 1; c <= 5; c++) {
        for (let d = 1; d <= 5; d++) {
          const r = scoreRScore({ refocus_mid_run: a, hard_feelings_stay: b, do_the_work: c, after_bad_race: d });
          const f = (sum: number, n: number) => Math.floor(10 + (50 * (sum - n)) / (4 * n) + 0.5);
          assertEquals(r.mindfulness, f(a + d, 2));
          assertEquals(r.acceptance, f(b + d, 2));
          assertEquals(r.commitment, f(c, 1));
        }
      }
    }
  }
});

Deno.test("rScoreFromScores: rounds and averages", () => {
  assertEquals(rScoreFromScores(20, 20, 20), { value: 20, mindfulness: 20, acceptance: 20, commitment: 20 });
  assertEquals(rScoreFromScores(20.4, 20.4, 21.4).value, Math.round((20 + 20 + 21) / 3));
  assertEquals(rScoreFromScores(1, 1, 2).value, 1);
  assertEquals(rScoreFromScores(1, 2, 2).value, 2);
});

Deno.test("rScoreFromScores: clamps to 0-100", () => {
  assertEquals(rScoreFromScores(-5, 150, 50), { value: 50, mindfulness: 0, acceptance: 100, commitment: 50 });
  assertEquals(rScoreFromScores(1000, 1000, 1000).value, 100);
});

Deno.test("rScoreFromScores: non-finite inputs count as 0", () => {
  assertEquals(rScoreFromScores(NaN, Infinity, 30).mindfulness, 0);
  assertEquals(rScoreFromScores(NaN, Infinity, 30).acceptance, 0);
});

Deno.test("rscore: shortened question texts", () => {
  assertEquals(EVAL_QUESTIONS.map((q) => q.text), [
    "When your mind drifts mid-race, how often can you bring it back?",
    "When nerves or pain hit, how often can you let them be and keep going?",
    "How often do you put in the work, even when you don't feel like it?",
    "After a bad race, how often can you look back calmly instead of beating yourself up?",
  ]);
});
