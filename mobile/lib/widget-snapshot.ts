import { Platform } from 'react-native';
import { ExtensionStorage } from '@bacons/apple-targets';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';

/** Shared with the widget extension. Must match the App Group on both targets. */
export const WIDGET_APP_GROUP = 'group.com.relentlessmentaltoughness.relentless';
const WIDGET_KEY = 'relentless.widget';

export type WidgetSnapshot = {
  kind: 'ready' | 'lapsed';
  packTitle: string;
  programDay: number | null;
  programTotal: number | null;
  lessonTitle: string;
  completedToday: boolean;
  programComplete: boolean;
  hasPack: boolean;
  streak: number;
  streakLost: boolean;
  mind: number;
  accept: number;
  commit: number;
  goalDays: number | null;
  localDate: string;
  /** Road-only fields. Absent for pack mode, so pack snapshots are unchanged. */
  mode?: 'road';
  road_day?: number;
  road_lesson_title?: string;
  road_today_done?: boolean;
  r_score?: number;
  next_meet_days?: number | null;
  next_meet_name?: string | null;
  next_meet_kind?: 'meet' | 'time_trial' | null;
};

function storage(): ExtensionStorage {
  return new ExtensionStorage(WIDGET_APP_GROUP);
}

function publish(snapshot: WidgetSnapshot | null): void {
  if (Platform.OS !== 'ios') return;
  try {
    const store = storage();
    if (snapshot == null) {
      store.remove(WIDGET_KEY);
    } else {
      store.set(WIDGET_KEY, JSON.stringify(snapshot));
    }
    ExtensionStorage.reloadWidget();
  } catch {
    // The native module is linked by the widget build. Older binaries no-op.
  }
}

function whole(value: number | null): number | null {
  return value != null && Number.isFinite(value) ? Math.round(value) : null;
}

function score(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function clearWidgetSnapshot(): void {
  publish(null);
}

export function writeLapsedWidget(): void {
  publish({
    kind: 'lapsed',
    packTitle: '',
    programDay: null,
    programTotal: null,
    lessonTitle: '',
    completedToday: false,
    programComplete: false,
    hasPack: false,
    streak: 0,
    streakLost: false,
    mind: 0,
    accept: 0,
    commit: 0,
    goalDays: null,
    localDate: getDeviceLocalCalendarYmd(),
  });
}

export function writeHomeWidget(input: {
  packTitle: string;
  programDay: number | null;
  programTotal: number | null;
  lessonTitle: string;
  completedToday: boolean;
  programComplete: boolean;
  streak: number;
  streakLost: boolean;
  mind: number;
  accept: number;
  commit: number;
  goalDays: number | null;
}): void {
  const hasPack = input.programComplete || input.programDay != null;
  const programTotal = whole(input.programTotal);
  const programDay =
    input.programComplete && input.programDay == null ? programTotal : whole(input.programDay);
  publish({
    kind: 'ready',
    packTitle: hasPack ? input.packTitle : '',
    programDay,
    programTotal,
    lessonTitle: input.programComplete ? '' : input.lessonTitle,
    completedToday: input.completedToday,
    programComplete: input.programComplete,
    hasPack,
    streak: Math.max(0, Math.round(input.streak) || 0),
    streakLost: input.streakLost && Math.round(input.streak) === 0,
    mind: score(input.mind),
    accept: score(input.accept),
    commit: score(input.commit),
    goalDays: input.goalDays != null && input.goalDays >= 0 ? whole(input.goalDays) : null,
    localDate: getDeviceLocalCalendarYmd(),
  });
}

/** Zoe Road snapshot. Same storage key as the pack widget; `mode: 'road'` selects the road faces. */
export function writeRoadWidget(input: {
  roadDay: number;
  lessonTitle: string;
  todayDone: boolean;
  streak: number;
  rScore: { value: number; mindfulness: number; acceptance: number; commitment: number } | null;
  nextMeet: { days: number; name: string | null; kind: 'meet' | 'time_trial' } | null;
}): void {
  const roadDay = Math.max(0, Math.round(input.roadDay) || 0);
  const meetDays = input.nextMeet != null ? whole(input.nextMeet.days) : null;
  const hasMeet = input.nextMeet != null && meetDays != null && meetDays >= 0;
  publish({
    kind: 'ready',
    mode: 'road',
    packTitle: '',
    programDay: roadDay,
    programTotal: null,
    lessonTitle: input.lessonTitle,
    completedToday: input.todayDone,
    programComplete: false,
    hasPack: true,
    streak: Math.max(0, Math.round(input.streak) || 0),
    streakLost: false,
    mind: score(input.rScore?.mindfulness ?? 0),
    accept: score(input.rScore?.acceptance ?? 0),
    commit: score(input.rScore?.commitment ?? 0),
    goalDays: null,
    localDate: getDeviceLocalCalendarYmd(),
    road_day: roadDay,
    road_lesson_title: input.lessonTitle,
    road_today_done: input.todayDone,
    r_score: score(input.rScore?.value ?? 0),
    next_meet_days: hasMeet ? meetDays : null,
    next_meet_name: hasMeet ? (input.nextMeet?.name?.trim() || null) : null,
    next_meet_kind: hasMeet ? (input.nextMeet?.kind ?? null) : null,
  });
}
