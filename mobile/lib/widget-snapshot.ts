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
