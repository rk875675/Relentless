// What each day of the road looks like on the travelling road: its pin kind and its label text. Pure data.
import { colors } from '@/lib/theme';
import { topicColorHex } from '@/lib/road/colors';
import { diffDays, monthDayUpper } from '@/lib/road/format';
import type { Course, Meet, RoadDay } from '@/lib/road/types';
import type { PinKind } from '../RoadScene';
import { LABEL_BOX_W, MEET_BOX_W, type StopSpec } from './stops';

const GOLD = '#ECCB5B';

export interface DayVisual {
  kind: PinKind;
  pinOpacity: number;
  /** opaque pin-shaped backing so a dimmed pin does not show the road through it */
  backing: boolean;
  dotColor?: string;
  eyebrow: { text: string; color: string }[];
  title: string;
  check: boolean;
  strong: boolean;
  faint: boolean;
  dim: boolean;
  /** the meet stop: gold, larger label */
  meet: boolean;
  spec: StopSpec;
}

/** Break a long title over two lines near its middle (labels sit beside the road, not on it). */
export function wrapTitle(t: string): string {
  if (t.length <= 15) return t;
  const sp: number[] = [];
  for (let i = 0; i < t.length; i++) if (t[i] === ' ') sp.push(i);
  if (!sp.length) return t;
  let best = sp[0];
  for (const i of sp) if (Math.abs(i - t.length / 2) < Math.abs(best - t.length / 2)) best = i;
  return `${t.slice(0, best)}\n${t.slice(best + 1)}`;
}

export function raceTagFor(course: Course, meet: Meet): string {
  const date = monthDayUpper(meet.date);
  if (meet.kind === 'time_trial') return `TIME TRIAL · ${date}`;
  return `${course === 'marathon' ? 'RACE DAY' : 'MEET'} · ${date}`;
}

export function buildVisuals(
  course: Course,
  days: RoadDay[],
  todayIdx: number,
  meet: Meet | null,
  meetIdx: number | null,
  sides: 'alt' | 'right',
): DayVisual[] {
  const todayDay = days[todayIdx];
  const todayDone = todayDay?.status === 'today_done';
  const todayTodo = todayDay?.status === 'today_todo';
  return days.map((day, i) => {
    const lesson = day.lesson;
    const minutes = lesson ? ` · ${lesson.minutes} MIN` : '';
    const isMeet = meet != null && i === meetIdx;
    let kind: PinKind;
    let pinOpacity = 1;
    let backing = false;
    if (isMeet) kind = 'meet';
    else if (i === todayIdx) kind = todayDone ? 'doneToday' : todayTodo ? 'today' : 'todayFree';
    else if (i < todayIdx) {
      if (day.status === 'done' && lesson) {
        kind = 'done';
        pinOpacity = 0.68;
        backing = true;
      } else {
        kind = 'hollow';
        pinOpacity = 0.5;
        backing = true;
      }
    } else if (!lesson) kind = 'hollow';
    else kind = todayDone && i === todayIdx + 1 ? 'next' : 'lock';

    let eyebrow: DayVisual['eyebrow'];
    let title: string;
    let dotColor: string | undefined;
    let check = false;
    let strong = false;
    let faint = false;
    let dim = false;
    if (isMeet && meet) {
      eyebrow = [{ text: raceTagFor(course, meet), color: GOLD }];
      if (meet.days_until >= 0) eyebrow.push({ text: `${meet.days_until}d`, color: colors.accentLight });
      title = meet.name ?? (meet.kind === 'time_trial' ? 'Time trial' : 'Meet');
      strong = true;
    } else if (i < todayIdx) {
      dim = true;
      if (lesson) {
        dotColor = topicColorHex(lesson.color);
        eyebrow = [{ text: `${lesson.topic} · ${lesson.minutes} min`, color: '#B4B4BC' }];
        title = lesson.title;
        check = day.status === 'done';
      } else {
        eyebrow = [{ text: day.weekday.toUpperCase(), color: '#B4B4BC' }];
        title = 'Free day';
      }
    } else if (i === todayIdx) {
      eyebrow = [{ text: `TODAY${minutes}`, color: colors.accentLight }];
      title = lesson ? lesson.title : 'Free day';
      strong = true;
    } else {
      const diff = diffDays(todayDay?.date ?? day.date, day.date) ?? i - todayIdx;
      const lead = diff === 1 ? (todayDone ? 'UP NEXT' : 'TOMORROW') : diff <= 6 ? day.weekday.toUpperCase() : monthDayUpper(day.date);
      eyebrow = [{ text: `${lead}${minutes}`, color: diff === 1 ? colors.accentLight : '#B4B4BC' }];
      title = lesson ? lesson.title : 'Free day';
      faint = diff > 1;
    }

    const lines = wrapTitle(title).split('\n');
    const eyebrowLen = eyebrow.reduce((n, s) => n + s.text.length + 1, 0);
    const isStar = isMeet && meet != null;
    // the meet's label is bigger (see LabelBody) and gets a wider box
    const boxW = isStar ? MEET_BOX_W : LABEL_BOX_W;
    const w = isStar
      ? Math.min(boxW, Math.max(eyebrowLen * 8.1, ...lines.map((l) => l.length * 9.6)))
      : Math.min(boxW, Math.max(eyebrowLen * 6.9, ...lines.map((l) => l.length * 7.4)) + (check ? 14 : 0));
    const h = isStar ? 14 + 3 + lines.length * 21 : 13 + 3 + lines.length * 17;
    const pref: 'L' | 'R' = sides === 'alt' ? (i % 2 ? 'L' : 'R') : isMeet ? 'L' : 'R';
    return {
      kind,
      pinOpacity,
      backing,
      dotColor,
      eyebrow,
      title: lines.join('\n'),
      check,
      strong,
      faint,
      dim,
      meet: isStar,
      spec: { i, pref, w, h, boxW, meet: isStar },
    };
  });
}
