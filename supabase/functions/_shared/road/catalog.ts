// Zoe Road catalog: verbatim data from the v1 prototype
// (marketing/coach-journey-mockup/algorithm-v1-engine.js). Change only with the engine version.

export type Timing = "any" | "pre" | "post" | "sow" | "core";

/** [number, title, subject, timing, required lessons, red "same time window" flag (1 = red)] */
export type Row = readonly [number, string, string, Timing, readonly number[], number?];

export interface Lesson {
  n: number;
  t: string;
  s: string;
  tm: Timing;
  rq: readonly number[];
  red: boolean;
}

// Zoe's order of importance (Dec 9 email).
export const SUBJECTS: readonly string[] = [
  "Goals", "Controllables", "Present Moment + Focus", "Self-Talk", "Nerves",
  "Pressure + Expectations", "Confidence", "Routines", "Resilience", "Motivation",
  "Identity", "Student-Athlete Balance", "Visualization", "Mindfulness",
];

// timing: any | pre (7 days before a meet) | post (3 days after) | sow (Mon-Wed) | core
export const ROWS: readonly Row[] = [
  [1, "Performance Profile", "Core", "core", []],
  [2, "Set Your Week", "Core", "core", [11, 15]],
  [3, "End of Week Reflection", "Core", "core", [2]],
  [4, "Key Workout Plan", "Core", "core", [62]],
  [5, "Pre-Race Plan", "Core", "core", [53], 1],
  [6, "Night Before Race Check-in", "Core", "core", [5, 11], 1],
  [7, "Race Morning Cue Card", "Core", "core", [5], 1],
  [8, "Post Race Reflection", "Core", "core", []],
  [9, "Topic Rating + Reflection", "Core", "core", []],
  [10, "End of Season Review", "Core", "core", [3, 16]],
  [11, "Intro to Goals", "Goals", "any", []],
  [12, "Goal Roadmap", "Goals", "any", [11]],
  [13, "If-then Plans", "Goals", "any", [11]],
  [14, "The Power of Adjusting", "Goals", "any", [11]],
  [15, "Process Goals for Training", "Goals", "any", [11]],
  [16, "Reflect on Goals", "Goals", "any", [3, 11]],
  [17, "What's in your Control?", "Controllables", "any", []],
  [18, "Letting go of Uncontrollables", "Controllables", "any", [17]],
  [19, "Race Day Controllables", "Controllables", "pre", [17, 18]],
  [20, "Training Controllables", "Controllables", "any", [17]],
  [21, "When things go wrong", "Controllables", "any", [17]],
  [22, "Be where your feet are", "Present Moment + Focus", "any", []],
  [23, "The Power of Noticing", "Present Moment + Focus", "any", [22]],
  [24, "Internal vs. External Focus", "Present Moment + Focus", "any", [22]],
  [25, "Set a Focus for Training", "Present Moment + Focus", "any", [22]],
  [26, "Staying Present During a Race", "Present Moment + Focus", "any", [22, 24]],
  [27, "Refocus after Distraction", "Present Moment + Focus", "any", [22, 23]],
  [28, "Mile Check-in", "Present Moment + Focus", "any", [22]],
  [29, "Focus Plan for Workouts", "Present Moment + Focus", "sow", [22]],
  [30, "Next Step", "Present Moment + Focus", "any", [27]],
  [31, "Nerves aren't the enemy", "Nerves", "any", []],
  [32, "Fear to Fuel", "Nerves", "any", [31]],
  [33, "Managing Week of Race Nerves", "Nerves", "pre", [31], 1],
  [34, "Nerves on the Line", "Nerves", "pre", [31], 1],
  [35, "What's your Level?", "Nerves", "any", [31]],
  [36, "Reset Breath", "Nerves", "any", []],
  [37, "Reframe Practice", "Nerves", "any", [32]],
  [38, "Adding Pressure to Practice", "Nerves", "any", [36, 37]],
  [39, "Putting it Together", "Nerves", "any", [36, 37]],
  [40, "What is Pressure?", "Pressure + Expectations", "any", []],
  [41, "Expectations", "Pressure + Expectations", "any", [40]],
  [42, "Bad Race? Now What?", "Pressure + Expectations", "post", []],
  [43, "Comparison is the Thief of Joy", "Pressure + Expectations", "any", []],
  [44, "Make your training count", "Pressure + Expectations", "any", [40]],
  [45, "Create your Pressure Plan", "Pressure + Expectations", "pre", [40, 41]],
  [46, "Do you know where confidence comes from?", "Confidence", "any", []],
  [47, "Evidence Bank", "Confidence", "any", [46]],
  [48, "Trust your Training", "Confidence", "any", [46]],
  [49, "Can you be confident without the perfect race?", "Confidence", "any", [46], 1],
  [50, "Bouncing Back", "Confidence", "post", [49], 1],
  [51, "Practice finding proof", "Confidence", "any", [47]],
  [52, "You vs. You", "Confidence", "any", [46]],
  [53, "Intro Routine", "Routines", "any", []],
  [54, "Making Routine Stick", "Routines", "any", [53]],
  [55, "Mental Reps Matter", "Routines", "any", [54]],
  [56, "Routines In Training", "Routines", "any", [53]],
  [57, "Routines after Races", "Routines", "post", [53], 1],
  [58, "Mentally Detaching from races", "Routines", "post", [57], 1],
  [59, "Your Inner Dialogue", "Self-Talk", "any", []],
  [60, "Are you aware of your self-talk?", "Self-Talk", "any", [59]],
  [61, "Types of Self-Talk", "Self-Talk", "any", [59]],
  [62, "Cue Words", "Self-Talk", "any", []],
  [63, "Cue Word Rep", "Self-Talk", "any", [62]],
  [64, "Thought Swap", "Self-Talk", "any", [60]],
  [65, "Self-Talk in Training", "Self-Talk", "any", [62]],
  [66, "What are Mental Reps?", "Visualization", "any", []],
  [67, "Imagery Increases Confidence", "Visualization", "any", [66]],
  [68, "Imagery for race day", "Visualization", "pre", [66]],
  [69, "Imagery with Box Breathing", "Visualization", "any", [66, 92]],
  [70, "Imagery with Deep Belly Breathing", "Visualization", "any", [66, 93]],
  [71, "How would visualization help with training?", "Visualization", "any", [66]],
  [72, "What is your \"Why\"?", "Motivation", "any", []],
  [73, "Motivation vs. Discipline", "Motivation", "any", []],
  [74, "Quality Rep vs. Going through the motions", "Motivation", "any", []],
  [75, "Low Energy Days", "Motivation", "any", [73]],
  [76, "Show up with a plan", "Motivation", "sow", []],
  [77, "\"Why\" rep", "Motivation", "any", [72]],
  [78, "Purpose in Easy Days", "Motivation", "any", [76]],
  [79, "Comfort Zone", "Resilience", "any", []],
  [80, "Segmenting", "Resilience", "any", []],
  [81, "Setbacks: Injury, Illness, Time Off", "Resilience", "any", []],
  [82, "Plateaus", "Resilience", "any", []],
  [83, "Practicing for Tough Moments", "Resilience", "any", [79, 80]],
  [84, "Balance is Key", "Student-Athlete Balance", "sow", []],
  [85, "Leaning on your Support", "Student-Athlete Balance", "any", []],
  [86, "Plan out your week", "Student-Athlete Balance", "sow", [84]],
  [87, "Wind down routine", "Student-Athlete Balance", "any", []],
  [88, "Your go to Calm", "Mindfulness", "any", []],
  [89, "Meditation", "Mindfulness", "any", []],
  [90, "Body Scan and Progressive Muscle Relaxation", "Mindfulness", "any", []],
  [91, "Mindful Walk + Yoga", "Mindfulness", "any", []],
  [92, "Box Breathing Rep", "Mindfulness", "any", []],
  [93, "Deep Belly Breathing Rep", "Mindfulness", "any", []],
  [94, "Who are you outside of running?", "Identity", "any", []],
  [95, "Values", "Identity", "any", []],
  [96, "Separating Self-Worth + Results", "Identity", "any", [94]],
  [97, "Burnout", "Identity", "any", []],
  [98, "Transitions/End of Sport", "Identity", "any", [94]],
  [99, "Team Dynamics/Communication", "Identity", "any", []],
  [100, "Identity Letter", "Identity", "any", [94, 95]],
];

