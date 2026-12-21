// View model for the "plan" step: everything the screen shows, derived from the draft + the preview response.
// Pure functions only (no React) so each element's data source is easy to trace.

import type { RoadDraft } from '@/lib/road/onboarding';
import type {
  AreaOption,
  Course,
  EventGroup,
  Level,
  MeetInput,
  PreviewResponse,
  RoadDay,
  RScore,
  TopicColor,
  Ymd,
} from '@/lib/road/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "Mar 6" */
export function shortDate(ymd: Ymd): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!match) return ymd;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return ymd;
  return `${MONTHS[month - 1]} ${Number(match[3])}`;
}

/** Same mapping the server uses (supabase/functions/road/view.ts courseOf). */
export function courseOf(group: EventGroup | null): Course {
  if (group === 'cross_country') return 'xc';
  if (group === 'track_distance') return 'track';
  return 'marathon';
}

const LEVEL_LABEL: Record<Level, string> = {
  high_school: 'high school',
  college: 'college',
  adult: 'adult',
};

/** Lesson numbers (docs/PRD_zoe_road.md): race week and the weekly set. */
export const LESSON = {
  setYourWeek: 2,
  endOfWeek: 3,
  keyWorkout: 4,
  preRace: 5,
  nightBefore: 6,
  raceMorning: 7,
} as const;

export type RaceWeekRow = { key: string; title: string; date: Ymd; dateLabel: string };

export type FocusTopic = { topic: string; color: TopicColor | null; tint: string; now: number; prediction: number };

/** Plan-page bar colors. Area colors repeat inside a group, so each focus topic gets its own. */
const PLAN_TINTS = ['#E8836B', '#60A5FA', '#4ADE80', '#F0E8D0'] as const;

const TOPIC_TINT: Record<string, string> = {
  'Present Moment + Focus': '#E8836B',
  Goals: '#60A5FA',
  'Student-Athlete Balance': '#4ADE80',
};

export type ComingLesson = { key: string; when: string; title: string; topic: string; color: TopicColor | null };

/** Single-question R Score lookup from the draft scoring (docs/zoe_road_r_score_draft.md). */
const ANSWER_SCORE: Record<number, number> = { 1: 10, 2: 23, 3: 35, 4: 48, 5: 60 };

type MacPart = 'mindfulness' | 'acceptance' | 'commitment';

/** Which R Score answer and part each topic is read from on the plan. */
const TOPIC_READ: Record<string, { question: string | null; part: MacPart }> = {
  'Present Moment + Focus': { question: 'refocus_mid_run', part: 'mindfulness' },
  Mindfulness: { question: null, part: 'mindfulness' },
  Nerves: { question: 'hard_feelings_stay', part: 'acceptance' },
  Resilience: { question: null, part: 'acceptance' },
  'Self-Talk': { question: 'after_bad_race', part: 'acceptance' },
  Identity: { question: 'after_bad_race', part: 'acceptance' },
  Visualization: { question: null, part: 'acceptance' },
  Confidence: { question: null, part: 'acceptance' },
  'Pressure + Expectations': { question: null, part: 'acceptance' },
  Motivation: { question: 'do_the_work', part: 'commitment' },
  Goals: { question: null, part: 'commitment' },
  Routines: { question: null, part: 'commitment' },
  Controllables: { question: null, part: 'commitment' },
  'Student-Athlete Balance': { question: null, part: 'commitment' },
};

function answerScore(evalAnswers: Record<string, number>, question: string): number | null {
  const value = evalAnswers[question];
  return typeof value === 'number' && ANSWER_SCORE[value] != null ? ANSWER_SCORE[value] : null;
}

function topicGuess(topic: string, evalAnswers: Record<string, number>, start: RScore, end: RScore): { now: number; prediction: number } {
  const read = TOPIC_READ[topic] ?? { question: null, part: 'mindfulness' as MacPart };
  const fromAnswer = read.question ? answerScore(evalAnswers, read.question) : null;
  const now = fromAnswer ?? start[read.part];
  const prediction = Math.max(now, end[read.part]);
  return { now, prediction };
}

function uniqueScore(value: number, used: Set<number>, min: number, max: number): number {
  let next = Math.min(max, Math.max(min, Math.round(value)));
  while (used.has(next) && next < max) next += 1;
  while (used.has(next) && next > min) next -= 1;
  used.add(next);
  return next;
}

/** High plan predictions: keep the projected order, stay in 80-99, and keep each topic distinct. */
function planPrediction(raw: number, used: Set<number>): number {
  const lifted = raw >= 100 ? 97 : raw < 80 ? 80 + Math.round((Math.max(0, raw) / 80) * 16) : raw;
  return uniqueScore(lifted, used, 80, 99);
}

function planTint(topic: string, color: TopicColor | null, used: Set<string>): string {
  const preferred = TOPIC_TINT[topic] ?? (color === 'coral' ? '#E8836B' : color === 'blue' ? '#60A5FA' : color === 'green' ? '#4ADE80' : color === 'cream' ? '#F0E8D0' : PLAN_TINTS[0]);
  if (!used.has(preferred)) {
    used.add(preferred);
    return preferred;
  }
  const next = PLAN_TINTS.find((tint) => !used.has(tint)) ?? preferred;
  used.add(next);
  return next;
}

