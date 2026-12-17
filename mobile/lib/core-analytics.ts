import { analytics } from '@/lib/analytics';

type CoreProps = Record<string, unknown>;

function captureCoreEvent(event: string, properties?: CoreProps): void {
  analytics.capture(event, properties);
  if (__DEV__) analytics.flush();
}

/** Device-local hour (0-23) for time-of-day analysis. */
export function getTimeOfDayHour(): number {
  return new Date().getHours();
}

/** Home / workout funnel */
export function trackWodViewed(properties?: CoreProps): void {
  captureCoreEvent('wod_viewed', properties);
}

export function trackWodStarted(properties?: CoreProps): void {
  captureCoreEvent('wod_started', properties);
}

/** Lesson player */
export function trackLessonViewed(properties?: CoreProps): void {
  captureCoreEvent('lesson_viewed', properties);
}

export function trackLessonStarted(properties?: CoreProps): void {
  captureCoreEvent('lesson_started', properties);
}

export function trackLessonCompleted(properties?: CoreProps): void {
  captureCoreEvent('lesson_completed', properties);
}

/**
 * Lesson pack (coach program) selection — covers every entry point where a
 * user can view or act on a pack (Library, Programs list, Pack detail).
 * `program_id` is the only stable identifier the /programs endpoints return
 * (no coach_key/program_key slug there, unlike /lessons) — use it + the
 * human-readable coach_name/program_title for breakdowns.
 */
export function trackPackOpened(
  properties: CoreProps & {
    program_id?: string | null;
    program_title?: string | null;
    coach_name?: string | null;
    source_screen: 'library';
  },
): void {
  captureCoreEvent('pack_opened', properties);
}

export function trackPackCtaClicked(
  properties: CoreProps & {
    program_id?: string | null;
    program_title?: string | null;
    coach_name?: string | null;
    /** activate = first-time switch; try_day1 = preview without switching. */
    action: 'activate' | 'continue' | 'restart' | 'try_day1' | 'start_today_workout' | 'browse_other';
    source_screen: 'programs' | 'pack_detail' | 'onboarding' | 'home' | 'pack_complete';
  },
): void {
  captureCoreEvent('pack_cta_clicked', properties);
}

/** First time a pack becomes the user's daily workout (including default Grant sprint). */
export function trackPackActivated(
  properties: CoreProps & {
    program_id?: string | null;
    program_key?: string | null;
    program_title?: string | null;
    coach_key?: string | null;
    coach_name?: string | null;
    source: 'onboarding' | 'program_select';
  },
): void {
  captureCoreEvent('pack_activated', properties);
}

/** Shell affordances */
export function trackStreakViewed(properties?: CoreProps): void {
  captureCoreEvent('streak_viewed', properties);
}

export function trackProgressRingViewed(properties?: CoreProps): void {
  captureCoreEvent('progress_ring_viewed', properties);
}

/** Outbound referral partner (e.g. sports psych) — no PII beyond flags already safe for analytics */
export function trackPartnerReferralCtaClicked(
  properties: CoreProps & {
    program_id?: string | null;
    program_key?: string | null;
    program_title?: string | null;
    coach_key?: string | null;
    /** Human-readable coach display name for PostHog breakdowns/tiles. */
    coach_name?: string | null;
  },
): void {
  captureCoreEvent('partner_referral_cta_clicked', properties);
}

/** Lesson abandoned (quit mid-lesson) — never include journal body text */
export function trackLessonAbandoned(
  properties: CoreProps & {
    lesson_id?: string;
    program_id?: string | null;
    program_key?: string | null;
    program_day?: number | null;
    coach_key?: string | null;
    lesson_type?: string;
    block_index?: number;
    block_type?: string | null;
    elapsed_seconds?: number;
    exit_reason: 'back_button' | 'os_background_exit';
  },
): void {
  captureCoreEvent('lesson_abandoned', properties);
}

/** Entire lesson pack completed (fired once per pack finish, after lesson_completed) */
export function trackPackCompleted(
  properties: CoreProps & {
    program_id?: string | null;
    program_key?: string | null;
    program_title?: string | null;
    coach_key?: string | null;
    total_days?: number | null;
  },
): void {
  captureCoreEvent('pack_completed', properties);
}

/** Exercise block lifecycle (per-block within a lesson) */
export function trackExerciseBlockStarted(
  properties: CoreProps & {
    lesson_id?: string;
    program_id?: string | null;
    block_index: number;
    block_type: string;
    interactive_model?: string | null;
    duration_seconds?: number;
  },
): void {
  captureCoreEvent('exercise_block_started', properties);
}

