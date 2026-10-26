export type LegacyReminderType = "evening_nudge" | "multi_day_miss";
/** trial_progress is one slot per local day, so a second run the same evening cannot also send. */
export type ReminderType = LegacyReminderType | "trial_progress";

export type TrialLessonProgress = {
  /** Completion rows, excluding onboarding-sample lessons. */
  count: number;
  /** Latest completion_local_date among those rows (YYYY-MM-DD). */
  lastLocalDate: string | null;
  /** True when an earlier push actually went out (sent_at set). */
  nudgedBefore: boolean;
};

export type ResolvedReminder = {
  type: ReminderType;
  days: number;
  body: string;
};

/**
 * Calendar-day difference between two YYYY-MM-DD strings.
 * Positive means lastDate is in the past relative to localDate.
 */
export function calendarDaysBetween(lastDate: string, localDate: string): number {
  const a = new Date(lastDate + "T00:00:00");
  const b = new Date(localDate + "T00:00:00");
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function trialCompletedToday(
  lastLessonDate: string | null,
  lastActivityDate: string | null,
  lastWodDate: string | null,
  localDate: string,
): boolean {
  return lastLessonDate === localDate
    || lastActivityDate === localDate
    || lastWodDate === localDate;
}

/** Copy used for paid subscribers, and for trial users once they have 3+ lessons and missed today. */
export function legacyReminderBody(type: LegacyReminderType, days: number): string {
  if (type === "multi_day_miss") {
    return `It's been ${days} days since your last workout. Pick up where you left off.`;
  }
  return "Your daily workout is waiting.";
}

/**
 * Trial copy for the 7pm send. Returns null when the caller should keep the
 * legacy reminder (3 or more lessons, and nothing completed today).
 * The caller has already confirmed the local hour is 19 and the entitlement is trial.
 */
export function resolveTrialReminder(
  progress: TrialLessonProgress,
  localDate: string,
  completedToday: boolean,
): ResolvedReminder | null {
  if (completedToday) {
    return { type: "trial_progress", days: 0, body: comebackBody(progress.count) };
  }

  if (progress.count >= 3) return null;

  if (progress.count <= 0) {
    return {
      type: "trial_progress",
      days: 0,
      body: progress.nudgedBefore
        ? "Your first workout is still waiting."
        : "Your first workout is waiting.",
    };
  }

  const days = progress.lastLocalDate
    ? calendarDaysBetween(progress.lastLocalDate, localDate)
    : 0;
  const ordinal = progress.count === 1 ? "second" : "third";
  if (days >= 2) {
    return {
      type: "trial_progress",
      days,
      body: `It's been ${days} days. Your ${ordinal} workout is waiting.`,
    };
  }
  return {
    type: "trial_progress",
    days: 0,
    body: `Your ${ordinal} workout is waiting.`,
  };
}

function comebackBody(count: number): string {
  if (count === 1) return "Today's done. Come back tomorrow for the second.";
  if (count === 2) return "Today's done. Come back tomorrow for the third.";
  return "Today's done. Come back tomorrow.";
}