export type PlanModel = {
  /** Null when the server did not send a projection (older server); the chart is then hidden. */
  chart: { points: number[]; start: number; end: number } | null;
  scoreStart: number;
  scoreEnd: number;
  /** Meet date, or the last projected day when there is no meet. */
  endDate: Ymd | null;
  hasMeet: boolean;
  meetName: string | null;
  /** "your meet" style fallback when the meet has no name. */
  meetPhrase: string | null;
  totalDays: number;
  minutes: number | null;
  raceWeekStart: Ymd | null;
  raceWeek: RaceWeekRow[];
  weekly: { key: string; title: string; day: string }[];
  course: Course;
  areaLabel: string | null;
  focus: FocusTopic[];
  coming: ComingLesson[];
  event: string | null;
  levelPhrase: string | null;
  firstTopic: string | null;
};

function findLesson(days: RoadDay[], number: number): RoadDay | null {
  return days.find((d) => d.lesson?.number === number) ?? null;
}

function pickMeet(draft: RoadDraft, data: PreviewResponse, today: Ymd): { name: string | null; phrase: string; date: Ymd } | null {
  const fromPreview = data.first_meet;
  const fromDraft: MeetInput | null = draft.meets.filter((m) => m.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
  const meet = fromPreview ?? fromDraft;
  if (!meet) return null;
  const name = meet.name && meet.name.trim().length > 0 ? meet.name.trim() : null;
  return { name, phrase: name ?? (meet.kind === 'time_trial' ? 'your time trial' : 'your meet'), date: meet.date };
}

export function buildPlanModel(draft: RoadDraft, areas: AreaOption[], data: PreviewResponse, today: Ymd): PlanModel {
  const days = data.days ?? [];
  const meet = pickMeet(draft, data, today);
  const projection = data.projection ?? null;
  const values = projection ? projection.points.map((p) => p.value).filter((v) => Number.isFinite(v)) : [];

  const scoreStart = projection ? projection.start.value : data.r_score.value;
  const scoreEnd = projection ? projection.end.value : data.r_score.value;
  const chart =
    projection && values.length > 0 ? { points: values, start: projection.start.value, end: projection.end.value } : null;

  const lastDate = days.length > 0 ? days[days.length - 1].date : null;
  const endDate = meet?.date ?? lastDate;

  const lessons = days.flatMap((d) => (d.lesson ? [d.lesson] : []));
  const minutes = lessons.length > 0 ? Math.max(1, Math.round(lessons.reduce((sum, l) => sum + l.minutes, 0) / lessons.length)) : null;

  const raceWeek: RaceWeekRow[] = [];
  if (meet) {
    const rows: [number, string, string][] = [
      [LESSON.preRace, 'pre', 'Pre-Race Plan'],
      [LESSON.nightBefore, 'night', 'Night Before Race Check-in'],
      [LESSON.raceMorning, 'morning', 'Race Morning Cue Card'],
    ];
    for (const [number, key, fallback] of rows) {
      const day = findLesson(days, number);
      if (!day) continue;
      raceWeek.push({
        key,
        title: day.lesson?.title || fallback,
        date: day.date,
        dateLabel: `${day.weekday}, ${shortDate(day.date)}`,
      });
    }
  }
  const raceWeekStart = meet ? findLesson(days, LESSON.preRace)?.date ?? null : null;

  const weekly = [
    { key: 'set', title: findLesson(days, LESSON.setYourWeek)?.lesson?.title || 'Set Your Week', day: 'Mon' },
    { key: 'key', title: findLesson(days, LESSON.keyWorkout)?.lesson?.title || 'Key Workout Plan', day: 'Tue' },
    { key: 'end', title: findLesson(days, LESSON.endOfWeek)?.lesson?.title || 'End of Week Reflection', day: 'Sun' },
  ];

  // Topic colors come from the preview's own lessons (the server's palette), so the dots match the road.
  const colorByTopic = new Map<string, TopicColor>();
  for (const l of lessons) if (!colorByTopic.has(l.topic)) colorByTopic.set(l.topic, l.color);
  const topics: string[] = [];
  for (const t of [...draft.struggles, ...draft.weak_topics]) if (!topics.includes(t)) topics.push(t);

  const area = areas.find((a) => a.key === draft.struggle_area) ?? null;
  const startParts = projection?.start ?? data.r_score;
  const endParts = projection?.end ?? data.r_score;
  const coming: ComingLesson[] = [];
  for (const day of days) {
    if (!day.lesson || coming.length >= 3) continue;
    coming.push({
      key: day.date,
      when: day.date === today ? 'Today' : day.weekday,
      title: day.lesson.title,
      topic: day.lesson.topic,
      color: day.lesson.color,
    });
  }

  return {
    chart,
    scoreStart,
    scoreEnd,
    endDate,
    hasMeet: meet !== null,
    meetName: meet?.name ?? null,
    meetPhrase: meet?.phrase ?? null,
    totalDays: days.length,
    minutes,
    raceWeekStart,
    raceWeek,
    weekly,
    course: courseOf(draft.event_group),
    areaLabel: area?.label ?? null,
    focus: (() => {
      const usedNow = new Set<number>();
      const usedPred = new Set<number>();
      const usedTint = new Set<string>();
      return topics.map((topic) => {
        const color = colorByTopic.get(topic) ?? null;
        const guess = topicGuess(topic, draft.eval, startParts, endParts);
        return {
          topic,
          color,
          tint: planTint(topic, color, usedTint),
          now: uniqueScore(guess.now, usedNow, 10, 60),
          prediction: planPrediction(guess.prediction, usedPred),
        };
      });
    })(),
    coming,
    event: draft.event,
    levelPhrase: draft.level ? LEVEL_LABEL[draft.level] : null,
    firstTopic: draft.struggles[0] ?? draft.weak_topics[0] ?? null,
  };
}