export function trackExerciseBlockCompleted(
  properties: CoreProps & {
    lesson_id?: string;
    program_id?: string | null;
    block_index: number;
    block_type: string;
    interactive_model?: string | null;
    duration_seconds?: number;
    actual_elapsed_seconds?: number;
  },
): void {
  captureCoreEvent('exercise_block_completed', properties);
}

/** App backgrounded during active lesson */
export function trackLessonBackgrounded(
  properties: CoreProps & {
    lesson_id?: string;
    program_id?: string | null;
    phase: string;
    elapsed_seconds?: number;
  },
): void {
  captureCoreEvent('lesson_backgrounded', properties);
}

/** Journal prompt outcome — never include journal body text, only char count */
export function trackJournalPromptCompleted(
  properties: CoreProps & {
    lesson_id?: string;
    prompt_type: 'lesson_reflection' | 'block_journal' | 'miss_reflection';
    answered: boolean;
    entry_length: number;
  },
): void {
  captureCoreEvent('journal_prompt_completed', properties);
}

/** Streak mutations */
export function trackStreakExtended(
  properties: CoreProps & { new_streak_count: number; program_day?: number | null },
): void {
  captureCoreEvent('streak_extended', properties);
}

export function trackStreakBroken(
  properties: CoreProps & { previous_streak_count: number },
): void {
  captureCoreEvent('streak_broken', properties);
}

export function trackReflectionSaved(properties?: CoreProps): void {
  captureCoreEvent('reflection_saved', properties);
}

/** Push notifications (server-driven workout reminders) */
export function trackPushRemindersEnabled(
  properties: CoreProps & { source: 'profile_toggle' | 'home_prompt' | 'streak_screen' },
): void {
  captureCoreEvent('push_reminders_enabled', properties);
}

export function trackPushRemindersDisabled(
  properties: CoreProps & {
    source: 'profile_toggle' | 'home_prompt' | 'home_schedule_cleared';
  },
): void {
  captureCoreEvent('push_reminders_disabled', properties);
}

export function trackPushPermissionDenied(
  properties: CoreProps & { source: 'profile_toggle' | 'home_prompt' | 'streak_screen' },
): void {
  captureCoreEvent('push_permission_denied', properties);
}

export function trackPushPromptDismissed(
  properties: CoreProps & { source: 'home_prompt' },
): void {
  captureCoreEvent('push_prompt_dismissed', properties);
}

export function trackPushOpened(
  properties: CoreProps & {
    template_key: string | null;
    slot: string | null;
    lesson_id: string | null;
  },
): void {
  captureCoreEvent('push_opened', properties);
}

/** Tab navigation */
export function trackTabSwitched(
  properties: CoreProps & { tab_name: 'home' | 'library' | 'profile' },
): void {
  captureCoreEvent('tab_switched', properties);
}

/** App Store review prompt */
export function trackAppStoreReviewPromptEligible(properties?: CoreProps): void {
  captureCoreEvent('app_store_review_prompt_eligible', properties);
}

export function trackAppStoreReviewPromptRequested(properties?: CoreProps): void {
  captureCoreEvent('app_store_review_prompt_requested', properties);
}

export function trackAppStoreReviewPromptSkipped(
  properties: CoreProps & { reason: string },
): void {
  captureCoreEvent('app_store_review_prompt_skipped', properties);
}

export function trackAppStoreReviewManualTapped(properties?: CoreProps): void {
  captureCoreEvent('app_store_review_manual_tapped', properties);
}

/** Home goal-date prompt (setup every 3 weeks when unset; debrief after the date passes) */
export function trackGoalPromptShown(properties: CoreProps & { mode: 'setup' | 'debrief' | 'edit' }): void {
  captureCoreEvent('goal_prompt_shown', properties);
}

export function trackGoalPromptDismissed(
  properties: CoreProps & { mode: 'setup' | 'debrief' | 'edit'; step: string },
): void {
  captureCoreEvent('goal_prompt_dismissed', properties);
}

export function trackGoalDateSet(
  properties: CoreProps & {
    source: 'home_prompt' | 'home_debrief' | 'home_edit';
    goal_kind: string;
    days_out: number;
    has_title: boolean;
    has_target: boolean;
    sport_count: number;
  },
): void {
  captureCoreEvent('goal_date_set', properties);
}

export function trackGoalDebriefSubmitted(
  properties: CoreProps & {
    goal_kind: string;
    result: string | null;
    result_score: number | null;
    hit_target: string | null;
    reflection_length: number;
  },
): void {
  captureCoreEvent('goal_debrief_submitted', properties);
}