// Onboarding struggle options -> topic. Phrases are Zoe's own examples (Dec 9 email), one per topic.
export const STRUGGLES: readonly (readonly [string, string])[] = [
  ["I don't know what I am working toward", "Goals"],
  ["I kept thinking what if...", "Controllables"],
  ["One mistake and I give up", "Present Moment + Focus"],
  ["I'm hard on myself", "Self-Talk"],
  ["I can't sleep the night before", "Nerves"],
  ["I don't want to let coaches/parents/team down", "Pressure + Expectations"],
  ["I don't belong here", "Confidence"],
  ["It changes every race", "Routines"],
  ["I fall apart late", "Resilience"],
  ["I'm just going through the motions", "Motivation"],
  ["Running is everything", "Identity"],
  ["I am so overwhelmed", "Student-Athlete Balance"],
  ["I replay bad races", "Visualization"],
  ["I can't calm down", "Mindfulness"],
];

// Proposed: broad first step of the struggle question. Every topic is in exactly one area.
export const AREAS: readonly (readonly [string, readonly string[]])[] = [
  ["Before races", ["Nerves", "Pressure + Expectations", "Routines", "Controllables"]],
  ["During races", ["Present Moment + Focus", "Self-Talk", "Resilience"]],
  ["Believing in myself", ["Confidence", "Visualization", "Identity"]],
  ["Training and everyday life", ["Goals", "Motivation", "Student-Athlete Balance", "Mindfulness"]],
];

