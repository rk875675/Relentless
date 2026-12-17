// View model for the "plan" step: everything the screen shows, derived from the draft + the preview response.
// Pure functions only (no React) so each element's data source is easy to trace.

import type { RoadDraft } from '@/lib/road/onboarding';
import type { AreaOption, Course, EventGroup, Level, MeetInput, PreviewResponse, RoadDay, TopicColor, Ymd } from '@/lib/road/types';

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

export type FocusTopic = { topic: string; color: TopicColor | null };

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
    focus: topics.map((topic) => ({ topic, color: colorByTopic.get(topic) ?? null })),
    event: draft.event,
    levelPhrase: draft.level ? LEVEL_LABEL[draft.level] : null,
    firstTopic: draft.struggles[0] ?? draft.weak_topics[0] ?? null,
  };
}
