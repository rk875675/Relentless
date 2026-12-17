// R Score onboarding questions and scoring, exactly per docs/zoe_road_r_score_draft.md section 4
// (draft-1). An AI draft awaiting Rahul's review: change wording or bands only with the version.

import type { RScore } from "./types.ts";

export const EVAL_VERSION = "draft-1";

type Part = "mindfulness" | "acceptance" | "commitment";

export interface EvalQuestionDef {
  key: string;
  text: string;
  options: { value: number; label: string }[];
  feeds: Part[];
  reverse: boolean;
}

const SCALE = [
  { value: 1, label: "Never" },
  { value: 2, label: "Rarely" },
  { value: 3, label: "Sometimes" },
  { value: 4, label: "Often" },
  { value: 5, label: "Almost always" },
];

const scale = () => SCALE.map((o) => ({ ...o }));

export const EVAL_QUESTIONS: readonly EvalQuestionDef[] = [
  {
    key: "refocus_mid_run",
    text: "When your mind drifts during a hard run or race, how often do you notice it and bring your focus back?",
    options: scale(),
    feeds: ["mindfulness"],
    reverse: false,
  },
  {
    key: "hard_feelings_stay",
    text: "When a run feels hard, or you feel nervous before a race, how often can you let those feelings be there and keep going?",
    options: scale(),
    feeds: ["acceptance"],
    reverse: false,
  },
  {
    key: "do_the_work",
    text: "How often do you do the training your goals need, even on days you don't feel like it?",
    options: scale(),
    feeds: ["commitment"],
    reverse: false,
  },
  {
    key: "after_bad_race",
    text: "After a bad run or race, how often do you look at what happened calmly instead of being hard on yourself?",
    options: scale(),
    feeds: ["mindfulness", "acceptance"],
    reverse: false,
  },
];

export const EVAL_KEYS: readonly string[] = EVAL_QUESTIONS.map((q) => q.key);

const VALUE_MIN = 1;
const VALUE_MAX = 5;
const MISSING_VALUE = 3;

// part_lookup[n][sum] from the draft.
const PART_LOOKUP: Readonly<Record<number, Readonly<Record<number, number>>>> = {
  1: { 1: 10, 2: 23, 3: 35, 4: 48, 5: 60 },
  2: { 2: 10, 3: 16, 4: 23, 5: 29, 6: 35, 7: 41, 8: 48, 9: 54, 10: 60 },
};

function answerValue(answers: Record<string, unknown> | null | undefined, key: string): number {
  const v = answers && Object.hasOwn(answers, key) ? answers[key] : undefined;
  if (typeof v === "number" && Number.isInteger(v) && v >= VALUE_MIN && v <= VALUE_MAX) return v;
  return MISSING_VALUE; // missing or invalid; unknown keys are ignored
}

function partScore(answers: Record<string, unknown> | null | undefined, part: Part): number {
  const qs = EVAL_QUESTIONS.filter((q) => q.feeds.includes(part));
  const n = qs.length;
  let sum = 0;
  for (const q of qs) {
    const v = answerValue(answers, q.key);
    sum += q.reverse ? VALUE_MIN + VALUE_MAX - v : v;
  }
  return PART_LOOKUP[n][sum];
}

/** The ring value: round((m + a + c) / 3). Inputs are clamped to 0-100 and rounded first. */
export function rScoreFromScores(m: number, a: number, c: number): RScore {
  const clean = (x: number): number => (Number.isFinite(x) ? Math.round(Math.min(100, Math.max(0, x))) : 0);
  const mindfulness = clean(m);
  const acceptance = clean(a);
  const commitment = clean(c);
  return {
    value: Math.round((mindfulness + acceptance + commitment) / 3),
    mindfulness,
    acceptance,
    commitment,
  };
}

/** draft-1 scoring: each part is 10-60, the R Score is their rounded average. */
export function scoreRScore(answers: Record<string, unknown> | null | undefined): RScore {
  return rScoreFromScores(
    partScore(answers, "mindfulness"),
    partScore(answers, "acceptance"),
    partScore(answers, "commitment"),
  );
}