export const EVENTS: readonly string[] = ["800m", "1600m / mile", "3200m", "5K / XC", "10K+"];
export const SHORT_EVENTS: readonly string[] = ["800m", "1600m / mile"];

// Lessons built around a training session (by sheet description).
export const WORKOUT: readonly number[] = [15, 20, 25, 29, 44, 52, 56, 65, 71, 74, 83];
// Zoe's Dec 9 email: lesson sets to prioritize.
export const INJURY: readonly number[] = [81, 85, 14, 94]; // + Confidence and Motivation topics move up
export const TRANSITION: readonly number[] = [94, 95, 96, 97, 98, 99];
export const BAD_RACE_POST: readonly number[] = [42, 58]; // inside the 3 post-race days
export const BAD_RACE_NEXT: readonly number[] = [43]; // + Confidence topic moves up

export const SAME_WINDOW = 7; // red lessons: required lesson must be done within the last 7 days
export const POST_DAYS = 3; // post-race = within 3 days after the meet

export const LESSON: Readonly<Record<number, Lesson>> = (() => {
  const out: Record<number, Lesson> = {};
  for (const [n, t, s, tm, rq, red] of ROWS) out[n] = { n, t, s, tm, rq, red: !!red };
  return out;
})();

/** Lesson numbers per subject, in ROWS order (prototype BY_SUBJECT). */
export function lessonNumbersOf(subject: string): number[] {
  return ROWS.filter((r) => r[2] === subject).map((r) => r[0]);
}

export function lessonOf(n: number): Lesson {
  const l = LESSON[n];
  if (!l) throw new RangeError(`Unknown lesson number: ${n}`);
  return l;
}
