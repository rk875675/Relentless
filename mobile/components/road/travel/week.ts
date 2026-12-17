// The Mon-Sun strip for whichever week the focused day is in (road.week is only the current week).
import type { ActiveRoad, Weekday, WeekDay, Ymd } from '@/lib/road/types';

const WEEKDAYS: Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function parse(ymd: Ymd): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function format(ms: number): Ymd {
  const d = new Date(ms);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${d.getUTCFullYear()}-${mm}-${dd}`;
}

export function weekFor(road: ActiveRoad, focusDate: Ymd): WeekDay[] {
  if (road.week.some((d) => d.date === focusDate)) return road.week;
  const t = parse(focusDate);
  if (t == null) return road.week;
  const monday = t - ((new Date(t).getUTCDay() + 6) % 7) * 86400000;
  const byDate = new Map(road.days.map((d) => [d.date, d] as const));
  return WEEKDAYS.map((weekday, i) => {
    const date = format(monday + i * 86400000);
    const day = byDate.get(date);
    if (day) return { date, weekday, status: day.status };
    return { date, weekday, status: date < road.started_on ? 'before_start' : 'upcoming' };
  });
}
