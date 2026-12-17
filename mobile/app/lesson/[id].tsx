import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  AppStateStatus,
  BackHandler,
  Easing,
  Image,
  Linking,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';

import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { apiFetch } from '@/lib/api';
import { bustCache, getCached } from '@/lib/api-cache';
import { celebrationMatches, predictLessonGains } from '@/lib/completion-preview';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import { takePrefetchedLessonDetail } from '@/lib/lesson-prefetch';
import { loadWorkoutSchedule, setWorkoutSchedule } from '@/lib/workout-schedule';
import DateTimePicker from '@react-native-community/datetimepicker';
import { supabase } from '@/lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ProgressRing } from '@/components/ProgressRing';
import { RScoreCelebration } from '@/components/road/RScoreCelebration';
import { saveRoadAnswers } from '@/lib/road/api';
import { refreshRoad } from '@/lib/road/state';
import ConfettiBurst from '@/components/lesson/ConfettiBurst';
import { setPendingGainDeltas } from '@/lib/pending-deltas';
import {
  markLessonCompletedForReferral,
  markPackCompletedForReferral,
} from '@/lib/referral-popup-state';
import { colors, spacing } from '@/lib/theme';
import { approxLessonMinutes } from '@/lib/approx-lesson-minutes';
import { trackLessonViewed, trackLessonStarted, trackLessonCompleted, trackReflectionSaved, trackPartnerReferralCtaClicked, trackLessonAbandoned, trackExerciseBlockStarted, trackExerciseBlockCompleted, trackLessonBackgrounded, trackJournalPromptCompleted, trackStreakExtended, trackPushRemindersEnabled, trackPushPermissionDenied, getTimeOfDayHour } from '@/lib/core-analytics';
import { incrementLessonsCompleted, maybeRequestAppStoreReview } from '@/lib/app-store-review-prompt';
import { scheduleScrollFooterAboveKeyboard } from '@/lib/schedule-scroll-for-keyboard';
import FormattedJournalBody from '@/components/FormattedJournalBody';
import { LessonReadySkeleton } from '@/components/Skeleton';
import PromptCards from '@/components/lesson/PromptCards';
import BubbleSortExercise from '@/components/lesson/BubbleSort';
import TwoColumnSortExercise from '@/components/lesson/TwoColumnSort';
import ListBuilderExercise from '@/components/lesson/ListBuilder';
import CountdownTimerExercise from '@/components/lesson/CountdownTimer';
import MultiSelectExercise from '@/components/lesson/MultiSelect';
import ExamplesWithEntryExercise from '@/components/lesson/ExamplesWithEntry';
import AnchorEntryExercise from '@/components/lesson/AnchorEntry';
import PhysiologicalSighExercise from '@/components/lesson/PhysiologicalSigh';
import MultiFieldEntryExercise from '@/components/lesson/MultiFieldEntry';
import MacAlternatingRing from '@/components/lesson/MacAlternatingRing';
import {
  MAC_A11Y_NAME,
  MAC_COLORS,
  MAC_LETTER,
  MAC_ORDER,
  macAccentColors,
  pickMacColor,
  sortMacCategories,
  type MacCategory,
} from '@/lib/mac-categories';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TimedTextWord = { text: string; start_s: number };
type TimedTextCue = { start_s: number; text: string; words?: TimedTextWord[] };
type HapticIntensity = 'light' | 'medium' | 'heavy';
type HapticCue = { at_offset_seconds: number; intensity: HapticIntensity };
type HapticPattern = { cycle_seconds: number; cues: HapticCue[] };
type ExerciseStep = { text: string; duration_seconds: number; haptic?: HapticIntensity };

type VoiceoverBlock = {
  type: 'voiceover';
  audio_files: string[];
  total_audio_seconds: number;
  timed_text: TimedTextCue[];
};
type BoxBreathingPhaseLabels = {
  inhale: string;
  hold_in: string;
  exhale: string;
  hold_out: string;
};
type BoxBreathingMidOverlay = {
  after_rep: number;
  text: string;
  duration_seconds: number;
};
// Flexible breathing (interactive_model: 'breathing'). The circle EXPANDS during
// 'inhale', holds size during 'hold', and CONTRACTS during 'exhale'. The whole
// pattern repeats rep_count times. Mirrors BreathingPhaseSchema on the server.
type BreathingPhase = {
  phase: 'inhale' | 'hold' | 'exhale';
  duration_seconds: number;
  haptic?: HapticIntensity;
  label?: string;
};
type TimedExerciseBlock = {
  type: 'timed_exercise';
  duration_seconds: number;
  ambient_audio?: string | null;
  interactive_model?: string;
  haptic_pattern?: HapticPattern;
  visual_cues?: string[];
  rep_count?: number;
  phase_labels?: BoxBreathingPhaseLabels;
  mid_overlay?: BoxBreathingMidOverlay;
  /** Coach Portal packs: multiple optional overlays (replaces single mid_overlay). */
  mid_overlays?: BoxBreathingMidOverlay[];
  // Flexible breathing: ordered inhale/hold/exhale phases repeated rep_count times.
  // Present instead of steps[] when interactive_model === 'breathing'.
  pattern?: BreathingPhase[];
  steps: ExerciseStep[];
};
type JournalPromptBlock = {
  type: 'journal_prompt';
  prompt: string;
};
type FlashCard = { front: string; back: string };
type FlashCardsBlock = {
  type: 'flash_cards';
  ambient_audio?: string | null;
  cards: FlashCard[];
};
type TapThroughTextBlock = {
  type: 'tap_through_text';
  ambient_audio?: string | null;
  paragraphs: string[];
};

type PromptJournalLink =
  | { kind: 'program_day'; program_day: number }
  | { kind: 'session_entries' };

type PromptCardItem = {
  intro_hold_seconds: number;
  prompt: string;
  min_entry_seconds: number;
  journal_link?: PromptJournalLink;
};
type PromptCardsSummary = { display: 'last' | 'all'; header: string; hold_seconds: number; save_to_profile?: boolean };
type PromptCardsBlock = {
  type: 'prompt_cards';
  ambient_audio?: string | null;
  cards: PromptCardItem[];
  summary: PromptCardsSummary;
};

type BubbleSortBlock = {
  type: 'bubble_sort';
  ambient_audio?: string | null;
  entry_instruction: string;
  entry_done_label: string;
  discard_instruction: string;
  can_restore: boolean;
  action_prompt: string;
};

type TwoColumnSortBlock = {
  type: 'two_column_sort';
  ambient_audio?: string | null;
  columns: { id: string; label: string }[];
  min_per_column: number;
  min_entry_seconds: number;
  intro_hold_seconds: number;
  close_column_id: string;
  action_prompt: string;
};

type ListBuilderBlock = {
  type: 'list_builder';
  ambient_audio?: string | null;
  prompts: string[];
  min_entries: number;
  min_entry_seconds: number;
  summary_header: string;
  summary_hold_seconds: number;
  save_to_profile?: boolean;
};

type CountdownTimerBlock = {
  type: 'countdown_timer';
  ambient_audio?: string | null;
  duration_seconds: number;
  task_list: string[];
  completion_message: string;
  completion_hold_seconds: number;
};

type PhysiologicalSighBlock = {
  type: 'physiological_sigh';
  first_inhale_seconds: number;
  sneak_inhale_seconds: number;
  exhale_seconds: number;
  phase_cues: {
    first_inhale: string;
    sneak_inhale: string;
    exhale: string;
  };
  done_label?: string;
  estimated_duration_seconds?: number;
};

type MultiFieldEntryBlock = {
  type: 'multi_field_entry';
  ambient_audio?: string | null;
  header: string;
  fields: { label: string; input?: boolean; placeholder?: string }[];
  submit_label?: string;
  summary_header?: string;
  continue_label?: string;
};

type MultiSelectBlock = {
  type: 'multi_select';
  ambient_audio?: string | null;
  prompt: string;
  options: string[];
  confirm_label?: string;
  min_select?: number;
};

type ExamplesWithEntryBlock = {
  type: 'examples_with_entry';
  ambient_audio?: string | null;
  examples_header?: string;
  examples: string[];
  input_prompt: string;
  submit_label?: string;
};

type AnchorEntryBlock = {
  type: 'anchor_entry';
  ambient_audio?: string | null;
  entry_prompt: string;
  save_label?: string;
  hold_prompt: string;
  continue_label?: string;
};

type ContentBlock =
  | VoiceoverBlock
  | TimedExerciseBlock
  | JournalPromptBlock
  | FlashCardsBlock
  | TapThroughTextBlock
  | PromptCardsBlock
  | BubbleSortBlock
  | TwoColumnSortBlock
  | ListBuilderBlock
  | CountdownTimerBlock
  | PhysiologicalSighBlock
  | MultiFieldEntryBlock
  | MultiSelectBlock
  | ExamplesWithEntryBlock
  | AnchorEntryBlock;

/** Coach display data attached (additively) to lesson responses by the server. */
type CoachSummary = {
  coach_key?: string | null;
  name: string;
  credentials?: string | null;
  bio?: string | null;
  long_bio?: string | null;
  /** Signed URL when the coach photo lives in storage. */
  avatar_url?: string | null;
  offer_label?: string | null;
  external_url?: string | null;
  /** Signed URL for the coach's intro video; null when absent or not yet approved. */
  intro_video_url?: string | null;
};

type LessonDetail = {
  id: string;
  title: string;
  duration_seconds: number;
  lesson_type: string;
  categories: string[];
  content_blocks?: { blocks: ContentBlock[] } | null;
  voiceover_url?: string | null;
  on_screen_text?: string | null;
  reflection_prompt?: string | null;
  /** Optional coach-approved blurb shown on the start screen. */
  description?: string | null;
  program_day?: number | null;
  program_id?: string | null;
  program_title?: string | null;
  program_key?: string | null;
  program_total_days?: number | null;
  coach?: CoachSummary | null;
};

const GRANT_PHOTO = require('../../assets/images/grant_chiasson_hero.png');

/** Signed avatar from the API when present; bundled Grant photo as the fallback for the original program. */
function coachAvatarSource(coach: CoachSummary): { uri: string } | number | null {
  if (coach.avatar_url) return { uri: coach.avatar_url };
  if (coach.coach_key === 'grant-chiasson') return GRANT_PHOTO;
  return null;
}


type Phase =
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused_background'
  | 'block_journal'
  | 'reflection'
  | 'completing'
  | 'done'
  | 'pack_congrats'
  | 'streak'
  | 'pack_complete'
  | 'error';

/** Shown on the ready screen for program (standard) WODs only; same copy as former home card subtitle. */
const STANDARD_WOD_READY_TAGLINE = "focuses on the 'why' and teaching through the 'what'";

/** WOD Day 3 — baseline gut-check: flash cards + required 1–10 score before each advance (saved with journal). */
const LESSON_DAY3_BASELINE_ID = 'd0000000-0000-0000-0000-000000000003';

function isLibraryLessonType(lessonType: string | undefined): boolean {
  return lessonType === 'library' || lessonType === 'library_long';
}

/** Last day of any lesson pack (loader packs included — sequence == total days). */
function isLastLessonOfPack(lesson: LessonDetail | null): boolean {
  if (!lesson?.program_id) return false;
  const day = lesson.program_day;
  const total = lesson.program_total_days;
  return typeof day === 'number' && typeof total === 'number' && total > 0 && day === total;
}

const BASELINE_SCORE_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

type MacScoreSnapshot = Record<MacCategory, number>;

function formatReminderTime(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${minute.toString().padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** Home's pre-prompt key. Setting a time here also retires that ask. */
function pushPromptShownKey(userId: string): string {
  return `relentless:push_prompt_shown:${userId}`;
}

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;

const CONFETTI_COLORS = [...MAC_ORDER.map((cat) => MAC_COLORS[cat]), '#f59e0b'] as const;
const CELEBRATE_SOUND = require('../../assets/sounds/workout-complete.wav') as number;
const STREAK_SOUND = require('../../assets/sounds/streak-ignite.wav') as number;
const CONFETTI_POP_SOUND = require('../../assets/sounds/confetti-pop.wav') as number;
/** Rings render first, then the green gain grows in. Short so it lands with the trophy. */
const RING_GAIN_DELAY_MS = 260;
/** Replay button stays disabled for one full burst so taps can't stack. */
const CONFETTI_REPLAY_COOLDOWN_MS = 2400;

/**
 * Last 7 local days ending today. Days in `activeDates` (from /streak) are lit,
 * plus today; a freeze-covered miss stays dark. Without dates, the trailing
 * `streak` days are lit.
 */
function streakWeekStrip(
  streak: number,
  activeDates: string[] | null,
): { letter: string; lit: boolean; today: boolean }[] {
  const today = new Date();
  const active = activeDates ? new Set(activeDates) : null;
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - i));
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const lit = active ? i === 6 || active.has(ymd) : 6 - i < streak;
    return { letter: WEEKDAY_LETTERS[d.getDay()], lit, today: i === 6 };
  });
}

/** apiFetch errorCodes worth one journal retry: network, non-JSON gateway, server/limiter hiccups. */
const JOURNAL_RETRYABLE_CODES = new Set([
  'NETWORK_ERROR',
  'SERVER_ERROR',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  'RATE_LIMITED',
]);

// ---------------------------------------------------------------------------
// Helper: fire a haptic at the specified intensity
// ---------------------------------------------------------------------------
function fireHaptic(intensity: HapticIntensity): void {
  switch (intensity) {
    case 'heavy': Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); break;
    case 'medium': Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); break;
    case 'light': Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); break;
  }
}

/** Match exercise timer end: box breathing rounds up to full 16s cycles. */
function exerciseEffectiveDurationSeconds(block: TimedExerciseBlock): number {
  if (block.interactive_model === 'box_breathing') {
    return Math.ceil(block.duration_seconds / 16) * 16;
  }
  return block.duration_seconds;
}

/**
 * Text-step exercises (no interactive_model) are user-paced — tap to advance,
 * swipe back to revisit. Only visual interactive models (breathing/body_scan)
 * still drive their own clock. Mirrors the tap_through_text UX.
 */
function isTextStepExercise(block: TimedExerciseBlock): boolean {
  return !block.interactive_model;
}

/** Per-step seconds estimate for user-paced text exercises (progress weight + duration migration). */
const TEXT_STEP_ESTIMATE_SECONDS = 5;
/** Per-card seconds estimate for prompt_cards (progress weight + duration migration). */
const PROMPT_CARD_ESTIMATE_SECONDS = 25;

/**
 * Single source of truth for timed_exercise circle breath visuals.
 * - `timing` ms: [inhale, holdIn, exhale, holdOut] — must match `haptic_pattern.cycle_seconds`
 *   (cycle_seconds = sum of phases in seconds) for repeating breath lessons.
 * - `wallDrive: true` → rAF + wall clock for bubble + Inhale/Exhale (no Animated.loop drift).
 *   Add new fast repeating breath models here with `wallDrive: true`.
 * - `wallDrive: false` → native Animated.loop (box breathing only today).
 */
type CircleBreathTimingMs = readonly [number, number, number, number];

type CircleBreathModelConfig = {
  timing: CircleBreathTimingMs;
  wallDrive: boolean;
};

const CIRCLE_BREATH_MODEL_CONFIG: Record<string, CircleBreathModelConfig> = {
  box_breathing: { timing: [4000, 4000, 4000, 4000], wallDrive: false },
  coffee_breath: { timing: [1000, 0, 1000, 0], wallDrive: true },
  milk_breath: { timing: [4000, 0, 4000, 0], wallDrive: true },
  whiskey_breath: { timing: [4000, 0, 8000, 0], wallDrive: true },
};

const WALL_DRIVE_BREATH_MODEL_SET = new Set(
  Object.entries(CIRCLE_BREATH_MODEL_CONFIG)
    .filter(([, v]) => v.wallDrive)
    .map(([k]) => k),
);

function getCircleBreathModelConfig(model: string | undefined): CircleBreathModelConfig | undefined {
  if (!model) return undefined;
  return CIRCLE_BREATH_MODEL_CONFIG[model];
}

/** Seconds shown before a breathing exercise's clock, haptics, and animation start. */
const BREATH_PREP_SECONDS = 3;

/**
 * Every breathing exercise — current and future — gets the get-ready countdown.
 * A new lesson pack inherits it with no content or loader flag when the block is
 * `physiological_sigh`, a model registered in CIRCLE_BREATH_MODEL_CONFIG, or any
 * `interactive_model` whose name contains "breath" (including flexible "breathing").
 * A brand-new block type that is breath work needs one line added here.
 */
function isBreathingExerciseBlock(block: ContentBlock): boolean {
  if (block.type === 'physiological_sigh') return true;
  if (block.type !== 'timed_exercise') return false;
  const model = block.interactive_model;
  if (!model) return false;
  if (getCircleBreathModelConfig(model)) return true;
  return model.includes('breath');
}

/** Inhale = inhale + hold-in at full; Exhale = exhale + hold-out (matches bubble scalar regions). */
function circleBreathPhaseLabel(model: string | undefined, elapsedMs: number): string {
  const cfg = getCircleBreathModelConfig(model);
  if (!cfg || !cfg.wallDrive) return '';
  const [inhaleMs, holdInMs, exhaleMs, holdOutMs] = cfg.timing;
  const cycle = inhaleMs + holdInMs + exhaleMs + holdOutMs;
  if (cycle <= 0) return '';
  let t = elapsedMs % cycle;
  if (t < 0) t += cycle;
  if (t < inhaleMs + holdInMs) return 'Inhale';
  return 'Exhale';
}

/**
 * Breath circle scalar 0..1 matching Animated.sequence timing: inhale 0→1, exhale 1→0, holds at extremes.
 * Used with wall-clock ms so the bubble cannot drift from Inhale/Exhale labels (unlike Animated.loop).
 */
function breathAnimScalarFromWallMs(
  wallMs: number,
  inhaleMs: number,
  holdInMs: number,
  exhaleMs: number,
  holdOutMs: number,
): number {
  const cycle = inhaleMs + holdInMs + exhaleMs + holdOutMs;
  if (cycle <= 0) return 0;
  let t = wallMs % cycle;
  if (t < 0) t += cycle;
  if (t < inhaleMs) return inhaleMs <= 0 ? 0 : t / inhaleMs;
  t -= inhaleMs;
  if (t < holdInMs) return 1;
  t -= holdInMs;
  if (t < exhaleMs) return exhaleMs <= 0 ? 0 : 1 - t / exhaleMs;
  return 0;
}

/** Total seconds of one full breathing pattern cycle. */
function patternCycleSeconds(pattern: BreathingPhase[]): number {
  return pattern.reduce((sum, p) => sum + p.duration_seconds, 0);
}

/**
 * Active mid-exercise overlay for a breathing block at the given elapsed time.
 * Supports the Coach Portal's mid_overlays array (multiple overlays), falling
 * back to the legacy single mid_overlay. Each overlay shows for its
 * duration_seconds starting the moment rep `after_rep` completes.
 */
function activeBreathingOverlay(
  block: TimedExerciseBlock,
  elapsedSec: number,
  cycleSec: number,
): BoxBreathingMidOverlay | null {
  if (cycleSec <= 0) return null;
  const overlays = block.mid_overlays?.length
    ? block.mid_overlays
    : block.mid_overlay
      ? [block.mid_overlay]
      : [];
  for (const ov of overlays) {
    const startSec = ov.after_rep * cycleSec;
    if (elapsedSec >= startSec && elapsedSec < startSec + ov.duration_seconds) {
      return ov;
    }
  }
  return null;
}

/**
 * Breath circle scalar 0..1 for a flexible pattern[], driven by wall-clock ms.
 * inhale ramps 0→1, exhale ramps 1→0, hold stays at the level reached by the
 * previous phase. Same contract as breathAnimScalarFromWallMs but for any
 * ordered list of phases. No drift (wall-clock, not Animated.loop).
 */
function breathScalarFromPattern(wallMs: number, pattern: BreathingPhase[]): number {
  const cycleMs = patternCycleSeconds(pattern) * 1000;
  if (cycleMs <= 0) return 0;
  let t = wallMs % cycleMs;
  if (t < 0) t += cycleMs;
  let level = 0; // circle size entering the current phase
  for (const p of pattern) {
    const dMs = p.duration_seconds * 1000;
    if (t < dMs) {
      const frac = dMs <= 0 ? 1 : t / dMs;
      if (p.phase === 'inhale') return frac;
      if (p.phase === 'exhale') return 1 - frac;
      return level; // hold
    }
    t -= dMs;
    level = p.phase === 'inhale' ? 1 : p.phase === 'exhale' ? 0 : level;
  }
  return level;
}

type BreathingPhaseInfo = {
  repIndex: number;
  globalPhaseIndex: number;
  phase: BreathingPhase;
  secondsLeft: number;
  ended: boolean;
};

/**
 * Resolve the current breathing phase from wall-clock ms: which rep, which phase,
 * the seconds remaining in it, and a monotonically increasing global phase index
 * (used to fire each phase's haptic exactly once on transition).
 */
function breathingPhaseAtMs(
  wallMs: number,
  pattern: BreathingPhase[],
  repCount: number,
): BreathingPhaseInfo {
  const reps = Math.max(1, repCount);
  const cycleSec = patternCycleSeconds(pattern);
  const lastIdx = Math.max(0, pattern.length - 1);
  if (cycleSec <= 0 || pattern.length === 0) {
    return { repIndex: 0, globalPhaseIndex: 0, phase: pattern[0], secondsLeft: 0, ended: true };
  }
  const totalSec = cycleSec * reps;
  const elapsedSec = wallMs / 1000;
  const ended = elapsedSec >= totalSec;
  const clamped = Math.min(Math.max(0, elapsedSec), totalSec - 0.0001);
  const repIndex = Math.min(Math.floor(clamped / cycleSec), reps - 1);
  let t = clamped - repIndex * cycleSec;
  for (let i = 0; i < pattern.length; i++) {
    const d = pattern[i].duration_seconds;
    if (t < d) {
      return {
        repIndex,
        globalPhaseIndex: repIndex * pattern.length + i,
        phase: pattern[i],
        secondsLeft: Math.max(1, Math.ceil(d - t)),
        ended,
      };
    }
    t -= d;
  }
  return {
    repIndex,
    globalPhaseIndex: repIndex * pattern.length + lastIdx,
    phase: pattern[lastIdx],
    secondsLeft: 0,
    ended,
  };
}

/** Estimated seconds each block contributes to the overall lesson length.
 *  Timed/interactive blocks use their actual duration; user-paced blocks use
 *  a per-step estimate so the bar moves at a reasonable pace per tap. */
function blockWeightSeconds(block: ContentBlock): number {
  switch (block.type) {
    case 'voiceover': return Math.max(1, block.total_audio_seconds);
    case 'timed_exercise':
      return isTextStepExercise(block)
        ? Math.max(1, block.steps.length * TEXT_STEP_ESTIMATE_SECONDS)
        : Math.max(1, exerciseEffectiveDurationSeconds(block));
    case 'countdown_timer': return Math.max(1, block.duration_seconds);
    case 'tap_through_text': return Math.max(1, block.paragraphs.length * 4);
    case 'flash_cards': return Math.max(1, block.cards.length * 4);
    case 'prompt_cards': return Math.max(1, block.cards.length * PROMPT_CARD_ESTIMATE_SECONDS);
    case 'list_builder': return Math.max(1, block.min_entries * 10);
    case 'journal_prompt': return 0;
    case 'bubble_sort': return 30;
    case 'two_column_sort': return 30;
    case 'multi_select': return 25;
    case 'examples_with_entry': return 45;
    case 'anchor_entry': return 45;
    case 'physiological_sigh': return Math.max(1, block.estimated_duration_seconds ?? 60);
    case 'multi_field_entry': return Math.max(1, block.fields.length * 25);
    default: return 10;
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function LessonPlayerScreen() {
  const { id, wod, road } = useLocalSearchParams<{ id: string; wod?: string; road?: string; practice?: string }>();
  /** Opened from Home's Workout of the Day card (not a repeat, library, or pack preview). */
  const openedAsDailyWorkout = wod === '1';
  /** Zoe Road mode (also used for road "practice" replays). Every road change is gated on this. */
  const isRoad = road === '1';
  const isRoadRef = useRef(isRoad);
  isRoadRef.current = isRoad;
  /** Road mode: what the athlete entered per content block, keyed by block index. */
  const roadAnswersRef = useRef<Map<number, { type: string; answer: string }>>(new Map());
  const roadAnswersSentRef = useRef(false);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  useKeepAwake('lesson-player');

  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const phaseRef = useRef<Phase>('loading');
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  const [errorMsg, setErrorMsg] = useState('');
  const [journalText, setJournalText] = useState('');
  const [journalExerciseContext, setJournalExerciseContext] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneDeltas, setDoneDeltas] = useState<Record<string, { amount: number; reason: string }> | null>(null);
  /** MAC scores for the trophy screen. Preview fills these before the save returns. */
  const [doneScores, setDoneScores] = useState<MacScoreSnapshot | null>(null);
  const [completionFailed, setCompletionFailed] = useState(false);
  /** True only while Continue is waiting on a save that has not finished yet. */
  const [continueLocked, setContinueLocked] = useState(false);
  const [confettiKey, setConfettiKey] = useState(0);
  const [confettiCoolingDown, setConfettiCoolingDown] = useState(false);
  const confettiCooldownUntilRef = useRef(0);
  const confettiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fireConfetti = useCallback(() => {
    const now = Date.now();
    if (now < confettiCooldownUntilRef.current) return false;
    confettiCooldownUntilRef.current = now + CONFETTI_REPLAY_COOLDOWN_MS;
    setConfettiKey((k) => k + 1);
    setConfettiCoolingDown(true);
    if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
    confettiTimerRef.current = setTimeout(() => {
      confettiTimerRef.current = null;
      setConfettiCoolingDown(false);
    }, CONFETTI_REPLAY_COOLDOWN_MS);
    return true;
  }, []);
  useEffect(() => () => {
    if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
  }, []);
  const [reminderOffer, setReminderOffer] = useState<'hidden' | 'offer' | 'busy' | 'on'>('hidden');
  const [reminderPickerVisible, setReminderPickerVisible] = useState(false);
  const [reminderTime, setReminderTime] = useState<Date>(() => new Date());
  const [reminderTimeLabel, setReminderTimeLabel] = useState('');
  /** Journal POST in completeLesson() failed — surfaced as a non-blocking notice; never blocks completion. */
  const [journalSaveFailed, setJournalSaveFailed] = useState(false);
  const [streakCount, setStreakCount] = useState(0);
  const [streakActiveDates, setStreakActiveDates] = useState<string[] | null>(null);
  const preStreakDateRef = useRef<string | null>(null);
  /** Pre-completion streak count; stays null when the snapshot read failed. */
  const preStreakCountRef = useRef<number | null>(null);
  /** streak_extended is reported at most once per lesson session (double-tap safe). */
  const streakExtendedFiredRef = useRef(false);
  // Set when THIS completion finished the user's active lesson pack (server-
  // authoritative pack_completed flag). Drives first-time rating + feedback
  // after the pack congrats screen. Repeats of the last lesson still get
  // congrats via isLastLessonOfPack (program_day === program_total_days).
  const [packComplete, setPackComplete] = useState<{
    title: string | null;
    coverImage: string | null;
  } | null>(null);
  const [packFeedbackText, setPackFeedbackText] = useState('');
  const [packFeedbackSaving, setPackFeedbackSaving] = useState(false);
  const [packFeedbackError, setPackFeedbackError] = useState('');
  const packFeedbackTextRef = useRef('');
  packFeedbackTextRef.current = packFeedbackText;
  const packCompleteTitleRef = useRef<string | null>(null);
  packCompleteTitleRef.current = packComplete?.title ?? null;
  // idle -> saving -> done. A failed save returns to idle so Continue can retry.
  // done means this screen already stored the message (or there was nothing to store)
  // and a leave is in progress, so a second tap cannot skip the write or double-post.
  const packFeedbackGateRef = useRef<'idle' | 'saving' | 'done'>('idle');
  const packFeedbackFlightRef = useRef<Promise<boolean> | null>(null);
  const packFeedbackLeaveOnceRef = useRef(false);

  const commitPackFeedback = useCallback((afterSaved: () => void) => {
    if (packFeedbackLeaveOnceRef.current) return;
    if (packFeedbackGateRef.current === 'done') {
      packFeedbackLeaveOnceRef.current = true;
      afterSaved();
      return;
    }

    let flight = packFeedbackFlightRef.current;
    if (!flight) {
      const message = packFeedbackTextRef.current.trim();
      if (!message) {
        packFeedbackGateRef.current = 'done';
        packFeedbackLeaveOnceRef.current = true;
        afterSaved();
        return;
      }
      packFeedbackGateRef.current = 'saving';
      setPackFeedbackError('');
      setPackFeedbackSaving(true);
      const title = packCompleteTitleRef.current?.trim() ?? '';
      const program = title.slice(0, 200);
      flight = (async () => {
        const { error: fbErr } = await apiFetch('/program-feedback', {
          method: 'POST',
          body: {
            message,
            ...(program ? { program } : {}),
          },
        });
        setPackFeedbackSaving(false);
        packFeedbackFlightRef.current = null;
        if (fbErr) {
          packFeedbackGateRef.current = 'idle';
          setPackFeedbackError(fbErr);
          return false;
        }
        packFeedbackGateRef.current = 'done';
        return true;
      })();
      packFeedbackFlightRef.current = flight;
    }

    void flight.then((ok) => {
      if (!ok || packFeedbackLeaveOnceRef.current) return;
      packFeedbackLeaveOnceRef.current = true;
      afterSaved();
    });
  }, []);
  // Pack rating modal — first pack-complete only (server pack_completed).
  const [packRatingVisible, setPackRatingVisible] = useState(false);
  const [packRatingSelected, setPackRatingSelected] = useState<number | null>(null);
  const [packRatingSubmitting, setPackRatingSubmitting] = useState(false);
  const [packRatingError, setPackRatingError] = useState('');
  // Accumulates written content from component-block exercises for the journal.
  const journalPartsRef = useRef<string[]>([]);

  const doneAnim1 = useRef(new Animated.Value(0)).current;
  const doneAnim2 = useRef(new Animated.Value(0)).current;
  const doneAnim3 = useRef(new Animated.Value(0)).current;
  const doneAnim4 = useRef(new Animated.Value(0)).current;
  const doneScale = useRef(new Animated.Value(0.3)).current;

  const packCongratsHero = useRef(new Animated.Value(0)).current;
  const packCongratsHeroScale = useRef(new Animated.Value(0.4)).current;
  const packCongratsSpin = useRef(new Animated.Value(0)).current;
  const packCongratsPulse = useRef(new Animated.Value(1)).current;
  const packCongratsCopy = useRef(new Animated.Value(0)).current;
  const packCongratsMac = useRef(new Animated.Value(0)).current;
  const packCongratsBtn = useRef(new Animated.Value(0)).current;

  const streakAnim1 = useRef(new Animated.Value(0)).current;
  const streakAnim2 = useRef(new Animated.Value(0)).current;
  const streakScale = useRef(new Animated.Value(0.3)).current;
  const glowPulse = useRef(new Animated.Value(0)).current;
  const trophyShockwave = useRef(new Animated.Value(0)).current;

  // Legacy flat-mode state
  const [elapsed, setElapsed] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Block-based state
  const [blockIndex, setBlockIndex] = useState(0);
  /** Wall-clock start for block-mode progress bar (elapsed / lesson.duration_seconds). */
  const lessonProgressStartMsRef = useRef<number | null>(null);
  const [lessonWallTick, setLessonWallTick] = useState(0);
  const [audioFileIndex, setAudioFileIndex] = useState(0);
  const [currentAudioUrl, setCurrentAudioUrl] = useState<string | null>(null);
  const [onScreenText, setOnScreenText] = useState('');
  // Word-lit captions. Null keeps the plain card other packs already use.
  const [captionWords, setCaptionWords] = useState<TimedTextWord[] | null>(null);
  const [spokenWordCount, setSpokenWordCount] = useState(0);
  const [exerciseElapsed, setExerciseElapsed] = useState(0);
  /** Wall ms into the current timed_exercise; drives breath phase labels in sync with the circle. */
  const [exerciseWallMs, setExerciseWallMs] = useState(0);
  const [exerciseStepIndex, setExerciseStepIndex] = useState(0);
  /** Mirror of exerciseStepIndex for callbacks that must read current value without re-binding. */
  const exerciseStepIndexRef = useRef(0);
  /** Slide animation for tap-through text-step exercises (mirrors tapThroughSlideX). */
  const exerciseStepSlideX = useRef(new Animated.Value(0)).current;
  /** Latest advance/back handler for the text-step exercise pan responder. */
  const advanceExerciseStepCallbackRef = useRef<(dir: 'forward' | 'back') => void>(() => {});
  const textFade = useRef(new Animated.Value(1)).current;
  const cardScale = useRef(new Animated.Value(1)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  // Flash card state
  const [flashCardIndex, setFlashCardIndex] = useState(0);
  const [flashCardFlipped, setFlashCardFlipped] = useState(false);
  const flipAnim = useRef(new Animated.Value(0)).current;
  /** Day 3 baseline only: selected score (1–10) for the current card before Next / Finish. */
  const [baselineFlashScore, setBaselineFlashScore] = useState<number | null>(null);

  // Tap-through text state
  const [tapThroughIndex, setTapThroughIndex] = useState(0);
  const tapThroughIndexRef = useRef(0);
  const tapThroughSlideX = useRef(new Animated.Value(0)).current;

  // Prompt-cards index (driven by PromptCards via onIndexChange) — used for progress bar.
  const [promptCardsIndex, setPromptCardsIndex] = useState(0);
  // Ref so the PanResponder (created once) always calls the latest callback
  const advanceTapThroughCallbackRef = useRef<(dir: 'forward' | 'back') => void>(() => {});

  // Breath circle animation — timing/wall-drive flags: CIRCLE_BREATH_MODEL_CONFIG.
  // 0 = fully exhaled / contracted, 1 = fully inhaled / expanded.
  const breathCircleAnim = useRef(new Animated.Value(0)).current;
  const breathAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  /** rAF loop drives coffee/milk/whiskey circle from wall clock (Animated.loop drifts vs Date.now). */
  const circleBreathRafRef = useRef<number | null>(null);
  const wallDrivenBreathTimingRef = useRef<[number, number, number, number] | null>(null);
  /** Active flexible-breathing pattern; non-null while a pattern[] rAF loop runs. */
  const patternBreathRef = useRef<BreathingPhase[] | null>(null);
  const exerciseWallClockStartRef = useRef(0);
  /** Throttle setExerciseWallMs from rAF so labels track the wall-driven bubble without 60Hz React updates. */
  const lastBreathWallMsUiRef = useRef(-1);

  // Haptic tracking — prevents double-firing within the same elapsed second
  const lastHapticSecRef = useRef(-1);
  // Box breathing phase tracking — fires haptic on phase transitions
  const lastBoxPhaseRef = useRef(-1);
  // Flexible breathing (pattern[]) phase tracking — fires per-phase haptic once.
  const lastPatternPhaseRef = useRef(-1);

  // Box breathing visual cues — motivational phrases that cycle every 10 s
  const [boxCueIndex, setBoxCueIndex] = useState(0);
  const boxCueFade = useRef(new Animated.Value(0)).current;
  const lastBoxCueSecRef = useRef(-1);

  // Get-ready countdown before breathing exercises. The exercise clock does not
  // start until this clears. epoch distinguishes a new block from a tick.
  const [breathPrep, setBreathPrep] = useState<{ count: number; epoch: number } | null>(null);
  const breathPrepActiveRef = useRef(false);
  const breathPrepEpochRef = useRef(0);
  /** Block index whose breath clock is running. Null while the get-ready countdown is up. */
  const breathClockArmedForRef = useRef<number | null>(null);

  // Text cue tracking — guards against conflicting animations and backward regression
  const lastCueRef = useRef('');
  const highestCueIndexRef = useRef(-1);
  const displayedCueRef = useRef('');
  const spokenWordCountRef = useRef(0);

  // Audio cue bar animations — 5 bars with random scaleY for organic movement
  const NUM_AUDIO_BARS = 5;
  const barScales = useRef(
    Array.from({ length: NUM_AUDIO_BARS }, () => new Animated.Value(0.4)),
  ).current;

  const sessionActive = useRef(false);
  /** Wall-clock ms when lesson_started fired (for session_duration_seconds on complete/abandon). */
  const lessonStartedAtMsRef = useRef<number | null>(null);
  /** Wall-clock ms when the current block started (for actual_elapsed_seconds on block complete). */
  const blockStartedAtMsRef = useRef<number | null>(null);
  const loadedLessonIdRef = useRef<string | null>(null);
  /** When set, lesson was interrupted by OS background; skew wall clocks by this duration on resume. */
  const backgroundPauseBeganMsRef = useRef<number | null>(null);
  /** Legacy flat mode (no voiceover): anchor for elapsed timer; shifted on OS pause/resume. */
  const legacyFlatTimerAnchorMsRef = useRef<number | null>(null);
  const voiceoverStartPending = useRef(false);
  const audioFileIndexRef = useRef(0);
  const blockIndexRef = useRef(0);
  const cumulativeOffsetRef = useRef(0);
  const exerciseTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const journalTextRef = useRef('');
  /** Block journal or end-of-lesson reflection prompt text; included in saved journal body. */
  const journalPromptRef = useRef('');
  const lessonRef = useRef<LessonDetail | null>(null);

  // Audio fallback: when audio files are missing, drive voiceover via timer
  const audioFallbackActive = useRef(false);
  const audioFallbackTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioFallbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioFallbackStartRef = useRef(0);
  const [audioFallbackElapsed, setAudioFallbackElapsed] = useState(0);

  useEffect(() => { journalTextRef.current = journalText; }, [journalText]);
  useEffect(() => { lessonRef.current = lesson; }, [lesson]);

  const lessonJournalScrollRef = useRef<ScrollView>(null);
  const lessonJournalScrollYRef = useRef(0);
  const lessonJournalFooterRef = useRef<View>(null);

  useEffect(() => {
    if (phase === 'block_journal' || phase === 'reflection') {
      lessonJournalScrollYRef.current = 0;
    }
  }, [phase]);

  const hasBlocks = Boolean(lesson?.content_blocks?.blocks?.length);
  const blocks = lesson?.content_blocks?.blocks ?? [];

  useEffect(() => {
    if (!hasBlocks) return;
    if (phase !== 'playing' && phase !== 'block_journal') return;
    const id = setInterval(() => setLessonWallTick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [hasBlocks, phase]);

  const legacySource = !hasBlocks ? (lesson?.voiceover_url ?? null) : null;
  const activeSource = hasBlocks ? currentAudioUrl : legacySource;

  const player = useAudioPlayer(activeSource, {
    updateInterval: 100,
    downloadFirst: false,
  });
  const audioStatus = useAudioPlayerStatus(player);

  // Dedicated ambient player — preloads the ambient URL as soon as lesson data
  // arrives so the music is already buffered when the timed exercise starts.
  const ambientSource = useMemo(() => {
    if (!lesson?.content_blocks?.blocks) return null;
    for (const b of lesson.content_blocks.blocks) {
      if (
        b.type !== 'voiceover' && b.type !== 'journal_prompt' &&
        'ambient_audio' in b && b.ambient_audio
      ) {
        return b.ambient_audio;
      }
    }
    return null;
  }, [lesson]);

  const ambientPlayer = useAudioPlayer(ambientSource, {
    updateInterval: 1000,
    downloadFirst: false,
  });
  // Bundled SFX, pre-decoded at mount so celebration moments play on frame 0.
  const celebratePlayer = useAudioPlayer(CELEBRATE_SOUND, { updateInterval: 1000 });
  const streakPlayer = useAudioPlayer(STREAK_SOUND, { updateInterval: 1000 });
  const confettiPopPlayer = useAudioPlayer(CONFETTI_POP_SOUND, { updateInterval: 1000 });

  const playerRef = useRef(player);
  playerRef.current = player;
  const ambientPlayerRef = useRef(ambientPlayer);
  ambientPlayerRef.current = ambientPlayer;
  const celebratePlayerRef = useRef(celebratePlayer);
  celebratePlayerRef.current = celebratePlayer;
  const streakPlayerRef = useRef(streakPlayer);
  streakPlayerRef.current = streakPlayer;
  const confettiPopPlayerRef = useRef(confettiPopPlayer);
  confettiPopPlayerRef.current = confettiPopPlayer;

  const playBundledSfx = useCallback((sfx: ReturnType<typeof useAudioPlayer>, volume = 0.9) => {
    try {
      sfx.volume = volume;
      if (sfx.currentTime > 0.01) {
        void sfx.seekTo(0).then(() => {
          try { sfx.play(); } catch { /* sfx is optional */ }
        }).catch(() => {});
      } else {
        sfx.play();
      }
    } catch { /* sfx is optional */ }
  }, []);

  // Snapshot pre-completion streak date (and active week dates) so we can skip
  // the streak screen for second+ lessons on the same day or show it instantly.
  useEffect(() => {
    const cachedStreak = getCached<{
      last_activity_date?: string | null;
      current_streak?: number;
      recent_active_dates?: string[];
    }>('/streak');
    if (cachedStreak) {
      preStreakDateRef.current = cachedStreak.last_activity_date ?? null;
      preStreakCountRef.current =
        typeof cachedStreak.current_streak === 'number' ? cachedStreak.current_streak : null;
      if (Array.isArray(cachedStreak.recent_active_dates)) {
        prefetchedActiveDatesRef.current = cachedStreak.recent_active_dates;
      }
    }
    apiFetch<{
      last_activity_date: string | null;
      current_streak: number;
      recent_active_dates?: string[];
    }>('/streak')
      .then(({ data }) => {
        preStreakDateRef.current = data?.last_activity_date ?? null;
        preStreakCountRef.current =
          typeof data?.current_streak === 'number' ? data.current_streak : null;
        if (Array.isArray(data?.recent_active_dates)) {
          prefetchedActiveDatesRef.current = data.recent_active_dates;
        }
      })
      .catch(() => { /* snapshot is best-effort; refs keep cached or null values */ });
  }, []);

  // Seed celebration ring preview from warm Home/Library cache as soon as the
  // lesson loads so even very short sessions paint rings on frame 0.
  useEffect(() => {
    if (!lesson || celebrationPreviewRef.current?.lessonId === lesson.id) return;
    const cached = getCached<{
      mindfulness_score?: number;
      acceptance_score?: number;
      commitment_score?: number;
      tag_daily_counts?: Partial<Record<MacCategory, number>>;
      completed_today_lesson_ids?: string[];
    }>('/progress');
    if (
      !cached ||
      typeof cached.mindfulness_score !== 'number' ||
      typeof cached.acceptance_score !== 'number' ||
      typeof cached.commitment_score !== 'number' ||
      !cached.tag_daily_counts ||
      !Array.isArray(cached.completed_today_lesson_ids)
    ) {
      return;
    }
    const base: MacScoreSnapshot = {
      mindfulness: cached.mindfulness_score,
      acceptance: cached.acceptance_score,
      commitment: cached.commitment_score,
    };
    const predicted = predictLessonGains({
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      categories: lesson.categories ?? [],
      scores: base,
      tagDailyCounts: cached.tag_daily_counts,
      completedTodayLessonIds: cached.completed_today_lesson_ids,
    });
    celebrationPreviewRef.current = {
      lessonId: lesson.id,
      localDate: getDeviceLocalCalendarYmd(),
      scores: predicted.scores,
      deltas: predicted.deltas,
    };
  }, [lesson]);

  // -----------------------------------------------------------------------
  // Load lesson — fetch once per lesson ID. Skip if the same lesson is
  // already loaded or if playback is in progress. This prevents signed-URL
  // churn and redundant Storage egress on every focus/navigation event.
  // -----------------------------------------------------------------------
  useFocusEffect(
    useCallback(() => {
      if (!id || typeof id !== 'string') return;
      if (sessionActive.current) return;
      if (loadedLessonIdRef.current === id) return;
      let cancelled = false;
      (async () => {
        const prefetched = await takePrefetchedLessonDetail<LessonDetail>(id);
        const { data, error } = prefetched
          ? { data: prefetched, error: null }
          : await apiFetch<LessonDetail>(`/lessons/${id}`);
        if (cancelled) return;
        if (error || !data) {
          setErrorMsg(error ?? 'Failed to load lesson');
          setPhase('error');
          return;
        }
        journalPromptRef.current = '';
        journalPartsRef.current = [];
        if (isRoadRef.current) {
          roadAnswersRef.current.clear();
          roadAnswersSentRef.current = false;
        }
        setJournalText('');
        setJournalExerciseContext('');
        loadedLessonIdRef.current = id;
        setLesson(data);
        trackLessonViewed({
          lesson_id: data.id,
          program_id: data.program_id ?? null,
          program_key: data.program_key ?? null,
          coach_key: data.coach?.coach_key ?? null,
        });
        setPhase('ready');
      })();
      return () => {
        cancelled = true;
      };
    }, [id]),
  );

  // -----------------------------------------------------------------------
  // Timer helpers
  // -----------------------------------------------------------------------
  const stopAllTimers = useCallback((opts?: { preserveAudioFallbackForOsPause?: boolean }) => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (exerciseTimerRef.current) { clearInterval(exerciseTimerRef.current); exerciseTimerRef.current = null; }
    wallDrivenBreathTimingRef.current = null;
    patternBreathRef.current = null;
    if (circleBreathRafRef.current != null) {
      cancelAnimationFrame(circleBreathRafRef.current);
      circleBreathRafRef.current = null;
    }
    if (breathAnimRef.current) { breathAnimRef.current.stop(); breathAnimRef.current = null; }
    if (audioFallbackTimerRef.current) { clearInterval(audioFallbackTimerRef.current); audioFallbackTimerRef.current = null; }
    if (audioFallbackTimeoutRef.current) { clearTimeout(audioFallbackTimeoutRef.current); audioFallbackTimeoutRef.current = null; }
    if (!opts?.preserveAudioFallbackForOsPause) {
      audioFallbackActive.current = false;
    }
    progressAnim.stopAnimation();
  }, []);

  useEffect(() => {
    return () => stopAllTimers();
  }, [stopAllTimers]);

  // Same pause as leaving the app: audio and timers stop, then the existing
  // "Paused" overlay. Used by OS background and the in-lesson pause button.
  const enterOsStylePause = useCallback(() => {
    if (!sessionActive.current || phaseRef.current !== 'playing') return;
    backgroundPauseBeganMsRef.current = Date.now();
    try { player.pause(); } catch { /* noop */ }
    try { ambientPlayer.pause(); } catch { /* noop */ }
    stopAllTimers({ preserveAudioFallbackForOsPause: true });
    setPhase('paused_background');
  }, [player, ambientPlayer, stopAllTimers]);

  // -----------------------------------------------------------------------
  // OS background: pause audio/timers; resume from same position (PRD §8.5).
  // -----------------------------------------------------------------------
  useEffect(() => {
    const handleAppState = (next: AppStateStatus) => {
      if (next !== 'active' && sessionActive.current && phaseRef.current === 'playing') {
        const l = lessonRef.current;
        if (l) {
          trackLessonBackgrounded({
            lesson_id: l.id,
            program_id: l.program_id ?? null,
            phase: phaseRef.current,
            elapsed_seconds: lessonStartedAtMsRef.current
              ? Math.round((Date.now() - lessonStartedAtMsRef.current) / 1000)
              : 0,
          });
        }
        enterOsStylePause();
      }
    };
    const sub = AppState.addEventListener('change', handleAppState);
    return () => sub.remove();
  }, [enterOsStylePause]);

  // -----------------------------------------------------------------------
  // Audio cue bars — each bar independently oscillates scaleY to random
  // targets at random speeds, producing an organic, non-uniform visualiser.
  // -----------------------------------------------------------------------
  const animateBar = useCallback((anim: Animated.Value) => {
    const target = 0.2 + Math.random() * 0.8;
    const duration = 160 + Math.random() * 440;
    Animated.timing(anim, {
      toValue: target,
      duration,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) animateBar(anim);
    });
  }, []);

  useEffect(() => {
    if (phase !== 'playing') return;
    barScales.forEach((s) => animateBar(s));
    return () => { barScales.forEach((s) => s.stopAnimation()); };
  }, [phase, animateBar, barScales]);

  const pulseBars = useCallback(() => {
    barScales.forEach((s) => {
      s.stopAnimation();
      Animated.timing(s, {
        toValue: 1,
        duration: 80,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) animateBar(s);
      });
    });
  }, [barScales, animateBar]);

  // -----------------------------------------------------------------------
  // Complete lesson (reads from refs to avoid stale closures)
  // -----------------------------------------------------------------------
  const completingRef = useRef(false);
  const leavingRef = useRef(false);
  const completionSavedRef = useRef(false);
  const completionFlightRef = useRef<Promise<boolean> | null>(null);
  const celebrationWarmFlightRef = useRef<string | null>(null);
  const celebrationPreviewRef = useRef<{
    lessonId: string;
    localDate: string;
    scores: MacScoreSnapshot;
    deltas: Record<string, { amount: number; reason: string }> | null;
  } | null>(null);
  const doneScoresRef = useRef<MacScoreSnapshot | null>(null);
  const doneDeltasRef = useRef<Record<string, { amount: number }> | null>(null);
  const completedStreakRef = useRef<{ current_streak: number; last_activity_date: string | null } | null>(null);
  const prefetchedActiveDatesRef = useRef<string[] | null>(null);
  /** Server said this completion finished the pack. Set before the save promise resolves. */
  const packFinishedRef = useRef(false);
  // Stable per completion attempt: reused across retries of the same attempt
  // (so the server's idempotency layer actually dedupes), regenerated only
  // after a successful completion. A new lesson screen mount = new ref = new
  // key, so different lessons / days naturally get different keys.
  const idempotencyKeyRef = useRef<string | null>(null);
  const journalSavedRef = useRef(false);

  const applyCelebrationPreview = useCallback((preview: NonNullable<typeof celebrationPreviewRef.current>) => {
    if (completionSavedRef.current || doneScoresRef.current) return;
    doneScoresRef.current = preview.scores;
    doneDeltasRef.current = preview.deltas;
    setDoneScores(preview.scores);
    if (preview.deltas) setDoneDeltas(preview.deltas);
  }, []);

  const completeLesson = useCallback(async () => {
    const currentLesson = lessonRef.current;
    if (!currentLesson || completingRef.current) return;
    const priorPhase = phaseRef.current;
    completingRef.current = true;
    leavingRef.current = false;
    completionSavedRef.current = false;
    completedStreakRef.current = null;
    packFinishedRef.current = false;
    setContinueLocked(false);
    setSubmitting(true);
    setCompletionFailed(false);

    const preview = celebrationPreviewRef.current;
    const today = getDeviceLocalCalendarYmd();
    if (preview && preview.lessonId === currentLesson.id && preview.localDate === today) {
      doneScoresRef.current = preview.scores;
      doneDeltasRef.current = preview.deltas;
      setDoneScores(preview.scores);
      if (preview.deltas) setDoneDeltas(preview.deltas);
    }

    // Trophy, rings, confetti, and Continue paint now. The save runs behind them.
    setPhase('done');
    progressAnim.setValue(1);

    // Track reflection journal outcome if lesson has a reflection prompt
    // (only for the reflection phase; block_journal is tracked in handleBlockJournalContinue)
    if (currentLesson.reflection_prompt && priorPhase === 'reflection') {
      const reflText = journalTextRef.current.trim();
      trackJournalPromptCompleted({
        lesson_id: currentLesson.id,
        prompt_type: 'lesson_reflection',
        answered: reflText.length > 0,
        entry_length: reflText.length,
      });
      if (reflText) {
        trackReflectionSaved({ type: 'lesson_reflection', lesson_id: currentLesson.id });
      }
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `${currentLesson.id}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
    }

    const flight = (async (): Promise<boolean> => {
      const exerciseParts = journalPartsRef.current.filter(Boolean);
      const answer = journalTextRef.current.trim();
      const prompt =
        journalPromptRef.current.trim() ||
        (currentLesson.reflection_prompt?.trim() ?? '');
      const journalTail: string[] = [];
      if (prompt && answer) journalTail.push(`${prompt}\n\n${answer}`);
      else if (answer) journalTail.push(answer);
      else if (prompt && exerciseParts.length === 0) journalTail.push(prompt);
      const parts = [...exerciseParts, ...journalTail].filter(Boolean);

      const journalTask = (async () => {
        // A completion retry (Try again) must not post the same journal twice.
        if (parts.length === 0 || journalSavedRef.current) return;
        const journalBody = { body: parts.join('\n\n---\n\n'), lesson_id: currentLesson.id };
        let journal = await apiFetch('/journal', { method: 'POST', body: journalBody });
        // One retry, only for transient failures (network blip, gateway/5xx,
        // limiter 503/429). Validation/auth/not-found errors won't fix themselves.
        if (journal.error && JOURNAL_RETRYABLE_CODES.has(journal.errorCode ?? '')) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          journal = await apiFetch('/journal', { method: 'POST', body: journalBody });
        }
        // Never block lesson completion on a journal save failure — just surface
        // a non-blocking notice on the completion screen.
        if (journal.error) setJournalSaveFailed(true);
        else {
          journalSavedRef.current = true;
          setJournalSaveFailed(false);
        }
      })();

      const completeTask = apiFetch<{
        progress?: {
          mindfulness_score?: number;
          acceptance_score?: number;
          commitment_score?: number;
          deltas?: Record<string, { amount: number; reason: string }>;
        };
        streak?: {
          current_streak: number;
          last_activity_date: string | null;
        };
        pack_completed?: boolean;
        pack_title?: string | null;
        pack_cover_image?: string | null;
      }>(`/lessons/${currentLesson.id}/complete`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKeyRef.current ?? '' },
      });

      const [, complete] = await Promise.all([journalTask, completeTask]);
      const { data: completeData, error } = complete;

      if (error) {
        completingRef.current = false;
        // Keep idempotencyKeyRef so a retry reuses the same key (server dedupes).
        setSubmitting(false);
        setContinueLocked(false);
        setErrorMsg(error);
        setCompletionFailed(true);
        setPhase('error');
        progressAnim.setValue(0);
        return false;
      }

      idempotencyKeyRef.current = null;
      if (completeData?.progress?.deltas) {
        setPendingGainDeltas(completeData.progress.deltas as any);
      }
      const p = completeData?.progress;
      if (
        typeof p?.mindfulness_score === 'number' &&
        typeof p.acceptance_score === 'number' &&
        typeof p.commitment_score === 'number'
      ) {
        const nextScores: MacScoreSnapshot = {
          mindfulness: p.mindfulness_score,
          acceptance: p.acceptance_score,
          commitment: p.commitment_score,
        };
        const nextDeltas = p.deltas ?? {};
        if (!celebrationMatches(doneScoresRef.current, doneDeltasRef.current, nextScores, nextDeltas)) {
          doneScoresRef.current = nextScores;
          doneDeltasRef.current = nextDeltas;
          setDoneScores(nextScores);
          setDoneDeltas(nextDeltas);
        }
      }
      if (completeData?.streak && typeof completeData.streak.current_streak === 'number') {
        completedStreakRef.current = {
          current_streak: completeData.streak.current_streak,
          last_activity_date: completeData.streak.last_activity_date ?? null,
        };
      }
      if (completeData?.pack_completed && !isRoadRef.current) {
        packFinishedRef.current = true;
        setPackComplete({
          title: completeData.pack_title ?? null,
          coverImage: completeData.pack_cover_image ?? null,
        });
        // Pack finish uses the pack-share popup, not the post-lesson one.
        markPackCompletedForReferral({
          title: completeData.pack_title ?? currentLesson.program_title ?? null,
        });
      } else {
        packFinishedRef.current = false;
        // Lets Home tell a post-lesson return from a plain tab switch, since
        // leaving a lesson is a bare router.back() with no params.
        markLessonCompletedForReferral();
      }
      bustCache('/lessons/next', '/progress', '/streak');
      trackLessonCompleted({
        lesson_id: currentLesson.id,
        program_id: currentLesson.program_id ?? null,
        program_key: currentLesson.program_key ?? null,
        coach_key: currentLesson.coach?.coach_key ?? null,
        lesson_type: currentLesson.lesson_type ?? null,
        program_day: currentLesson.program_day ?? null,
        block_count: currentLesson.content_blocks?.blocks?.length ?? 0,
        session_duration_seconds: lessonStartedAtMsRef.current
          ? Math.round((Date.now() - lessonStartedAtMsRef.current) / 1000)
          : null,
      });
      incrementLessonsCompleted();
      if (isRoadRef.current) {
        // Fire-and-forget, like the journal POST: failure never blocks completion.
        // Refresh the Road after the answers land so the done-card quote is current.
        const roadAnswers = roadAnswersSentRef.current
          ? []
          : Array.from(roadAnswersRef.current.entries())
              .filter(([blockIndex, entry]) => blockIndex >= 0 && blockIndex <= 99 && entry.answer.trim().length > 0)
              .sort((a, b) => a[0] - b[0])
              // The server takes at most 20; keep the last ones so the journal prompt (quoted on the Road) survives.
              .slice(-20)
              .map(([blockIndex, entry]) => ({
                block_index: blockIndex,
                block_type: entry.type.slice(0, 40),
                answer: entry.answer.trim().slice(0, 4000),
              }));
        if (roadAnswers.length > 0) {
          roadAnswersSentRef.current = true;
          void saveRoadAnswers({ lesson_id: currentLesson.id, answers: roadAnswers })
            .catch(() => {})
            .finally(() => {
              // `fresh`: Road Home's own focus refresh may already be in flight from before the answers landed.
              void refreshRoad({ fresh: true });
            });
        } else {
          void refreshRoad();
        }
      }
      completionSavedRef.current = true;
      setSubmitting(false);
      setContinueLocked(false);
      return true;
    })();

    completionFlightRef.current = flight;
    await flight;
  }, []);

  const goHomeAfterPack = useCallback(() => {
    maybeRequestAppStoreReview();
    bustCache('/lessons/next', '/progress', '/streak');
    router.replace('/(tabs)' as any);
  }, [router]);

  // Same leave as a normal lesson (back), except a first pack-finish must
  // land on Home so the suggestion card can show.
  const leaveLessonAfterCelebration = useCallback(() => {
    if (!isRoadRef.current && (packFinishedRef.current || packComplete)) {
      goHomeAfterPack();
      return;
    }
    maybeRequestAppStoreReview();
    router.back();
  }, [packComplete, goHomeAfterPack, router]);

  const showStreakFromSave = useCallback((count: number, activeDates: string[] | null, track: boolean) => {
    setStreakCount(count);
    setStreakActiveDates(activeDates);
    const priorCount = preStreakCountRef.current;
    if (
      track &&
      !streakExtendedFiredRef.current &&
      (priorCount === null || count > priorCount)
    ) {
      streakExtendedFiredRef.current = true;
      trackStreakExtended({
        new_streak_count: count,
        program_day: lessonRef.current?.program_day ?? null,
      });
    }
    setPhase('streak');
  }, []);

  const continueAfterCelebration = useCallback(async () => {
    const localToday = getDeviceLocalCalendarYmd();
    if (preStreakDateRef.current === localToday) {
      leaveLessonAfterCelebration();
      return;
    }
    const fromSave = completedStreakRef.current;
    if (fromSave) {
      const prefetched = prefetchedActiveDatesRef.current;
      const dates = prefetched ? [...new Set([...prefetched, localToday])] : null;
      showStreakFromSave(fromSave.current_streak, dates, true);
      return;
    }
    const { data } = await apiFetch<{ current_streak: number; recent_active_dates?: string[] }>(
      '/streak',
    );
    const newCount = data?.current_streak ?? 1;
    showStreakFromSave(
      newCount,
      Array.isArray(data?.recent_active_dates) ? data.recent_active_dates : null,
      typeof data?.current_streak === 'number',
    );
  }, [leaveLessonAfterCelebration, showStreakFromSave]);

  const continueFromTrophy = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const flight = completionFlightRef.current;
    if (!completionSavedRef.current && flight) {
      setContinueLocked(true);
      const ok = await flight;
      if (!ok || phaseRef.current === 'error') {
        leavingRef.current = false;
        setContinueLocked(false);
        return;
      }
    }
    // Road mode skips every pack-completion flow.
    if (!isRoadRef.current && (packFinishedRef.current || packComplete || isLastLessonOfPack(lessonRef.current))) {
      setPhase('pack_congrats');
      return;
    }
    await continueAfterCelebration();
  }, [packComplete, continueAfterCelebration]);

  const continueFromPackCongrats = useCallback(() => {
    if (!isRoadRef.current && (packFinishedRef.current || packComplete)) {
      setPackRatingVisible(true);
      setPhase('pack_complete');
      return;
    }
    void continueAfterCelebration();
  }, [packComplete, continueAfterCelebration]);

  // -----------------------------------------------------------------------
  // Block-based: progress bar reset between blocks. The bar represents only
  // the current block's progress, so a completed block should visibly reach
  // 100% before the next block starts it back at 0. Resetting uses setValue
  // (not a timing animation) to avoid a janky 1 -> 0 slide. `resettingProgressBarRef`
  // tells the general progress-sync effect (below) to stand down while this
  // sequence is in flight, so it doesn't cancel the "reach 100%" animation.
  // -----------------------------------------------------------------------
  const resettingProgressBarRef = useRef(false);
  const animateBlockCompletionAndReset = useCallback(() => {
    resettingProgressBarRef.current = true;
    Animated.timing(progressAnim, {
      toValue: 1,
      duration: 150,
      useNativeDriver: false,
    }).start(() => {
      progressAnim.setValue(0);
      resettingProgressBarRef.current = false;
    });
  }, [progressAnim]);

  // -----------------------------------------------------------------------
  // Block-based: advance to next block
  // -----------------------------------------------------------------------
  const advanceBlock = useCallback(() => {
    const nextIdx = blockIndexRef.current + 1;
    const currentBlocks = lessonRef.current?.content_blocks?.blocks ?? [];

    // Track the block that just completed
    const completedBlock = currentBlocks[blockIndexRef.current];
    if (completedBlock) {
      trackExerciseBlockCompleted({
        lesson_id: lessonRef.current?.id,
        program_id: lessonRef.current?.program_id ?? null,
        block_index: blockIndexRef.current,
        block_type: completedBlock.type,
        interactive_model: 'interactive_model' in completedBlock ? (completedBlock as any).interactive_model ?? null : null,
        duration_seconds: 'duration_seconds' in completedBlock ? (completedBlock as any).duration_seconds : undefined,
        actual_elapsed_seconds: blockStartedAtMsRef.current
          ? Math.round((Date.now() - blockStartedAtMsRef.current) / 1000)
          : undefined,
      });
    }

    if (nextIdx >= currentBlocks.length) {
      sessionActive.current = false;
      stopAllTimers();
      completeLesson();
      return;
    }
    animateBlockCompletionAndReset();
    blockIndexRef.current = nextIdx;
    setBlockIndex(nextIdx);
    startBlock(nextIdx);
  }, [completeLesson, stopAllTimers, animateBlockCompletionAndReset]);

  // Starts the timed-exercise clock, circle, and haptics. Breathing blocks call
  // this only after the get-ready countdown so the first inhale is not immediate.
  const beginTimedExerciseClock = useCallback((block: TimedExerciseBlock) => {
    breathClockArmedForRef.current = blockIndexRef.current;
    // For box_breathing, extend to the next complete 16s cycle boundary so
    // the session always ends after the hold-post-exhale phase (not mid-breath).
    const effectiveDuration = exerciseEffectiveDurationSeconds(block);

    // Same instant for labels, haptics, and (for coffee/milk/whiskey) the breath circle — all wall-clock.
    const exerciseWallClockStart = Date.now();
    exerciseWallClockStartRef.current = exerciseWallClockStart;

    const model = block.interactive_model;
    const circleCfg = getCircleBreathModelConfig(model);
    const timing = circleCfg?.timing;
    const exerciseUsesWallDriveBreath = Boolean(circleCfg?.wallDrive);
    const isPatternBreathing =
      model === 'breathing' && Array.isArray(block.pattern) && (block.pattern?.length ?? 0) > 0;
    if (isPatternBreathing && block.pattern) {
      breathCircleAnim.setValue(0);
      patternBreathRef.current = block.pattern;
      const pat = block.pattern;
      const pumpPattern = () => {
        if (!patternBreathRef.current) return;
        const w = Date.now() - exerciseWallClockStartRef.current;
        breathCircleAnim.setValue(breathScalarFromPattern(w, pat));
        if (w - lastBreathWallMsUiRef.current >= 32) {
          lastBreathWallMsUiRef.current = w;
          setExerciseWallMs(w);
        }
        if (!patternBreathRef.current) return;
        circleBreathRafRef.current = requestAnimationFrame(pumpPattern);
      };
      circleBreathRafRef.current = requestAnimationFrame(pumpPattern);
    }
    if (timing) {
      breathCircleAnim.setValue(0);
      const [inhaleMs, holdInMs, exhaleMs, holdOutMs] = timing;
      if (exerciseUsesWallDriveBreath) {
        wallDrivenBreathTimingRef.current = [inhaleMs, holdInMs, exhaleMs, holdOutMs];
        const pump = () => {
          const spec = wallDrivenBreathTimingRef.current;
          if (!spec) return;
          const [i0, hi0, e0, ho0] = spec;
          const w = Date.now() - exerciseWallClockStartRef.current;
          breathCircleAnim.setValue(breathAnimScalarFromWallMs(w, i0, hi0, e0, ho0));
          if (w - lastBreathWallMsUiRef.current >= 32) {
            lastBreathWallMsUiRef.current = w;
            setExerciseWallMs(w);
          }
          if (!wallDrivenBreathTimingRef.current) return;
          circleBreathRafRef.current = requestAnimationFrame(pump);
        };
        circleBreathRafRef.current = requestAnimationFrame(pump);
      } else {
        const parts: Animated.CompositeAnimation[] = [
          Animated.timing(breathCircleAnim, { toValue: 1, duration: inhaleMs, useNativeDriver: true }),
        ];
        if (holdInMs > 0) parts.push(Animated.delay(holdInMs));
        parts.push(Animated.timing(breathCircleAnim, { toValue: 0, duration: exhaleMs, useNativeDriver: true }));
        if (holdOutMs > 0) parts.push(Animated.delay(holdOutMs));
        breathAnimRef.current = Animated.loop(Animated.sequence(parts));
        breathAnimRef.current.start();
      }
    }

    exerciseTimerRef.current = setInterval(() => {
      const now = Date.now();
      const wallMs = now - exerciseWallClockStartRef.current;
      const secs = Math.floor(wallMs / 1000);
      setExerciseElapsed(secs);
      if (!exerciseUsesWallDriveBreath && !isPatternBreathing) {
        setExerciseWallMs(wallMs);
      }

      // --- Haptics: flexible breathing (pattern[]) per-phase transitions ---
      if (isPatternBreathing && block.pattern) {
        const info = breathingPhaseAtMs(wallMs, block.pattern, block.rep_count ?? 1);
        if (info.globalPhaseIndex !== lastPatternPhaseRef.current) {
          lastPatternPhaseRef.current = info.globalPhaseIndex;
          if (info.phase?.haptic) fireHaptic(info.phase.haptic);
        }
      }

      // --- Haptics: box_breathing phase transitions (step-level) ---
      if (block.interactive_model === 'box_breathing') {
        const phaseIdx = Math.floor((secs % 16) / 4);
        if (phaseIdx !== lastBoxPhaseRef.current) {
          lastBoxPhaseRef.current = phaseIdx;
          const step = block.steps[phaseIdx];
          if (step?.haptic) fireHaptic(step.haptic);
        }
      }

      // --- Haptics: repeating pattern (coffee / milk / whiskey breath) ---
      if (block.haptic_pattern && secs !== lastHapticSecRef.current) {
        const { cycle_seconds, cues } = block.haptic_pattern;
        const cyclePos = secs % cycle_seconds;
        for (const cue of cues) {
          if (Math.floor(cue.at_offset_seconds) === cyclePos) {
            lastHapticSecRef.current = secs;
            fireHaptic(cue.intensity);
            break;
          }
        }
      }

      // --- Step advancement (non-box-breathing) + step-level haptics ---
      if (block.interactive_model !== 'box_breathing' && !isPatternBreathing) {
        let cumulative = 0;
        for (let i = 0; i < block.steps.length; i++) {
          const prevCumulative = cumulative;
          cumulative += block.steps[i].duration_seconds;
          if (secs >= prevCumulative && secs < cumulative) {
            const target = block.steps[i].text;
            if (target !== lastCueRef.current) {
              lastCueRef.current = target;
              exerciseStepIndexRef.current = i;
              setExerciseStepIndex(i);
              // Step-level haptic (body_scan uses this; coffee/milk/whiskey use haptic_pattern)
              if (block.steps[i].haptic) fireHaptic(block.steps[i].haptic!);
              pulseBars();
              Animated.parallel([
                Animated.timing(textFade, { toValue: 0, duration: 120, useNativeDriver: true }),
                Animated.timing(cardScale, { toValue: 0.96, duration: 120, useNativeDriver: true }),
              ]).start(() => {
                setOnScreenText(target);
                Animated.parallel([
                  Animated.timing(textFade, { toValue: 1, duration: 280, useNativeDriver: true }),
                  Animated.spring(cardScale, { toValue: 1, friction: 6, tension: 100, useNativeDriver: true }),
                ]).start();
              });
            }
            break;
          }
        }
      }

      // --- Box breathing visual cues — cycle every 10 s ---
      if ((block.interactive_model === 'box_breathing' || isPatternBreathing) && block.visual_cues?.length) {
        const cueIdx = Math.min(Math.floor(secs / 10), block.visual_cues.length - 1);
        if (cueIdx !== lastBoxCueSecRef.current) {
          lastBoxCueSecRef.current = cueIdx;
          setBoxCueIndex(cueIdx);
          boxCueFade.setValue(0);
          Animated.timing(boxCueFade, { toValue: 1, duration: 600, useNativeDriver: true }).start();
        }
      }

      // Box breathing: only stop at the end of a complete 16s cycle so the
      // session always concludes after the hold-post-exhale (never mid-breath).
      const done = block.interactive_model === 'box_breathing'
        ? secs >= effectiveDuration
        : secs >= block.duration_seconds;

      if (done) {
        if (exerciseTimerRef.current) { clearInterval(exerciseTimerRef.current); exerciseTimerRef.current = null; }
        wallDrivenBreathTimingRef.current = null;
        patternBreathRef.current = null;
        if (circleBreathRafRef.current != null) {
          cancelAnimationFrame(circleBreathRafRef.current);
          circleBreathRafRef.current = null;
        }
        if (breathAnimRef.current) { breathAnimRef.current.stop(); breathAnimRef.current = null; }
        try { ambientPlayer.pause(); } catch { /* noop */ }
        advanceBlock();
      }
    }, 250);
  }, [ambientPlayer, advanceBlock, textFade, cardScale, breathCircleAnim, boxCueFade, pulseBars]);

  const beginTimedExerciseClockRef = useRef(beginTimedExerciseClock);
  beginTimedExerciseClockRef.current = beginTimedExerciseClock;

  // -----------------------------------------------------------------------
  // Block-based: start a specific block
  // -----------------------------------------------------------------------
  const startBlock = useCallback((idx: number) => {
    const currentBlocks = lessonRef.current?.content_blocks?.blocks ?? [];
    const block = currentBlocks[idx];
    if (!block) return;

    if (!isBreathingExerciseBlock(block)) {
      breathPrepActiveRef.current = false;
      setBreathPrep(null);
    }

    blockStartedAtMsRef.current = Date.now();
    trackExerciseBlockStarted({
      lesson_id: lessonRef.current?.id,
      program_id: lessonRef.current?.program_id ?? null,
      block_index: idx,
      block_type: block.type,
      interactive_model: 'interactive_model' in block ? (block as any).interactive_model ?? null : null,
      duration_seconds: 'duration_seconds' in block ? (block as any).duration_seconds : undefined,
    });

    if (block.type === 'voiceover') {
      audioFileIndexRef.current = 0;
      cumulativeOffsetRef.current = 0;
      setAudioFileIndex(0);
      setCurrentAudioUrl(block.audio_files[0] ?? null);
      voiceoverStartPending.current = true;
      // Reset text and cue tracking — timed-text effect handles fade-in on first cue
      lastCueRef.current = '';
      highestCueIndexRef.current = -1;
      displayedCueRef.current = '';
      spokenWordCountRef.current = 0;
      textFade.setValue(0);
      setOnScreenText('');
      setCaptionWords(null);
      setSpokenWordCount(0);
      // Reset audio fallback state
      audioFallbackActive.current = false;
      if (audioFallbackTimerRef.current) { clearInterval(audioFallbackTimerRef.current); audioFallbackTimerRef.current = null; }
      if (audioFallbackTimeoutRef.current) { clearTimeout(audioFallbackTimeoutRef.current); audioFallbackTimeoutRef.current = null; }
      setAudioFallbackElapsed(0);
      // Start fallback timeout: if audio hasn't loaded in time, drive voiceover via timer.
      // If load completes after this, the isLoaded effect recovers (starts real playback).
      audioFallbackTimeoutRef.current = setTimeout(() => {
        if (!voiceoverStartPending.current) return;
        voiceoverStartPending.current = false;
        audioFallbackActive.current = true;
        audioFallbackStartRef.current = Date.now();
        audioFallbackTimerRef.current = setInterval(() => {
          const el = (Date.now() - audioFallbackStartRef.current) / 1000;
          setAudioFallbackElapsed(el);
        }, 100);
      }, 2500);
    } else if (block.type === 'timed_exercise') {
      wallDrivenBreathTimingRef.current = null;
      patternBreathRef.current = null;
      if (circleBreathRafRef.current != null) {
        cancelAnimationFrame(circleBreathRafRef.current);
        circleBreathRafRef.current = null;
      }
      if (breathAnimRef.current) {
        breathAnimRef.current.stop();
        breathAnimRef.current = null;
      }
      setExerciseElapsed(0);
      setExerciseWallMs(0);
      lastBreathWallMsUiRef.current = -1;
      setExerciseStepIndex(0);
      exerciseStepIndexRef.current = 0;
      lastCueRef.current = '';
      textFade.setValue(0);
      cardScale.setValue(1);
      setOnScreenText('');
      // Reset haptic + visual cue tracking
      lastHapticSecRef.current = -1;
      lastBoxPhaseRef.current = -1;
      lastPatternPhaseRef.current = -1;
      lastBoxCueSecRef.current = -1;
      setBoxCueIndex(0);
      boxCueFade.setValue(0);
      // If ambient is already playing (continuous from tap_through_text), leave it.
      // Otherwise seek to 0 and start (e.g. when exercise is the first block).
      try {
        if (!ambientPlayer.playing) {
          ambientPlayer.seekTo(0).then(() => ambientPlayer.play()).catch(() => {});
        }
      } catch { /* noop */ }

      // ── User-paced text-step exercise: no timer, tap to advance ──────────
      if (isTextStepExercise(block)) {
        exerciseStepSlideX.setValue(0);
        const firstStep = block.steps[0];
        if (firstStep) {
          lastCueRef.current = firstStep.text;
          setOnScreenText(firstStep.text);
          if (firstStep.haptic) fireHaptic(firstStep.haptic);
          Animated.timing(textFade, { toValue: 1, duration: 350, useNativeDriver: true }).start();
        }
        return;
      }

      if (isBreathingExerciseBlock(block)) {
        breathClockArmedForRef.current = null;
        breathPrepEpochRef.current += 1;
        breathPrepActiveRef.current = true;
        setBreathPrep({ count: BREATH_PREP_SECONDS, epoch: breathPrepEpochRef.current });
        return;
      }

      beginTimedExerciseClock(block);
    } else if (block.type === 'flash_cards') {
      setFlashCardIndex(0);
      setFlashCardFlipped(false);
      flipAnim.setValue(0);
      setBaselineFlashScore(null);
      setCurrentAudioUrl(null);
      try { ambientPlayer.seekTo(0).then(() => ambientPlayer.play()).catch(() => {}); } catch { /* noop */ }
    } else if (block.type === 'tap_through_text') {
      tapThroughIndexRef.current = 0;
      setTapThroughIndex(0);
      tapThroughSlideX.setValue(0);
      setCurrentAudioUrl(null);
      textFade.setValue(0);
      Animated.timing(textFade, { toValue: 1, duration: 350, useNativeDriver: true }).start();
      if (block.ambient_audio) {
        try { ambientPlayer.seekTo(0).then(() => ambientPlayer.play()).catch(() => {}); } catch { /* noop */ }
      }
    } else if (block.type === 'journal_prompt') {
      journalPromptRef.current = block.prompt;
      setCurrentAudioUrl(null);
      setOnScreenText(block.prompt);
      const accumulated = journalPartsRef.current.join('\n\n---\n\n').trim();
      setJournalExerciseContext(accumulated);
      setPhase('block_journal');
    } else if (
      block.type === 'prompt_cards' ||
      block.type === 'bubble_sort' ||
      block.type === 'two_column_sort' ||
      block.type === 'list_builder' ||
      block.type === 'countdown_timer' ||
      block.type === 'physiological_sigh' ||
      block.type === 'multi_field_entry' ||
      block.type === 'multi_select' ||
      block.type === 'examples_with_entry' ||
      block.type === 'anchor_entry'
    ) {
      setCurrentAudioUrl(null);
      if (block.type === 'prompt_cards') setPromptCardsIndex(0);
      if (block.type !== 'physiological_sigh') {
        try {
          if (!ambientPlayer.playing) {
            ambientPlayer.seekTo(0).then(() => ambientPlayer.play()).catch(() => {});
          }
        } catch { /* noop */ }
      } else {
        breathClockArmedForRef.current = null;
        breathPrepEpochRef.current += 1;
        breathPrepActiveRef.current = true;
        setBreathPrep({ count: BREATH_PREP_SECONDS, epoch: breathPrepEpochRef.current });
      }
    } else {
      advanceBlock();
    }
  }, [player, ambientPlayer, advanceBlock, textFade, pulseBars, beginTimedExerciseClock]);

  // 3-2-1 before breathing exercises. Pauses with the lesson; the breath clock
  // starts only when the count finishes.
  useEffect(() => {
    if (!breathPrep || phase !== 'playing') return;
    const epoch = breathPrep.epoch;
    const count = breathPrep.count;
    fireHaptic('light');
    const t = setTimeout(() => {
      if (!sessionActive.current || phaseRef.current !== 'playing') return;
      if (breathPrepEpochRef.current !== epoch) return;
      if (count <= 1) {
        breathPrepActiveRef.current = false;
        breathClockArmedForRef.current = blockIndexRef.current;
        setBreathPrep(null);
        const blocksNow = lessonRef.current?.content_blocks?.blocks ?? [];
        const live = blocksNow[blockIndexRef.current];
        if (live?.type === 'timed_exercise' && isBreathingExerciseBlock(live)) {
          beginTimedExerciseClockRef.current(live);
        }
      } else {
        setBreathPrep({ count: count - 1, epoch });
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [breathPrep, phase]);

  // -----------------------------------------------------------------------
  // Audio: auto-play when loaded (and recover if slow load started fallback)
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (phase !== 'playing' || !hasBlocks) return;
    if (!audioStatus.isLoaded) return;

    const currentBlocks = lessonRef.current?.content_blocks?.blocks ?? [];
    const block = currentBlocks[blockIndexRef.current];
    if (!block || block.type !== 'voiceover') return;

    const pending = voiceoverStartPending.current;
    const fallback = audioFallbackActive.current;
    if (!pending && !fallback) return;

    if (audioFallbackTimeoutRef.current) {
      clearTimeout(audioFallbackTimeoutRef.current);
      audioFallbackTimeoutRef.current = null;
    }

    let seekPos = 0;
    if (fallback) {
      if (audioFallbackTimerRef.current) {
        clearInterval(audioFallbackTimerRef.current);
        audioFallbackTimerRef.current = null;
      }
      audioFallbackActive.current = false;
      const dur = audioStatus.duration;
      const eps = 0.05;
      const fbEl = audioFallbackElapsed;
      if (audioFileIndexRef.current === 0 && dur > 0) {
        seekPos = Math.min(Math.max(0, fbEl), Math.max(0, dur - eps));
      }
      setAudioFallbackElapsed(0);
    }

    voiceoverStartPending.current = false;

    void player.seekTo(seekPos).then(() => { player.play(); });
  }, [phase, hasBlocks, audioStatus.isLoaded, audioStatus.duration, audioFallbackElapsed, player]);

  // -----------------------------------------------------------------------
  // Audio finished: advance to next file or next block
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (phase !== 'playing' || !audioStatus.didJustFinish) return;

    if (hasBlocks) {
      const currentBlocks = lessonRef.current?.content_blocks?.blocks ?? [];
      const block = currentBlocks[blockIndexRef.current];
      if (!block || block.type !== 'voiceover') return;

      const nextFileIdx = audioFileIndexRef.current + 1;
      if (nextFileIdx < block.audio_files.length) {
        cumulativeOffsetRef.current += audioStatus.duration;
        audioFileIndexRef.current = nextFileIdx;
        setAudioFileIndex(nextFileIdx);
        setCurrentAudioUrl(block.audio_files[nextFileIdx]);
        voiceoverStartPending.current = true;
      } else {
        advanceBlock();
      }
    } else {
      finishLegacyPlayback();
    }
  }, [phase, audioStatus.didJustFinish, hasBlocks, advanceBlock]);

  // -----------------------------------------------------------------------
  // Block voiceover: update timed text based on playback position.
  // Guards:
  //  1. !audioStatus.isLoaded — skip during file-switch loading gap (prevents
  //     currentTime reset from causing backward cue regression).
  //  2. highestCueIndexRef — only allow forward cue progression; never regress
  //     to an earlier cue even if absoluteTime briefly dips during file switch.
  //  3. pulseBars() on each new cue — makes bars react to speech transitions.
  //  4. audioFallbackActive — when audio files are missing, elapsed time from
  //     fallback timer drives text cues instead of audio playback position.
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (phase !== 'playing' || !hasBlocks) return;
    const isFallback = audioFallbackActive.current;
    if (!isFallback && !audioStatus.isLoaded) return;
    // Guard: skip while a new voiceover block is still loading. Without this,
    // the stale currentTime from the previous block fires with cumulativeOffset
    // already reset to 0, landing mid-way into the new block's cue list and
    // locking highestCueIndexRef too high — freezing captions for ~90s.
    if (!isFallback && voiceoverStartPending.current) return;
    const currentBlocks = lessonRef.current?.content_blocks?.blocks ?? [];
    const block = currentBlocks[blockIndexRef.current];
    if (!block || block.type !== 'voiceover') return;

    const absoluteTime = isFallback
      ? audioFallbackElapsed
      : cumulativeOffsetRef.current + audioStatus.currentTime;
    const cues = block.timed_text;

    let activeCueIdx = 0;
    for (let i = cues.length - 1; i >= 0; i--) {
      if (absoluteTime >= cues[i].start_s) {
        activeCueIdx = i;
        break;
      }
    }

    // Never go backward — protects against currentTime reset at file boundaries
    if (activeCueIdx < highestCueIndexRef.current) return;
    highestCueIndexRef.current = activeCueIdx;

    const cue = cues[activeCueIdx];
    const activeCue = cue?.text ?? '';
    const words = cue?.words?.length ? cue.words : null;
    const countSpoken = (list: TimedTextWord[] | null) => {
      if (!list) return 0;
      let count = 0;
      for (let i = 0; i < list.length; i++) {
        if (absoluteTime >= list[i].start_s) count = i + 1;
        else break;
      }
      return count;
    };
    if (activeCue !== lastCueRef.current) {
      lastCueRef.current = activeCue;
      const countNow = countSpoken(words);
      pulseBars();
      Animated.timing(textFade, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => {
        displayedCueRef.current = activeCue;
        spokenWordCountRef.current = countNow;
        setOnScreenText(activeCue);
        setCaptionWords(words);
        setSpokenWordCount(countNow);
        Animated.timing(textFade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      });
    } else if (displayedCueRef.current === activeCue && words) {
      const count = countSpoken(words);
      if (count > spokenWordCountRef.current) {
        spokenWordCountRef.current = count;
        setSpokenWordCount(count);
      }
    }
  }, [phase, hasBlocks, audioStatus.currentTime, audioStatus.isLoaded, audioFallbackElapsed, textFade, pulseBars]);

  // -----------------------------------------------------------------------
  // Audio fallback: advance block when timer reaches total_audio_seconds
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (phase !== 'playing' || !audioFallbackActive.current) return;
    const currentBlocks = lessonRef.current?.content_blocks?.blocks ?? [];
    const block = currentBlocks[blockIndexRef.current];
    if (!block || block.type !== 'voiceover') return;
    if (audioFallbackElapsed >= block.total_audio_seconds) {
      if (audioFallbackTimerRef.current) { clearInterval(audioFallbackTimerRef.current); audioFallbackTimerRef.current = null; }
      audioFallbackActive.current = false;
      advanceBlock();
    }
  }, [phase, audioFallbackElapsed, advanceBlock]);

  // -----------------------------------------------------------------------
  // Start lesson
  // -----------------------------------------------------------------------
  const startLesson = () => {
    if (!lesson) return;
    trackLessonStarted({
      lesson_id: lesson.id,
      program_id: lesson.program_id ?? null,
      program_key: lesson.program_key ?? null,
      coach_key: lesson.coach?.coach_key ?? null,
      lesson_type: lesson.lesson_type ?? null,
      program_day: lesson.program_day ?? null,
      time_of_day_hour: getTimeOfDayHour(),
    });
    lessonStartedAtMsRef.current = Date.now();
    sessionActive.current = true;
    setElapsed(0);
    setPhase('playing');

    if (hasBlocks) {
      lessonProgressStartMsRef.current = Date.now();
      blockIndexRef.current = 0;
      setBlockIndex(0);
      setBaselineFlashScore(null);
      void setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'doNotMix',
        allowsRecording: false,
        shouldPlayInBackground: false,
      });
      startBlock(0);
      return;
    }

    // Legacy flat mode
    if (lesson.voiceover_url) {
      voiceoverStartPending.current = true;
      void setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'doNotMix',
        allowsRecording: false,
        shouldPlayInBackground: false,
      });
      return;
    }

    legacyFlatTimerAnchorMsRef.current = Date.now();
    timerRef.current = setInterval(() => {
      const anchor = legacyFlatTimerAnchorMsRef.current;
      if (anchor == null) return;
      const secs = Math.floor((Date.now() - anchor) / 1000);
      setElapsed(secs);
      if (secs >= lesson.duration_seconds) finishLegacyPlayback();
    }, 250);
  };

  // -----------------------------------------------------------------------
  // Legacy finish
  // -----------------------------------------------------------------------
  const finishLegacyPlayback = useCallback(() => {
    sessionActive.current = false;
    backgroundPauseBeganMsRef.current = null;
    voiceoverStartPending.current = false;
    stopAllTimers();
    try { player.pause(); } catch { /* noop */ }
    if (lessonRef.current?.reflection_prompt) {
      setPhase('reflection');
    } else {
      completeLesson();
    }
  }, [player, stopAllTimers, completeLesson]);

  // -----------------------------------------------------------------------
  // Handle block journal submit
  // -----------------------------------------------------------------------
  const handleBlockJournalContinue = useCallback(() => {
    sessionActive.current = false;
    stopAllTimers();
    const text = journalTextRef.current.trim();
    if (text && isRoadRef.current) {
      const journalBlockIndex = blockIndexRef.current;
      roadAnswersRef.current.set(journalBlockIndex, {
        type: lessonRef.current?.content_blocks?.blocks?.[journalBlockIndex]?.type ?? 'journal_prompt',
        answer: text,
      });
    }
    if (text) {
      trackReflectionSaved({ type: 'lesson_reflection', lesson_id: lessonRef.current?.id });
    }
    trackJournalPromptCompleted({
      lesson_id: lessonRef.current?.id,
      prompt_type: 'block_journal',
      answered: text.length > 0,
      entry_length: text.length,
    });
    completeLesson();
  }, [completeLesson, stopAllTimers]);

  // -----------------------------------------------------------------------
  // Resume after OS background pause (timers + breath drivers only; state kept)
  // -----------------------------------------------------------------------
  const resumeFromOsBackgroundPause = useCallback(() => {
    if (phaseRef.current !== 'paused_background') return;
    const began = backgroundPauseBeganMsRef.current;
    if (began == null) return;
    const pauseMs = Date.now() - began;
    backgroundPauseBeganMsRef.current = null;

    exerciseWallClockStartRef.current += pauseMs;
    audioFallbackStartRef.current += pauseMs;
    if (lessonProgressStartMsRef.current != null) {
      lessonProgressStartMsRef.current += pauseMs;
    }
    if (legacyFlatTimerAnchorMsRef.current != null) {
      legacyFlatTimerAnchorMsRef.current += pauseMs;
    }

    setPhase('playing');

    const l = lessonRef.current;
    const hasB = Boolean(l?.content_blocks?.blocks?.length);
    if (!hasB) {
      try { void player.play(); } catch { /* noop */ }
      if (l && !l.voiceover_url && legacyFlatTimerAnchorMsRef.current != null) {
        timerRef.current = setInterval(() => {
          const anchor = legacyFlatTimerAnchorMsRef.current;
          if (anchor == null) return;
          const secs = Math.floor((Date.now() - anchor) / 1000);
          setElapsed(secs);
          if (secs >= l.duration_seconds) finishLegacyPlayback();
        }, 250);
      }
      return;
    }

    const blocks = l!.content_blocks!.blocks!;
    const block = blocks[blockIndexRef.current];
    if (!block) return;

    if (block.type === 'voiceover') {
      if (audioFallbackActive.current) {
        audioFallbackTimerRef.current = setInterval(() => {
          const el = (Date.now() - audioFallbackStartRef.current) / 1000;
          setAudioFallbackElapsed(el);
        }, 100);
      } else {
        try { void player.play(); } catch { /* noop */ }
      }
      return;
    }

    if (block.type === 'timed_exercise') {
      try {
        if (!ambientPlayer.playing) void ambientPlayer.play();
      } catch { /* noop */ }

      // Get-ready countdown has not started the breath clock yet.
      if (isTextStepExercise(block) || breathPrepActiveRef.current) {
        return;
      }

      const effectiveDuration = exerciseEffectiveDurationSeconds(block);
      const model = block.interactive_model;
      const circleCfg = getCircleBreathModelConfig(model);
      const timing = circleCfg?.timing;
      const exerciseUsesWallDriveBreath = Boolean(circleCfg?.wallDrive);
      const isPatternBreathing =
        model === 'breathing' && Array.isArray(block.pattern) && (block.pattern?.length ?? 0) > 0;
      if (isPatternBreathing && block.pattern) {
        breathCircleAnim.setValue(0);
        patternBreathRef.current = block.pattern;
        const pat = block.pattern;
        const pumpPattern = () => {
          if (!patternBreathRef.current) return;
          const w = Date.now() - exerciseWallClockStartRef.current;
          breathCircleAnim.setValue(breathScalarFromPattern(w, pat));
          if (w - lastBreathWallMsUiRef.current >= 32) {
            lastBreathWallMsUiRef.current = w;
            setExerciseWallMs(w);
          }
          if (!patternBreathRef.current) return;
          circleBreathRafRef.current = requestAnimationFrame(pumpPattern);
        };
        circleBreathRafRef.current = requestAnimationFrame(pumpPattern);
      }

      if (timing) {
        const [inhaleMs, holdInMs, exhaleMs, holdOutMs] = timing;
        if (exerciseUsesWallDriveBreath) {
          wallDrivenBreathTimingRef.current = [inhaleMs, holdInMs, exhaleMs, holdOutMs];
          const pump = () => {
            const spec = wallDrivenBreathTimingRef.current;
            if (!spec) return;
            const [i0, hi0, e0, ho0] = spec;
            const w = Date.now() - exerciseWallClockStartRef.current;
            breathCircleAnim.setValue(breathAnimScalarFromWallMs(w, i0, hi0, e0, ho0));
            if (w - lastBreathWallMsUiRef.current >= 32) {
              lastBreathWallMsUiRef.current = w;
              setExerciseWallMs(w);
            }
            if (!wallDrivenBreathTimingRef.current) return;
            circleBreathRafRef.current = requestAnimationFrame(pump);
          };
          circleBreathRafRef.current = requestAnimationFrame(pump);
        } else {
          const parts: Animated.CompositeAnimation[] = [
            Animated.timing(breathCircleAnim, { toValue: 1, duration: inhaleMs, useNativeDriver: true }),
          ];
          if (holdInMs > 0) parts.push(Animated.delay(holdInMs));
          parts.push(Animated.timing(breathCircleAnim, { toValue: 0, duration: exhaleMs, useNativeDriver: true }));
          if (holdOutMs > 0) parts.push(Animated.delay(holdOutMs));
          breathAnimRef.current = Animated.loop(Animated.sequence(parts));
          breathAnimRef.current.start();
        }
      }

      exerciseTimerRef.current = setInterval(() => {
        const now = Date.now();
        const wallMs = now - exerciseWallClockStartRef.current;
        const secs = Math.floor(wallMs / 1000);
        setExerciseElapsed(secs);
        if (!exerciseUsesWallDriveBreath && !isPatternBreathing) {
          setExerciseWallMs(wallMs);
        }

        // --- Haptics: flexible breathing (pattern[]) per-phase transitions ---
        if (isPatternBreathing && block.pattern) {
          const info = breathingPhaseAtMs(wallMs, block.pattern, block.rep_count ?? 1);
          if (info.globalPhaseIndex !== lastPatternPhaseRef.current) {
            lastPatternPhaseRef.current = info.globalPhaseIndex;
            if (info.phase?.haptic) fireHaptic(info.phase.haptic);
          }
        }

        if (block.interactive_model === 'box_breathing') {
          const phaseIdx = Math.floor((secs % 16) / 4);
          if (phaseIdx !== lastBoxPhaseRef.current) {
            lastBoxPhaseRef.current = phaseIdx;
            const step = block.steps[phaseIdx];
            if (step?.haptic) fireHaptic(step.haptic);
          }
        }

        if (block.haptic_pattern && secs !== lastHapticSecRef.current) {
          const { cycle_seconds, cues } = block.haptic_pattern;
          const cyclePos = secs % cycle_seconds;
          for (const cue of cues) {
            if (Math.floor(cue.at_offset_seconds) === cyclePos) {
              lastHapticSecRef.current = secs;
              fireHaptic(cue.intensity);
              break;
            }
          }
        }

        if (block.interactive_model !== 'box_breathing' && !isPatternBreathing) {
          let cumulative = 0;
          for (let i = 0; i < block.steps.length; i++) {
            const prevCumulative = cumulative;
            cumulative += block.steps[i].duration_seconds;
            if (secs >= prevCumulative && secs < cumulative) {
              const target = block.steps[i].text;
              if (target !== lastCueRef.current) {
                lastCueRef.current = target;
                exerciseStepIndexRef.current = i;
                setExerciseStepIndex(i);
                if (block.steps[i].haptic) fireHaptic(block.steps[i].haptic!);
                pulseBars();
                Animated.parallel([
                  Animated.timing(textFade, { toValue: 0, duration: 120, useNativeDriver: true }),
                  Animated.timing(cardScale, { toValue: 0.96, duration: 120, useNativeDriver: true }),
                ]).start(() => {
                  setOnScreenText(target);
                  Animated.parallel([
                    Animated.timing(textFade, { toValue: 1, duration: 280, useNativeDriver: true }),
                    Animated.spring(cardScale, { toValue: 1, friction: 6, tension: 100, useNativeDriver: true }),
                  ]).start();
                });
              }
              break;
            }
          }
        }

        if ((block.interactive_model === 'box_breathing' || isPatternBreathing) && block.visual_cues?.length) {
          const cueIdx = Math.min(Math.floor(secs / 10), block.visual_cues.length - 1);
          if (cueIdx !== lastBoxCueSecRef.current) {
            lastBoxCueSecRef.current = cueIdx;
            setBoxCueIndex(cueIdx);
            boxCueFade.setValue(0);
            Animated.timing(boxCueFade, { toValue: 1, duration: 600, useNativeDriver: true }).start();
          }
        }

        const done = block.interactive_model === 'box_breathing'
          ? secs >= effectiveDuration
          : secs >= block.duration_seconds;

        if (done) {
          if (exerciseTimerRef.current) { clearInterval(exerciseTimerRef.current); exerciseTimerRef.current = null; }
          wallDrivenBreathTimingRef.current = null;
          patternBreathRef.current = null;
          if (circleBreathRafRef.current != null) {
            cancelAnimationFrame(circleBreathRafRef.current);
            circleBreathRafRef.current = null;
          }
          if (breathAnimRef.current) { breathAnimRef.current.stop(); breathAnimRef.current = null; }
          try { ambientPlayer.pause(); } catch { /* noop */ }
          advanceBlock();
        }
      }, 250);
      return;
    }

    try {
      if (!ambientPlayer.playing) void ambientPlayer.play();
    } catch { /* noop */ }
  }, [advanceBlock, player, ambientPlayer, pulseBars, textFade, cardScale, breathCircleAnim, boxCueFade, finishLegacyPlayback]);

  const endPlaybackSession = useCallback(() => {
    backgroundPauseBeganMsRef.current = null;
    sessionActive.current = false;
    breathPrepActiveRef.current = false;
    breathClockArmedForRef.current = null;
    setBreathPrep(null);
    voiceoverStartPending.current = false;
    stopAllTimers();
    try { player.pause(); } catch { /* noop */ }
    try { ambientPlayer.pause(); } catch { /* noop */ }
  }, [stopAllTimers, player, ambientPlayer]);

  const exitFromPausedOsOverlay = useCallback(() => {
    if (phaseRef.current !== 'paused_background') return;
    const l = lessonRef.current;
    if (l) {
      trackLessonAbandoned({
        lesson_id: l.id,
        program_id: l.program_id ?? null,
        program_key: l.program_key ?? null,
        program_day: l.program_day ?? null,
        coach_key: l.coach?.coach_key ?? null,
        lesson_type: l.lesson_type ?? null,
        block_index: blockIndexRef.current,
        block_type: l.content_blocks?.blocks?.[blockIndexRef.current]?.type ?? null,
        elapsed_seconds: lessonStartedAtMsRef.current
          ? Math.round((Date.now() - lessonStartedAtMsRef.current) / 1000)
          : 0,
        exit_reason: 'os_background_exit',
      });
    }
    endPlaybackSession();
    router.back();
  }, [endPlaybackSession, router]);

  /** Library-only: leave during active playback without posting /complete (no progress, no Past WOD side effects). */
  const exitLibraryInPlayer = useCallback(() => {
    const l = lessonRef.current;
    if (l) {
      trackLessonAbandoned({
        lesson_id: l.id,
        program_id: l.program_id ?? null,
        program_key: l.program_key ?? null,
        program_day: l.program_day ?? null,
        coach_key: l.coach?.coach_key ?? null,
        lesson_type: l.lesson_type ?? null,
        block_index: blockIndexRef.current,
        block_type: l.content_blocks?.blocks?.[blockIndexRef.current]?.type ?? null,
        elapsed_seconds: lessonStartedAtMsRef.current
          ? Math.round((Date.now() - lessonStartedAtMsRef.current) / 1000)
          : 0,
        exit_reason: 'back_button',
      });
    }
    endPlaybackSession();
    router.back();
  }, [endPlaybackSession, router]);

  // -----------------------------------------------------------------------
  // Restart from ready screen (user explicitly restarts prep)
  // -----------------------------------------------------------------------
  const handleRestart = () => {
    backgroundPauseBeganMsRef.current = null;
    breathPrepActiveRef.current = false;
    breathClockArmedForRef.current = null;
    setBreathPrep(null);
    legacyFlatTimerAnchorMsRef.current = null;
    voiceoverStartPending.current = false;
    audioFallbackActive.current = false;
    wallDrivenBreathTimingRef.current = null;
    patternBreathRef.current = null;
    if (circleBreathRafRef.current != null) {
      cancelAnimationFrame(circleBreathRafRef.current);
      circleBreathRafRef.current = null;
    }
    if (audioFallbackTimerRef.current) { clearInterval(audioFallbackTimerRef.current); audioFallbackTimerRef.current = null; }
    if (audioFallbackTimeoutRef.current) { clearTimeout(audioFallbackTimeoutRef.current); audioFallbackTimeoutRef.current = null; }
    setAudioFallbackElapsed(0);
    textFade.stopAnimation();
    textFade.setValue(0);
    cardScale.stopAnimation();
    cardScale.setValue(1);
    try { player.pause(); void player.seekTo(0); } catch { /* noop */ }
    try { ambientPlayer.pause(); void ambientPlayer.seekTo(0); } catch { /* noop */ }
    setPhase('ready');
    progressAnim.setValue(0);
    lessonProgressStartMsRef.current = null;
    setElapsed(0);
    setBlockIndex(0);
    setAudioFileIndex(0);
    setCurrentAudioUrl(null);
    setOnScreenText('');
    setExerciseElapsed(0);
    setExerciseWallMs(0);
    setExerciseStepIndex(0);
    exerciseStepIndexRef.current = 0;
    exerciseStepSlideX.setValue(0);
    setPromptCardsIndex(0);
    setFlashCardIndex(0);
    setFlashCardFlipped(false);
    flipAnim.setValue(0);
    setBaselineFlashScore(null);
    tapThroughIndexRef.current = 0;
    setTapThroughIndex(0);
    tapThroughSlideX.setValue(0);
    setJournalText('');
    setJournalExerciseContext('');
    journalPromptRef.current = '';
    journalPartsRef.current = [];
    if (isRoadRef.current) {
      roadAnswersRef.current.clear();
      roadAnswersSentRef.current = false;
    }
    lastCueRef.current = '';
    highestCueIndexRef.current = -1;
    blockIndexRef.current = 0;
    audioFileIndexRef.current = 0;
    cumulativeOffsetRef.current = 0;
    completingRef.current = false;
    setSubmitting(false);
  };

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs) % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const currentBlock = hasBlocks ? blocks[blockIndex] : null;
  // True from the moment a breathing block is current until its clock starts,
  // including the frame before startBlock runs.
  const breathWaiting =
    !!currentBlock &&
    isBreathingExerciseBlock(currentBlock) &&
    breathClockArmedForRef.current !== blockIndex;
  const isVoiceoverBlock = currentBlock?.type === 'voiceover';
  const isExerciseBlock = currentBlock?.type === 'timed_exercise';
  const isFlashCardsBlock = currentBlock?.type === 'flash_cards';
  const isTapThroughBlock = currentBlock?.type === 'tap_through_text';
  const isComponentBlock =
    currentBlock?.type === 'prompt_cards' ||
    currentBlock?.type === 'bubble_sort' ||
    currentBlock?.type === 'two_column_sort' ||
    currentBlock?.type === 'list_builder' ||
    currentBlock?.type === 'countdown_timer' ||
    currentBlock?.type === 'physiological_sigh' ||
    currentBlock?.type === 'multi_field_entry' ||
    currentBlock?.type === 'multi_select' ||
    currentBlock?.type === 'examples_with_entry' ||
    currentBlock?.type === 'anchor_entry';

  const SLIDE_DIST = 320;

  const advanceTapThrough = useCallback((direction: 'forward' | 'back' = 'forward') => {
    const currentBlocks = lessonRef.current?.content_blocks?.blocks ?? [];
    const block = currentBlocks[blockIndexRef.current];
    if (!block || block.type !== 'tap_through_text') return;

    if (direction === 'forward') {
      const nextIdx = tapThroughIndexRef.current + 1;
      if (nextIdx >= block.paragraphs.length) {
        advanceBlock();
        return;
      }
      Animated.parallel([
        Animated.timing(textFade, { toValue: 0, duration: 150, useNativeDriver: true }),
        Animated.timing(tapThroughSlideX, { toValue: -SLIDE_DIST, duration: 200, useNativeDriver: true }),
      ]).start(() => {
        tapThroughSlideX.setValue(SLIDE_DIST);
        tapThroughIndexRef.current = nextIdx;
        setTapThroughIndex(nextIdx);
        Animated.parallel([
          Animated.timing(textFade, { toValue: 1, duration: 250, useNativeDriver: true }),
          Animated.timing(tapThroughSlideX, { toValue: 0, duration: 280, useNativeDriver: true }),
        ]).start();
      });
    } else {
      const prevIdx = tapThroughIndexRef.current - 1;
      if (prevIdx < 0) return;
      Animated.parallel([
        Animated.timing(textFade, { toValue: 0, duration: 150, useNativeDriver: true }),
        Animated.timing(tapThroughSlideX, { toValue: SLIDE_DIST, duration: 200, useNativeDriver: true }),
      ]).start(() => {
        tapThroughSlideX.setValue(-SLIDE_DIST);
        tapThroughIndexRef.current = prevIdx;
        setTapThroughIndex(prevIdx);
        Animated.parallel([
          Animated.timing(textFade, { toValue: 1, duration: 250, useNativeDriver: true }),
          Animated.timing(tapThroughSlideX, { toValue: 0, duration: 280, useNativeDriver: true }),
        ]).start();
      });
    }
  }, [advanceBlock, textFade, tapThroughSlideX]);

  // Keep the PanResponder callback ref current so the once-created responder
  // always calls the latest version of advanceTapThrough.
  advanceTapThroughCallbackRef.current = advanceTapThrough;

  const tapThroughPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        Math.abs(dx) > Math.abs(dy) * 1.5 && Math.abs(dx) > 8,
      onPanResponderRelease: (_, { dx, dy }) => {
        if (Math.abs(dx) < 15 && Math.abs(dy) < 15) {
          // Tap → forward
          advanceTapThroughCallbackRef.current('forward');
        } else if (dx < -40) {
          // Swipe left → forward
          advanceTapThroughCallbackRef.current('forward');
        } else if (dx > 40) {
          // Swipe right → back
          advanceTapThroughCallbackRef.current('back');
        }
      },
    }),
  ).current;

  // ── Text-step timed_exercise: tap-through with back ──────────────────────
  const advanceExerciseStep = useCallback((direction: 'forward' | 'back' = 'forward') => {
    const currentBlocks = lessonRef.current?.content_blocks?.blocks ?? [];
    const block = currentBlocks[blockIndexRef.current];
    if (!block || block.type !== 'timed_exercise' || !isTextStepExercise(block)) return;

    if (direction === 'forward') {
      const nextIdx = exerciseStepIndexRef.current + 1;
      if (nextIdx >= block.steps.length) {
        try { ambientPlayer.pause(); } catch { /* noop */ }
        advanceBlock();
        return;
      }
      const nextStep = block.steps[nextIdx];
      Animated.parallel([
        Animated.timing(textFade, { toValue: 0, duration: 150, useNativeDriver: true }),
        Animated.timing(exerciseStepSlideX, { toValue: -SLIDE_DIST, duration: 200, useNativeDriver: true }),
      ]).start(() => {
        exerciseStepSlideX.setValue(SLIDE_DIST);
        exerciseStepIndexRef.current = nextIdx;
        setExerciseStepIndex(nextIdx);
        lastCueRef.current = nextStep.text;
        setOnScreenText(nextStep.text);
        if (nextStep.haptic) fireHaptic(nextStep.haptic);
        Animated.parallel([
          Animated.timing(textFade, { toValue: 1, duration: 250, useNativeDriver: true }),
          Animated.timing(exerciseStepSlideX, { toValue: 0, duration: 280, useNativeDriver: true }),
        ]).start();
      });
    } else {
      const prevIdx = exerciseStepIndexRef.current - 1;
      if (prevIdx < 0) return;
      const prevStep = block.steps[prevIdx];
      Animated.parallel([
        Animated.timing(textFade, { toValue: 0, duration: 150, useNativeDriver: true }),
        Animated.timing(exerciseStepSlideX, { toValue: SLIDE_DIST, duration: 200, useNativeDriver: true }),
      ]).start(() => {
        exerciseStepSlideX.setValue(-SLIDE_DIST);
        exerciseStepIndexRef.current = prevIdx;
        setExerciseStepIndex(prevIdx);
        lastCueRef.current = prevStep.text;
        setOnScreenText(prevStep.text);
        Animated.parallel([
          Animated.timing(textFade, { toValue: 1, duration: 250, useNativeDriver: true }),
          Animated.timing(exerciseStepSlideX, { toValue: 0, duration: 280, useNativeDriver: true }),
        ]).start();
      });
    }
  }, [advanceBlock, ambientPlayer, exerciseStepSlideX, textFade]);

  advanceExerciseStepCallbackRef.current = advanceExerciseStep;

  const exerciseStepPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        Math.abs(dx) > Math.abs(dy) * 1.5 && Math.abs(dx) > 8,
      onPanResponderRelease: (_, { dx, dy }) => {
        if (Math.abs(dx) < 15 && Math.abs(dy) < 15) {
          advanceExerciseStepCallbackRef.current('forward');
        } else if (dx < -40) {
          advanceExerciseStepCallbackRef.current('forward');
        } else if (dx > 40) {
          advanceExerciseStepCallbackRef.current('back');
        }
      },
    }),
  ).current;

  const showPlayingChrome = phase === 'playing' || phase === 'paused_background';

  const lessonIsLibrary = Boolean(lesson && isLibraryLessonType(lesson.lesson_type));
  const showTopBarLeftClose = !showPlayingChrome || lessonIsLibrary;

  useEffect(() => {
    if (!lesson || !isLibraryLessonType(lesson.lesson_type) || !showPlayingChrome) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exitLibraryInPlayer();
      return true;
    });
    return () => sub.remove();
  }, [lesson, showPlayingChrome, exitLibraryInPlayer]);

  useEffect(() => {
    if (phase !== 'pack_complete') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      commitPackFeedback(() => router.back());
      return true;
    });
    return () => sub.remove();
  }, [phase, commitPackFeedback, router]);

  const hasLegacyVoiceover = !hasBlocks && Boolean(lesson?.voiceover_url);
  const legacyAudioElapsed = Math.floor(audioStatus.currentTime);
  const legacyTotal =
    hasLegacyVoiceover && audioStatus.duration > 0
      ? audioStatus.duration
      : (lesson?.duration_seconds ?? 0);
  const legacyDisplayElapsed =
    hasLegacyVoiceover && showPlayingChrome ? legacyAudioElapsed : elapsed;
  const legacyProgress = legacyTotal > 0 ? Math.min(legacyDisplayElapsed / legacyTotal, 1) : 0;

  const sortedMacCats = useMemo(() => sortMacCategories(lesson?.categories), [lesson?.categories]);
  const macAccentColorsRaw = useMemo(
    () => macAccentColors(sortedMacCats),
    [sortedMacCats],
  );
  const isMultiMac = sortedMacCats.length > 1;
  const catColor = macAccentColorsRaw[0] ?? colors.accentLight;
  /** Solid bar + exercise chrome: first tag by default; each block advances through MAC colors when multi-tag. */
  const progressBarColor = useMemo(() => {
    if (!isMultiMac || macAccentColorsRaw.length <= 1) return catColor;
    return macAccentColorsRaw[blockIndex % macAccentColorsRaw.length] ?? catColor;
  }, [isMultiMac, macAccentColorsRaw, catColor, blockIndex]);

  // Block-mode: the bar represents ONLY the current block's internal
  // progress (0..1), not overall lesson completion. Each block type's
  // within-block fraction reuses `blockWeightSeconds` purely as the
  // per-block normalization denominator (matches its own duration/step
  // estimate); there's no cross-block weighting/summing anymore. Block
  // boundaries are handled separately by `animateBlockCompletionAndReset`.
  const currentBlockProgress = useMemo(() => {
    if (!hasBlocks) return 0;
    if (!showPlayingChrome && phase !== 'block_journal') return 0;

    const currentBlock = blocks[blockIndex];
    if (!currentBlock) return 0;

    const w = blockWeightSeconds(currentBlock);
    if (w <= 0) return 0;
    let withinSec = 0;
    if (currentBlock.type === 'voiceover') {
      withinSec = audioFallbackActive.current
        ? audioFallbackElapsed
        : cumulativeOffsetRef.current + audioStatus.currentTime;
    } else if (currentBlock.type === 'timed_exercise') {
      withinSec = isTextStepExercise(currentBlock)
        ? (exerciseStepIndex / Math.max(1, currentBlock.steps.length)) * w
        : exerciseElapsed;
    } else if (currentBlock.type === 'tap_through_text') {
      withinSec = (tapThroughIndex / Math.max(1, currentBlock.paragraphs.length)) * w;
    } else if (currentBlock.type === 'flash_cards') {
      const base = (flashCardIndex / Math.max(1, currentBlock.cards.length)) * w;
      const day3 =
        lessonRef.current?.id === LESSON_DAY3_BASELINE_ID &&
        baselineFlashScore !== null;
      withinSec = base + (day3 ? (0.35 * w) / Math.max(1, currentBlock.cards.length) : 0);
    } else if (currentBlock.type === 'prompt_cards') {
      withinSec = (promptCardsIndex / Math.max(1, currentBlock.cards.length)) * w;
    }
    // Other block types (bubble_sort, two_column_sort, multi_select,
    // examples_with_entry, anchor_entry, list_builder, multi_field_entry,
    // countdown_timer, physiological_sigh, journal_prompt) have no
    // meaningful internal progress signal here — the bar stays empty until
    // the block completes, then animateBlockCompletionAndReset fills it.
    return Math.min(1, withinSec / w);
  }, [
    hasBlocks, blocks, phase, showPlayingChrome, blockIndex,
    audioFileIndex, audioStatus.currentTime, audioStatus.isLoaded, audioFallbackElapsed,
    exerciseElapsed, exerciseStepIndex, tapThroughIndex, flashCardIndex, promptCardsIndex,
    baselineFlashScore,
  ]);

  useEffect(() => {
    if (resettingProgressBarRef.current) return;
    if (hasBlocks) {
      if (!showPlayingChrome && phase !== 'block_journal') return;
      Animated.timing(progressAnim, {
        toValue: currentBlockProgress,
        duration: 90,
        useNativeDriver: false,
      }).start();
    } else {
      if (!showPlayingChrome) return;
      Animated.timing(progressAnim, {
        toValue: legacyProgress,
        duration: 90,
        useNativeDriver: false,
      }).start();
    }
  }, [phase, showPlayingChrome, hasBlocks, currentBlockProgress, legacyProgress]);

  // Past halfway, refresh scores and streak in the background so the trophy
  // screen has fresh data on frame 0. Does not complete the lesson.
  useEffect(() => {
    const current = lesson;
    if (!current) return;
    if (celebrationWarmFlightRef.current === current.id) return;
    const n = current.content_blocks?.blocks?.length ?? 0;
    const fraction = n > 0 ? (blockIndex + currentBlockProgress) / n : legacyProgress;
    const inSession = phase === 'playing'
      || phase === 'paused_background'
      || phase === 'block_journal'
      || phase === 'reflection';
    if (!inSession) return;
    const atFinishGate = phase === 'reflection' || phase === 'block_journal';
    const pastHalf = n === 0
      ? legacyProgress >= 0.5
      : n <= 2
        ? true
        : fraction >= 0.5 || blockIndex >= Math.floor(n / 2);
    if (!atFinishGate && !pastHalf) return;

    celebrationWarmFlightRef.current = current.id;
    const lessonId = current.id;
    const localDate = getDeviceLocalCalendarYmd();
    void (async () => {
      const [progressRes, streakRes] = await Promise.all([
        apiFetch<{
          mindfulness_score?: number;
          acceptance_score?: number;
          commitment_score?: number;
          tag_daily_counts?: Partial<Record<MacCategory, number>>;
          completed_today_lesson_ids?: string[];
        }>('/progress'),
        apiFetch<{
          current_streak?: number;
          last_activity_date?: string | null;
          recent_active_dates?: string[];
        }>('/streak'),
      ]);
      if (lessonRef.current?.id !== lessonId) return;
      if (!streakRes.error && streakRes.data) {
        preStreakDateRef.current = streakRes.data.last_activity_date ?? null;
        preStreakCountRef.current = typeof streakRes.data.current_streak === 'number'
          ? streakRes.data.current_streak
          : null;
        prefetchedActiveDatesRef.current = Array.isArray(streakRes.data.recent_active_dates)
          ? streakRes.data.recent_active_dates
          : null;
      }
      const p = progressRes.data;
      if (
        progressRes.error ||
        !p ||
        typeof p.mindfulness_score !== 'number' ||
        typeof p.acceptance_score !== 'number' ||
        typeof p.commitment_score !== 'number'
      ) {
        if (celebrationWarmFlightRef.current === lessonId) celebrationWarmFlightRef.current = null;
        return;
      }
      const base: MacScoreSnapshot = {
        mindfulness: p.mindfulness_score,
        acceptance: p.acceptance_score,
        commitment: p.commitment_score,
      };
      const canPredict = p.tag_daily_counts != null && Array.isArray(p.completed_today_lesson_ids);
      const predicted = canPredict
        ? predictLessonGains({
            lessonId,
            lessonTitle: current.title,
            categories: current.categories ?? [],
            scores: base,
            tagDailyCounts: p.tag_daily_counts ?? {},
            completedTodayLessonIds: p.completed_today_lesson_ids ?? [],
          })
        : null;
      const nextPreview = {
        lessonId,
        localDate,
        scores: predicted?.scores ?? base,
        deltas: predicted ? predicted.deltas : null,
      };
      celebrationPreviewRef.current = nextPreview;
      if (phaseRef.current === 'done' && nextPreview.localDate === getDeviceLocalCalendarYmd()) {
        applyCelebrationPreview(nextPreview);
      }
    })();
  }, [lesson, blockIndex, currentBlockProgress, legacyProgress, phase, applyCelebrationPreview]);

  useEffect(() => {
    if (phase !== 'done') return;

    // Pause any lingering lesson audio synchronously, then play the chime on frame 0.
    try { playerRef.current.pause(); } catch { /* lesson audio is done */ }
    try { ambientPlayerRef.current.pause(); } catch { /* lesson audio is done */ }
    playBundledSfx(celebratePlayerRef.current, 0.92);

    // Clean, non-overlapping haptic choreography synced to trophy -> chime peak -> ring sweep.
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const hasPredictedGain = Boolean(
      doneDeltasRef.current &&
      Object.values(doneDeltasRef.current).some((d) => d.amount > 0),
    );
    const hapticTimers = [
      setTimeout(() => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }, 120),
      ...(hasPredictedGain
        ? [
            setTimeout(() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            }, RING_GAIN_DELAY_MS + 60),
          ]
        : []),
    ];

    confettiCooldownUntilRef.current = Date.now() + CONFETTI_REPLAY_COOLDOWN_MS;
    setConfettiCoolingDown(true);
    setConfettiKey((k) => k + 1);
    if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
    confettiTimerRef.current = setTimeout(() => {
      confettiTimerRef.current = null;
      setConfettiCoolingDown(false);
    }, CONFETTI_REPLAY_COOLDOWN_MS);

    doneAnim1.setValue(0);
    doneAnim2.setValue(0);
    doneAnim3.setValue(0);
    doneAnim4.setValue(0);
    doneScale.setValue(0.65);
    trophyShockwave.setValue(0);
    glowPulse.setValue(0);

    const entrance = Animated.parallel([
      Animated.timing(trophyShockwave, {
        toValue: 1,
        duration: 620,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.stagger(45, [
        Animated.parallel([
          Animated.timing(doneAnim1, { toValue: 1, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.spring(doneScale, { toValue: 1, friction: 6, tension: 140, useNativeDriver: true }),
        ]),
        Animated.timing(doneAnim2, { toValue: 1, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(doneAnim3, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(doneAnim4, { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]);
    entrance.start();

    // Subtle breathing aura behind the trophy badge (icon stays crisp and steady).
    const glow = Animated.loop(
      Animated.sequence([
        Animated.timing(glowPulse, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(glowPulse, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    glow.start();

    return () => {
      hapticTimers.forEach(clearTimeout);
      entrance.stop();
      glow.stop();
    };
  }, [phase, doneAnim1, doneAnim2, doneAnim3, doneAnim4, doneScale, trophyShockwave, glowPulse, playBundledSfx]);

  useEffect(() => {
    if (phase !== 'pack_congrats') return;

    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    playBundledSfx(celebratePlayerRef.current, 0.92);

    packCongratsHero.setValue(0);
    packCongratsHeroScale.setValue(0.4);
    packCongratsSpin.setValue(0);
    packCongratsPulse.setValue(1);
    packCongratsCopy.setValue(0);
    packCongratsMac.setValue(0);
    packCongratsBtn.setValue(0);

    const entrance = Animated.stagger(90, [
      Animated.parallel([
        Animated.timing(packCongratsHero, { toValue: 1, duration: 280, useNativeDriver: true }),
        Animated.spring(packCongratsHeroScale, { toValue: 1, friction: 6, tension: 70, useNativeDriver: true }),
      ]),
      Animated.timing(packCongratsCopy, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.timing(packCongratsMac, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.timing(packCongratsBtn, { toValue: 1, duration: 240, useNativeDriver: true }),
    ]);
    entrance.start();

    const spin = Animated.loop(
      Animated.timing(packCongratsSpin, {
        toValue: 1,
        duration: 14000,
        useNativeDriver: true,
      }),
    );
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(packCongratsPulse, { toValue: 1.08, duration: 1600, useNativeDriver: true }),
        Animated.timing(packCongratsPulse, { toValue: 1, duration: 1600, useNativeDriver: true }),
      ]),
    );
    const startLoops = setTimeout(() => {
      spin.start();
      pulse.start();
    }, 400);

    return () => {
      clearTimeout(startLoops);
      spin.stop();
      pulse.stop();
      entrance.stop();
    };
  }, [
    phase,
    packCongratsHero,
    packCongratsHeroScale,
    packCongratsSpin,
    packCongratsPulse,
    packCongratsCopy,
    packCongratsMac,
    packCongratsBtn,
    playBundledSfx,
  ]);

  useEffect(() => {
    if (phase !== 'streak') return;

    streakAnim1.setValue(0);
    streakAnim2.setValue(0);
    streakScale.setValue(0.55);

    const flameTimer = setTimeout(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      playBundledSfx(streakPlayerRef.current, 0.88);
    }, 80);
    const lockTimer = setTimeout(() => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }, 240);

    const entrance = Animated.sequence([
      Animated.delay(70),
      Animated.parallel([
        Animated.timing(streakAnim1, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.spring(streakScale, { toValue: 1, friction: 6, tension: 130, useNativeDriver: true }),
      ]),
      Animated.delay(140),
      Animated.timing(streakAnim2, { toValue: 1, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    entrance.start();

    return () => {
      clearTimeout(flameTimer);
      clearTimeout(lockTimer);
      entrance.stop();
    };
  }, [phase, streakAnim1, streakAnim2, streakScale, playBundledSfx]);

  // Offer until they pick a time. Dismissing the home prompt does not hide this.
  useEffect(() => {
    if (phase !== 'streak') return;
    let cancelled = false;
    void (async () => {
      try {
        const schedule = await loadWorkoutSchedule();
        if (cancelled || schedule) return;
        setReminderOffer('offer');
      } catch {
        // Optional offer; never block the streak screen.
      }
    })();
    return () => { cancelled = true; };
  }, [phase]);

  const openStreakReminderPicker = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const d = new Date();
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    setReminderTime(d);
    setReminderPickerVisible(true);
  }, []);

  const saveStreakReminder = useCallback(async () => {
    const hour = reminderTime.getHours();
    const minute = reminderTime.getMinutes();
    setReminderPickerVisible(false);
    setReminderOffer('busy');
    // Asks for notification permission here, after the time is chosen.
    const res = await setWorkoutSchedule(hour, minute);
    if (res.ok) {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const userId = sessionData.session?.user?.id;
        if (userId) await AsyncStorage.setItem(pushPromptShownKey(userId), 'true');
      } catch { /* the reminder itself is already scheduled */ }
      trackPushRemindersEnabled({ source: 'streak_screen' });
      setReminderTimeLabel(formatReminderTime(hour, minute));
      setReminderOffer('on');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      return;
    }
    setReminderOffer('offer');
    if (res.reason === 'permission_denied') {
      trackPushPermissionDenied({ source: 'streak_screen' });
      Alert.alert(
        'Notifications are off',
        'Turn on notifications for Relentless in Settings to get your daily reminder.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ],
      );
    } else {
      Alert.alert('Could not set reminder', res.message ?? 'Please try again.');
    }
  }, [reminderTime]);

  const progressBarWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });

  const barBaseHeights = [10, 20, 28, 16, 22];
  const audioBars = showPlayingChrome ? (
    <View style={styles.audioCue}>
      {barScales.map((scaleAnim, i) => (
        <Animated.View
          key={i}
          style={[
            styles.audioCueBar,
            {
              height: barBaseHeights[i],
              backgroundColor: pickMacColor(isMultiMac ? macAccentColorsRaw : undefined, catColor, i),
              transform: [{ scaleY: scaleAnim }],
            },
          ]}
        />
      ))}
    </View>
  ) : null;

  // -----------------------------------------------------------------------
  // Flash card helpers
  // -----------------------------------------------------------------------
  const flipCard = () => {
    Animated.spring(flipAnim, {
      toValue: flashCardFlipped ? 0 : 1,
      friction: 8,
      tension: 100,
      useNativeDriver: true,
    }).start();
    setFlashCardFlipped(!flashCardFlipped);
  };

  const nextFlashCard = () => {
    if (!isFlashCardsBlock) return;
    const fcBlock = currentBlock as FlashCardsBlock;
    const isDay3Baseline = lessonRef.current?.id === LESSON_DAY3_BASELINE_ID;
    const card = fcBlock.cards[flashCardIndex];

    if (isDay3Baseline) {
      if (baselineFlashScore === null) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        return;
      }
      if (card) {
        journalPartsRef.current.push(
          `Score (1–10): ${baselineFlashScore}\n\n${card.front}`,
        );
      }
    }

    const nextIdx = flashCardIndex + 1;
    if (nextIdx >= fcBlock.cards.length) {
      try { ambientPlayer.pause(); } catch { /* noop */ }
      setBaselineFlashScore(null);
      advanceBlock();
      return;
    }
    setFlashCardFlipped(false);
    flipAnim.setValue(0);
    setBaselineFlashScore(null);
    setFlashCardIndex(nextIdx);
  };

  const flipFrontInterpolate = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });
  const flipBackInterpolate = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['180deg', '360deg'],
  });

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
          gestureEnabled: !showPlayingChrome && phase !== 'pack_complete',
        }}
      />
      <SafeAreaView style={styles.container}>
        <View style={styles.topBar}>
          {showTopBarLeftClose ? (
            <TouchableOpacity
              onPress={() => {
                if (phase === 'pack_complete') {
                  commitPackFeedback(() => router.back());
                  return;
                }
                if (lessonIsLibrary && showPlayingChrome) {
                  exitLibraryInPlayer();
                } else {
                  router.back();
                }
              }}
              hitSlop={12}
              accessibilityLabel={
                lessonIsLibrary && showPlayingChrome ? 'Exit lesson' : 'Close'
              }
            >
              <Ionicons name="close" size={28} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 28 }} />
          )}
          <View style={styles.topBarCenter}>
            {sortedMacCats.length === 1 ? (
              <View
                style={[
                  styles.catBadge,
                  { borderColor: catColor, backgroundColor: catColor + '12' },
                ]}
              >
                <Text style={[styles.catBadgeText, { color: catColor }]}>
                  {sortedMacCats[0].toUpperCase()}
                </Text>
              </View>
            ) : sortedMacCats.length > 1 ? (
              sortedMacCats.map((cat) => (
                <View
                  key={cat}
                  accessibilityRole="text"
                  accessibilityLabel={MAC_A11Y_NAME[cat]}
                  style={[
                    styles.catBadgeMulti,
                    { borderColor: MAC_COLORS[cat], backgroundColor: MAC_COLORS[cat] + '12' },
                  ]}
                >
                  <Text style={[styles.catBadgeTextMulti, { color: MAC_COLORS[cat] }]}>
                    {MAC_LETTER[cat]}
                  </Text>
                </View>
              ))
            ) : (
              <View />
            )}
          </View>
          {phase === 'playing' ? (
            <TouchableOpacity
              onPress={enterOsStylePause}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Pause lesson"
              style={styles.pauseBtn}
            >
              <Ionicons name="pause" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 28 }} />
          )}
        </View>

        {phase === 'loading' && <LessonReadySkeleton />}

        {phase === 'error' && (
          <View style={styles.centered}>
            <Ionicons name="alert-circle-outline" size={48} color={colors.error} />
            <Text style={styles.errorText}>{errorMsg}</Text>
            {completionFailed && (
              <TouchableOpacity style={styles.primaryBtn} onPress={() => void completeLesson()}>
                <Text style={styles.primaryBtnText}>Try again</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.back()}>
              <Text style={styles.secondaryBtnText}>Go back</Text>
            </TouchableOpacity>
          </View>
        )}

        {phase === 'ready' && lesson && (
          <ScrollView
            style={styles.readyRoot}
            contentContainerStyle={styles.readyScrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.readyCard}>
              <Text style={styles.readyTitle}>{lesson.title}</Text>
              {typeof lesson.program_day === 'number' &&
              lesson.program_title &&
              lesson.program_total_days ? (
                <Text style={styles.readyProgramLine}>
                  {lesson.program_title} (Day {lesson.program_day}/{lesson.program_total_days})
                </Text>
              ) : null}
              {lesson.description ? (
                <View style={styles.readyDescWrap}>
                  <Text style={styles.readyDesc}>{lesson.description}</Text>
                </View>
              ) : (
                <>
                  {lesson.lesson_type === 'standard' && (
                    <Text style={styles.readyTagline}>{STANDARD_WOD_READY_TAGLINE}</Text>
                  )}
                  {!hasBlocks && lesson.on_screen_text ? (
                    <View style={styles.readyDescWrap}>
                      <Text style={styles.readyDesc}>{lesson.on_screen_text}</Text>
                    </View>
                  ) : null}
                </>
              )}
              <TouchableOpacity
                style={[styles.primaryBtn, styles.readyBeginBtn]}
                onPress={startLesson}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>
                  Begin - {approxLessonMinutes(lesson.duration_seconds)}min
                </Text>
              </TouchableOpacity>
            </View>

            {/* Coach card only for pack/program lessons — static library
                lessons (program_id null) are evergreen content and shouldn't
                carry a coach profile. */}
            {lesson.coach && lesson.program_id ? (
              <View style={styles.coachCard}>
                <View style={styles.coachHeaderRow}>
                  <View style={styles.coachAvatarRing}>
                    {coachAvatarSource(lesson.coach) ? (
                      <Image
                        source={coachAvatarSource(lesson.coach)!}
                        style={styles.coachAvatarImg}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.coachAvatarPlaceholder}>
                        <Ionicons name="person" size={26} color={colors.textSecondary} />
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.coachAboutLabel}>Your coach</Text>
                    <Text style={styles.coachName}>
                      {lesson.coach.name}
                    </Text>
                  </View>
                </View>
                {lesson.coach.bio ? <Text style={styles.coachBio}>{lesson.coach.bio}</Text> : null}
                {lesson.coach.external_url ? (
                  <View style={styles.coachActionRow}>
                    <TouchableOpacity
                      style={[styles.coachOfferBtn, styles.coachOfferBtnFlex]}
                      activeOpacity={0.85}
                      onPress={() => {
                        const coach = lesson.coach;
                        if (!coach) return;
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        router.push({
                          pathname: '/coach/[key]' as any,
                          params: {
                            key: coach.coach_key ?? 'unknown',
                            coach: JSON.stringify(coach),
                          },
                        });
                      }}
                    >
                      <Text style={styles.coachOfferBtnText} numberOfLines={2}>
                        About Me
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.coachOfferBtn, styles.coachOfferBtnFlex]}
                      activeOpacity={0.85}
                      onPress={() => {
                        const coach = lesson.coach;
                        if (!coach?.external_url) return;
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        trackPartnerReferralCtaClicked({
                          referral_partner_key: coach.coach_key ?? 'unknown',
                          cta_placement: 'lesson_ready_coach_card',
                          outbound_url: coach.external_url,
                          program_id: lesson.program_id ?? null,
                          program_key: lesson.program_key ?? null,
                          program_title: lesson.program_title ?? null,
                          coach_key: coach.coach_key ?? null,
                          coach_name: coach.name ?? null,
                        });
                        void Linking.openURL(coach.external_url);
                      }}
                    >
                      <Text style={styles.coachOfferBtnText} numberOfLines={2}>
                        {lesson.coach.offer_label ?? 'Book a call'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.coachOfferBtnStandalone}
                    activeOpacity={0.85}
                    onPress={() => {
                      const coach = lesson.coach;
                      if (!coach) return;
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      router.push({
                        pathname: '/coach/[key]' as any,
                        params: {
                          key: coach.coach_key ?? 'unknown',
                          coach: JSON.stringify(coach),
                        },
                      });
                    }}
                  >
                    <Text style={styles.coachOfferBtnText}>About Me</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : null}
          </ScrollView>
        )}

        {/* Block-mode: voiceover — text-centric, no timer */}
        {showPlayingChrome && lesson && hasBlocks && isVoiceoverBlock && (
          <View style={styles.centered}>
            <Animated.Text style={[styles.blockText, { opacity: textFade }]}>
              {captionWords && captionWords.length > 0
                ? captionWords.map((word, i) => (
                    <Text
                      key={`${word.start_s}-${i}`}
                      style={i < spokenWordCount ? styles.captionWordOn : styles.captionWordOff}
                    >
                      {i === 0 ? word.text : ` ${word.text}`}
                    </Text>
                  ))
                : onScreenText}
            </Animated.Text>
            {audioBars}
            <View style={styles.progressBarTrack}>
              <Animated.View
                style={[
                  styles.progressBarFill,
                  { width: progressBarWidth, backgroundColor: progressBarColor },
                ]}
              />
            </View>
          </View>
        )}

        {/* Get-ready countdown — breathing exercises only. The clock starts when it hits 0. */}
        {showPlayingChrome && lesson && breathWaiting && (
          <View style={styles.centered}>
            <Text style={[styles.exercisePhaseLabel, styles.breathPrepLabel, { color: progressBarColor }]}>
              Get ready
            </Text>
            <Text style={[styles.breathPrepCount, { color: progressBarColor }]}>
              {breathPrep?.count ?? BREATH_PREP_SECONDS}
            </Text>
            <Text style={styles.breathPrepHint}>Breathing exercise starting soon.</Text>
            {currentBlock?.type === 'timed_exercise' && (
              <View style={styles.progressBarTrack}>
                <Animated.View
                  style={[
                    styles.progressBarFill,
                    { width: progressBarWidth, backgroundColor: progressBarColor },
                  ]}
                />
              </View>
            )}
          </View>
        )}

        {/* Block-mode: timed exercise */}
        {showPlayingChrome && lesson && hasBlocks && isExerciseBlock && !breathWaiting && (() => {
          const exBlock = currentBlock as TimedExerciseBlock;

          // Shared interpolation for the breath circle (used by multiple models)
          const circleScale = breathCircleAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0.55, 1],
            extrapolate: 'clamp',
          });
          const circleOpacity = breathCircleAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0.35, 0.85],
            extrapolate: 'clamp',
          });
          const circleNode = (
            <View style={styles.breathCircleWrapper}>
              <Animated.View
                style={[
                  styles.breathCircle,
                  {
                    backgroundColor: progressBarColor,
                    opacity: circleOpacity,
                    transform: [{ scale: circleScale }],
                    shadowColor: progressBarColor,
                    shadowOffset: { width: 0, height: 0 },
                    shadowOpacity: 0.5,
                    shadowRadius: 30,
                    elevation: 12,
                  },
                ]}
              />
              {isMultiMac && (
                <View style={styles.breathRimOverlay} pointerEvents="none">
                  <MacAlternatingRing size={200} strokeWidth={5} colors={macAccentColorsRaw} />
                </View>
              )}
            </View>
          );

          // ── Box breathing ───────────────────────────────────────────────
          if (exBlock.interactive_model === 'box_breathing') {
            const BOX_PHASES = ['Inhale', 'Hold', 'Exhale', 'Hold'] as const;
            const PHASE_KEYS = ['inhale', 'hold_in', 'exhale', 'hold_out'] as const;
            const phaseIndex = Math.floor((exerciseElapsed % 16) / 4);
            const phaseLabel = exBlock.phase_labels
              ? exBlock.phase_labels[PHASE_KEYS[phaseIndex] ?? 'inhale']
              : (BOX_PHASES[phaseIndex] ?? 'Inhale');
            const countdown = 4 - (exerciseElapsed % 4);
            // 1-based rep counter, capped at rep_count so it doesn't overshoot
            // when the timer rounds up to the next 16s boundary.
            const currentRep = exBlock.rep_count
              ? Math.min(exBlock.rep_count, Math.floor(exerciseElapsed / 16) + 1)
              : null;
            // Overlay shows for `duration_seconds` starting at the moment
            // rep `after_rep` completes (i.e. the start of the next rep).
            const overlay = activeBreathingOverlay(exBlock, exerciseElapsed, 16);
            const overlayActive = overlay != null;
            return (
              <View style={styles.centered}>
                {currentRep != null && exBlock.rep_count ? (
                  <View style={styles.boxRepCounter} pointerEvents="none">
                    <Text style={[styles.boxRepCounterText, { color: progressBarColor }]}>
                      {`Rep ${currentRep} of ${exBlock.rep_count}`}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.breathCircleWrapper}>
                  <Animated.View
                    style={[
                      styles.breathCircle,
                      {
                        backgroundColor: progressBarColor,
                        opacity: circleOpacity,
                        transform: [{ scale: circleScale }],
                        shadowColor: progressBarColor,
                        shadowOffset: { width: 0, height: 0 },
                        shadowOpacity: 0.5,
                        shadowRadius: 30,
                        elevation: 12,
                      },
                    ]}
                  />
                  {isMultiMac && (
                    <View style={styles.breathRimOverlay} pointerEvents="none">
                      <MacAlternatingRing size={200} strokeWidth={5} colors={macAccentColorsRaw} />
                    </View>
                  )}
                  <Text style={[styles.breathCountdown, { position: 'absolute' }]}>{countdown}</Text>
                </View>
                <Animated.View
                  style={[
                    styles.exerciseCard,
                    {
                      borderColor: progressBarColor,
                      borderTopWidth: 2,
                      transform: [{ scale: cardScale }],
                      shadowColor: progressBarColor,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.25,
                      shadowRadius: 20,
                      elevation: 8,
                    },
                  ]}
                >
                  {overlayActive && overlay ? (
                    // Fixed-height area for mid-overlay so the card never resizes.
                    <View style={styles.boxCueArea}>
                      <Text style={[styles.exerciseOverlayText, { color: progressBarColor }]}>
                        {overlay.text}
                      </Text>
                    </View>
                  ) : (
                    <>
                      {/* Fixed-height phase label row — single short word, never wraps. */}
                      <View style={styles.boxPhaseLabelRow}>
                        <Text style={[styles.exercisePhaseLabel, { color: progressBarColor }]}>{phaseLabel}</Text>
                      </View>
                      {/* Fixed-height cue area — prevents card resize when phrase changes. */}
                      <View style={styles.boxCueArea}>
                        <Animated.Text style={[styles.exerciseText, { opacity: boxCueFade }]} numberOfLines={2}>
                          {exBlock.visual_cues?.[boxCueIndex] ?? ''}
                        </Animated.Text>
                      </View>
                    </>
                  )}
                </Animated.View>
                <View style={styles.progressBarTrack}>
                  <Animated.View
                    style={[
                      styles.progressBarFill,
                      { width: progressBarWidth, backgroundColor: progressBarColor },
                    ]}
                  />
                </View>
              </View>
            );
          }

          // ── Flexible breathing (interactive_model: 'breathing', pattern[]) ──
          if (exBlock.interactive_model === 'breathing' && exBlock.pattern?.length) {
            const repCount = exBlock.rep_count ?? 1;
            const info = breathingPhaseAtMs(exerciseWallMs, exBlock.pattern, repCount);
            const PHASE_DISPLAY: Record<BreathingPhase['phase'], string> = {
              inhale: 'Inhale',
              hold: 'Hold',
              exhale: 'Exhale',
            };
            const phaseTag = PHASE_DISPLAY[info.phase?.phase ?? 'inhale'];
            const phaseInstruction = info.phase?.label ?? phaseTag;
            const countdown = info.secondsLeft;
            const currentRep = Math.min(repCount, info.repIndex + 1);
            const cycleSec = patternCycleSeconds(exBlock.pattern);
            const elapsedSec = exerciseWallMs / 1000;
            const overlay = activeBreathingOverlay(exBlock, elapsedSec, cycleSec);
            const overlayActive = overlay != null;
            return (
              <View style={styles.centered}>
                {exBlock.rep_count ? (
                  <View style={styles.boxRepCounter} pointerEvents="none">
                    <Text style={[styles.boxRepCounterText, { color: progressBarColor }]}>
                      {`Rep ${currentRep} of ${repCount}`}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.breathCircleWrapper}>
                  <Animated.View
                    style={[
                      styles.breathCircle,
                      {
                        backgroundColor: progressBarColor,
                        opacity: circleOpacity,
                        transform: [{ scale: circleScale }],
                        shadowColor: progressBarColor,
                        shadowOffset: { width: 0, height: 0 },
                        shadowOpacity: 0.5,
                        shadowRadius: 30,
                        elevation: 12,
                      },
                    ]}
                  />
                  {isMultiMac && (
                    <View style={styles.breathRimOverlay} pointerEvents="none">
                      <MacAlternatingRing size={200} strokeWidth={5} colors={macAccentColorsRaw} />
                    </View>
                  )}
                  <Text style={[styles.breathCountdown, { position: 'absolute' }]}>{countdown}</Text>
                </View>
                <Animated.View
                  style={[
                    styles.exerciseCard,
                    {
                      borderColor: progressBarColor,
                      borderTopWidth: 2,
                      transform: [{ scale: cardScale }],
                      shadowColor: progressBarColor,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.25,
                      shadowRadius: 20,
                      elevation: 8,
                    },
                  ]}
                >
                  {overlayActive && overlay ? (
                    <View style={styles.boxCueArea}>
                      <Text style={[styles.exerciseOverlayText, { color: progressBarColor }]}>
                        {overlay.text}
                      </Text>
                    </View>
                  ) : (
                    <>
                      <View style={styles.boxPhaseLabelRow}>
                        <Text style={[styles.exercisePhaseLabel, { color: progressBarColor }]}>{phaseTag}</Text>
                      </View>
                      <View style={styles.boxCueArea}>
                        <Text style={styles.exerciseText} numberOfLines={2}>{phaseInstruction}</Text>
                      </View>
                    </>
                  )}
                </Animated.View>
                <View style={styles.progressBarTrack}>
                  <Animated.View
                    style={[
                      styles.progressBarFill,
                      { width: progressBarWidth, backgroundColor: progressBarColor },
                    ]}
                  />
                </View>
              </View>
            );
          }

          // ── Wall-driven circle breath models (see CIRCLE_BREATH_MODEL_CONFIG) ──
          if (WALL_DRIVE_BREATH_MODEL_SET.has(exBlock.interactive_model ?? '')) {
            const circlePhaseLabel = circleBreathPhaseLabel(
              exBlock.interactive_model,
              exerciseWallMs,
            );
            return (
              <View style={styles.centered}>
                {circleNode}
                <Animated.View
                  style={[
                    styles.exerciseCard,
                    {
                      borderColor: progressBarColor,
                      borderTopWidth: 2,
                      transform: [{ scale: cardScale }],
                      shadowColor: progressBarColor,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.25,
                      shadowRadius: 20,
                      elevation: 8,
                    },
                  ]}
                >
                  {circlePhaseLabel ? (
                    <Text style={[styles.exercisePhaseLabel, { color: progressBarColor }]}>{circlePhaseLabel}</Text>
                  ) : null}
                  <Animated.Text style={[styles.exerciseText, { opacity: textFade }]}>
                    {onScreenText}
                  </Animated.Text>
                </Animated.View>
                <View style={styles.progressBarTrack}>
                  <Animated.View
                    style={[
                      styles.progressBarFill,
                      { width: progressBarWidth, backgroundColor: progressBarColor },
                    ]}
                  />
                </View>
              </View>
            );
          }

          // ── Body scan — descending zone indicator ───────────────────────
          if (exBlock.interactive_model === 'body_scan') {
            const totalZones = exBlock.steps.length;
            const activeZone = Math.min(Math.floor(exerciseElapsed / 10), totalZones - 1);
            return (
              <View style={styles.centered}>
                <View style={styles.bodyScanRow}>
                  <View style={styles.bodyScanDots}>
                    {exBlock.steps.map((_, i) => {
                      const zoneColor = pickMacColor(
                        isMultiMac ? macAccentColorsRaw : undefined,
                        catColor,
                        i,
                      );
                      return (
                        <View
                          key={i}
                          style={[
                            styles.bodyScanDot,
                            {
                              backgroundColor:
                                i === activeZone
                                  ? zoneColor
                                  : i < activeZone
                                    ? zoneColor + '55'
                                    : colors.ringTrack,
                              transform: [{ scale: i === activeZone ? 1.3 : 1 }],
                            },
                          ]}
                        />
                      );
                    })}
                  </View>
                  <Animated.View
                    style={[
                      styles.exerciseCard,
                      {
                        flex: 1,
                        borderColor: progressBarColor,
                        borderTopWidth: 2,
                        transform: [{ scale: cardScale }],
                        shadowColor: progressBarColor,
                        shadowOffset: { width: 0, height: 0 },
                        shadowOpacity: 0.25,
                        shadowRadius: 20,
                        elevation: 8,
                      },
                    ]}
                  >
                    <Animated.Text style={[styles.exerciseText, { opacity: textFade }]}>
                      {onScreenText}
                    </Animated.Text>
                  </Animated.View>
                </View>
                <View style={styles.progressBarTrack}>
                  <Animated.View
                    style={[
                      styles.progressBarFill,
                      { width: progressBarWidth, backgroundColor: progressBarColor },
                    ]}
                  />
                </View>
              </View>
            );
          }

          // ── Standard step card (fallback) — user-paced tap-through ──────
          const isLastStep = exerciseStepIndex >= exBlock.steps.length - 1;
          const canGoBack = exerciseStepIndex > 0;
          const useTapThrough = isTextStepExercise(exBlock);
          const stepDots = (
            <View style={styles.exerciseStepDots}>
              {exBlock.steps.map((_, i) => {
                const stripe = pickMacColor(
                  isMultiMac ? macAccentColorsRaw : undefined,
                  catColor,
                  i,
                );
                return (
                  <View
                    key={i}
                    style={[
                      styles.stepDot,
                      i === exerciseStepIndex
                        ? { backgroundColor: stripe, width: 18 }
                        : useTapThrough && i < exerciseStepIndex
                          ? { backgroundColor: stripe + '60' }
                          : { backgroundColor: colors.ringTrack },
                    ]}
                  />
                );
              })}
            </View>
          );
          const cardNode = (
            <Animated.View
              style={[
                styles.exerciseCard,
                {
                  borderColor: progressBarColor,
                  borderTopWidth: 2,
                  transform: useTapThrough
                    ? [{ scale: cardScale }, { translateX: exerciseStepSlideX }]
                    : [{ scale: cardScale }],
                  shadowColor: progressBarColor,
                  shadowOffset: { width: 0, height: 0 },
                  shadowOpacity: 0.25,
                  shadowRadius: 20,
                  elevation: 8,
                },
              ]}
            >
              <Animated.Text style={[styles.exerciseText, { opacity: textFade }]}>
                {onScreenText}
              </Animated.Text>
            </Animated.View>
          );
          const progressNode = (
            <View style={styles.progressBarTrack}>
              <Animated.View
                style={[
                  styles.progressBarFill,
                  { width: progressBarWidth, backgroundColor: progressBarColor },
                ]}
              />
            </View>
          );
          if (useTapThrough) {
            return (
              <View style={styles.centered} {...exerciseStepPanResponder.panHandlers}>
                {stepDots}
                {cardNode}
                <Text style={[styles.tapThroughHint, { color: progressBarColor + 'aa', marginBottom: spacing.md }]}>
                  {isLastStep ? 'Tap to continue' : 'Tap to continue'}
                </Text>
                {progressNode}
                <View style={styles.exerciseNavRow}>
                  <TouchableOpacity
                    style={[styles.exerciseNavBtn, !canGoBack && styles.exerciseNavBtnDisabled]}
                    onPress={() => advanceExerciseStepCallbackRef.current('back')}
                    disabled={!canGoBack}
                    hitSlop={12}
                  >
                    <Ionicons name="chevron-back" size={22} color={canGoBack ? colors.textPrimary : colors.textMuted} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryBtn, styles.exerciseNextBtn]}
                    onPress={() => advanceExerciseStepCallbackRef.current('forward')}
                  >
                    <Text style={styles.primaryBtnText}>{isLastStep ? 'Finish' : 'Next'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          }
          return (
            <View style={styles.centered}>
              {stepDots}
              {cardNode}
              {progressNode}
            </View>
          );
        })()}

        {/* Block-mode: flash cards — interactive flip cards (Day 3 baseline: scroll + 1–10 score) */}
        {showPlayingChrome && lesson && hasBlocks && isFlashCardsBlock && (() => {
          const fcBlock = currentBlock as FlashCardsBlock;
          const card = fcBlock.cards[flashCardIndex];
          if (!card) return null;
          const isDay3BaselineFlash = lesson.id === LESSON_DAY3_BASELINE_ID;
          const scoreReady = !isDay3BaselineFlash || baselineFlashScore !== null;
          const isLastFlash = flashCardIndex >= fcBlock.cards.length - 1;

          const dots = (
            <View style={styles.exerciseStepDots}>
              {fcBlock.cards.map((_, i) => {
                const stripe = pickMacColor(
                  isMultiMac ? macAccentColorsRaw : undefined,
                  catColor,
                  i,
                );
                return (
                  <View
                    key={i}
                    style={[
                      styles.stepDot,
                      i === flashCardIndex
                        ? { backgroundColor: stripe, width: 18 }
                        : i < flashCardIndex
                          ? { backgroundColor: stripe }
                          : { backgroundColor: colors.ringTrack },
                    ]}
                  />
                );
              })}
            </View>
          );

          const baselineMacTabs =
            isDay3BaselineFlash && sortedMacCats.length >= fcBlock.cards.length ? (
              <View style={styles.flashBaselineMacTabs}>
                {sortedMacCats.slice(0, fcBlock.cards.length).map((pillar, i) => {
                  const pc = MAC_COLORS[pillar];
                  const active = i === flashCardIndex;
                  const done = i < flashCardIndex;
                  return (
                    <View
                      key={pillar}
                      accessibilityRole="text"
                      accessibilityLabel={`${MAC_A11Y_NAME[pillar]}${active ? ', current' : done ? ', completed' : ''}`}
                      style={[
                        styles.flashBaselineMacTab,
                        active && { borderColor: pc, backgroundColor: pc + '1e' },
                        !active && done && { borderColor: pc + '99', backgroundColor: pc + '12' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.flashBaselineMacTabLetter,
                          { color: active || done ? pc : colors.textMuted },
                        ]}
                      >
                        {MAC_LETTER[pillar]}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : null;

          const baselinePillar: MacCategory | undefined =
            isDay3BaselineFlash && sortedMacCats.length > 0
              ? sortedMacCats[Math.min(flashCardIndex, sortedMacCats.length - 1)]
              : undefined;
          const baselinePillarColor = baselinePillar ? MAC_COLORS[baselinePillar] : progressBarColor;

          const progressNode = (
            <View style={styles.progressBarTrack}>
              <Animated.View
                style={[
                  styles.progressBarFill,
                  {
                    width: progressBarWidth,
                    backgroundColor: isDay3BaselineFlash ? baselinePillarColor : progressBarColor,
                  },
                ]}
              />
            </View>
          );

          const nextBtn = (
            <TouchableOpacity
              style={[styles.primaryBtn, !scoreReady && styles.primaryBtnDisabled]}
              onPress={nextFlashCard}
              disabled={!scoreReady}
            >
              <Text style={styles.primaryBtnText}>{isLastFlash ? 'Finish' : 'Next'}</Text>
            </TouchableOpacity>
          );

          if (isDay3BaselineFlash) {
            return (
              <View
                style={[
                  styles.flashBaselineOuter,
                  { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs) },
                ]}
              >
                <View style={styles.flashBaselineTopBlock}>
                  <View style={styles.flashBaselineHeader}>
                    {baselineMacTabs ?? dots}
                  </View>
                  <View
                    style={[
                      styles.flashCardBaselineShell,
                      {
                        borderColor: baselinePillarColor,
                        borderTopColor: baselinePillarColor,
                        shadowColor: baselinePillarColor,
                        shadowOffset: { width: 0, height: 0 },
                        shadowOpacity: 0.2,
                        shadowRadius: 16,
                        elevation: 6,
                      },
                    ]}
                  >
                    <ScrollView
                      style={styles.flashCardBaselineScroll}
                      contentContainerStyle={styles.flashCardBaselineScrollContent}
                      showsVerticalScrollIndicator
                      keyboardShouldPersistTaps="handled"
                    >
                      <Text style={styles.flashCardBaselineBody}>{card.front}</Text>
                    </ScrollView>
                  </View>
                </View>
                <View style={styles.flashBaselineUpper}>
                  <View style={styles.flashBaselineScores}>
                    <View style={styles.baselineScoreRows}>
                      <View style={styles.baselineScoreRow}>
                        {BASELINE_SCORE_VALUES.slice(0, 5).map((n) => {
                          const selected = baselineFlashScore === n;
                          return (
                            <TouchableOpacity
                              key={n}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              accessibilityLabel={`Score ${n}`}
                              onPress={() => {
                                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                setBaselineFlashScore(n);
                              }}
                              style={[
                                styles.baselineScoreChip,
                                selected && {
                                  borderColor: baselinePillarColor,
                                  backgroundColor: baselinePillarColor + '22',
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.baselineScoreChipText,
                                  selected && { color: baselinePillarColor, fontWeight: '800' },
                                ]}
                              >
                                {n}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <View style={styles.baselineScoreRow}>
                        {BASELINE_SCORE_VALUES.slice(5, 10).map((n) => {
                          const selected = baselineFlashScore === n;
                          return (
                            <TouchableOpacity
                              key={n}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              accessibilityLabel={`Score ${n}`}
                              onPress={() => {
                                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                setBaselineFlashScore(n);
                              }}
                              style={[
                                styles.baselineScoreChip,
                                selected && {
                                  borderColor: baselinePillarColor,
                                  backgroundColor: baselinePillarColor + '22',
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.baselineScoreChipText,
                                  selected && { color: baselinePillarColor, fontWeight: '800' },
                                ]}
                              >
                                {n}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  </View>
                  <View style={styles.flashBaselineSpacer} />
                </View>
                <View style={styles.flashBaselineBottomBar}>
                  <View style={[styles.progressBarTrack, styles.flashBaselineProgressTrack]}>
                    <Animated.View
                      style={[
                        styles.progressBarFill,
                        {
                          width: progressBarWidth,
                          backgroundColor: baselinePillarColor,
                        },
                      ]}
                    />
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.primaryBtn,
                      styles.flashBaselineNextBtn,
                      !scoreReady && styles.primaryBtnDisabled,
                    ]}
                    onPress={nextFlashCard}
                    disabled={!scoreReady}
                  >
                    <Text style={styles.primaryBtnText}>{isLastFlash ? 'Finish' : 'Next'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          }

          return (
            <View style={styles.centered}>
              {dots}
              <Text style={styles.flashTapHint}>{flashCardFlipped ? '' : 'Tap to flip'}</Text>
              <TouchableOpacity activeOpacity={0.9} onPress={flipCard} style={styles.flashCardWrapper}>
                <Animated.View
                  style={[
                    styles.flashCard,
                    {
                      borderColor: progressBarColor,
                      borderTopWidth: 2,
                      shadowColor: progressBarColor,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.25,
                      shadowRadius: 20,
                      elevation: 8,
                      transform: [{ perspective: 1000 }, { rotateY: flipFrontInterpolate }],
                      backfaceVisibility: 'hidden',
                    },
                  ]}
                >
                  <Text style={styles.flashCardFrontText}>{card.front}</Text>
                </Animated.View>

                <Animated.View
                  style={[
                    styles.flashCard,
                    styles.flashCardBack,
                    {
                      borderColor: progressBarColor,
                      borderTopWidth: 2,
                      shadowColor: progressBarColor,
                      shadowOffset: { width: 0, height: 0 },
                      shadowOpacity: 0.25,
                      shadowRadius: 20,
                      elevation: 8,
                      transform: [{ perspective: 1000 }, { rotateY: flipBackInterpolate }],
                      backfaceVisibility: 'hidden',
                    },
                  ]}
                >
                  <Text style={styles.flashCardBackText}>{card.back}</Text>
                </Animated.View>
              </TouchableOpacity>

              {progressNode}
              {nextBtn}
            </View>
          );
        })()}

        {/* Block-mode: tap-through text — Duolingo-style tap/swipe to advance */}
        {showPlayingChrome && lesson && hasBlocks && isTapThroughBlock && (() => {
          const ttBlock = currentBlock as TapThroughTextBlock;
          const paragraph = ttBlock.paragraphs[tapThroughIndex] ?? '';
          const isLast = tapThroughIndex >= ttBlock.paragraphs.length - 1;
          return (
            <View
              style={styles.tapThroughContainer}
              {...tapThroughPanResponder.panHandlers}
            >
              {/* Dots: sit at a fixed position determined by paddingTop on the container.
                  They are NOT inside a centering wrapper so text height never moves them. */}
              <View style={styles.tapThroughDots}>
                {ttBlock.paragraphs.map((_, i) => {
                  const stripe = pickMacColor(
                    isMultiMac ? macAccentColorsRaw : undefined,
                    catColor,
                    i,
                  );
                  return (
                    <View
                      key={i}
                      style={[
                        styles.stepDot,
                        i === tapThroughIndex
                          ? { backgroundColor: stripe, width: 18 }
                          : i < tapThroughIndex
                            ? { backgroundColor: stripe + '60' }
                            : { backgroundColor: colors.ringTrack },
                      ]}
                    />
                  );
                })}
              </View>

              {/* Text flows directly below the fixed-position dots */}
              <Animated.Text
                style={[
                  styles.tapThroughText,
                  { opacity: textFade, transform: [{ translateX: tapThroughSlideX }] },
                ]}
              >
                {paragraph}
              </Animated.Text>

              {/* Hint absolutely pinned so it never reflows layout */}
              <View style={styles.tapThroughHintRow}>
                <Text style={[styles.tapThroughHint, { color: progressBarColor + 'aa' }]}>
                  {isLast ? 'Begin Exercise' : 'Tap to continue'}
                </Text>
              </View>

              <View style={styles.tapThroughProgressWrap}>
                <View style={styles.progressBarTrack}>
                  <Animated.View
                    style={[
                      styles.progressBarFill,
                      { width: progressBarWidth, backgroundColor: progressBarColor },
                    ]}
                  />
                </View>
              </View>
            </View>
          );
        })()}

        {/* Component-based interactive blocks */}
        {showPlayingChrome && lesson && hasBlocks && isComponentBlock && (() => {
          const block = currentBlock!;
          // Inline the advance logic here rather than delegating through
          // advanceBlock → startBlock, which captures a stale startBlock
          // reference when advanceBlock is memoised without it as a dep.
          const handleComplete = (collectedText: string) => {
            if (collectedText.trim()) {
              journalPartsRef.current.push(collectedText.trim());
              if (isRoadRef.current) {
                // Components already render their entries as readable plain text.
                roadAnswersRef.current.set(blockIndexRef.current, {
                  type: block.type,
                  answer: collectedText.trim(),
                });
              }
            }
            try { ambientPlayer.pause(); } catch { /* noop */ }

            const nextIdx = blockIndexRef.current + 1;
            const allBlocks = lessonRef.current?.content_blocks?.blocks ?? [];
            blockIndexRef.current = nextIdx;

            if (nextIdx >= allBlocks.length) {
              sessionActive.current = false;
              stopAllTimers();
              completeLesson();
              return;
            }

            animateBlockCompletionAndReset();

            // If transitioning to a journal_prompt, surface all accumulated exercise
            // answers as context (matches what completeLesson saves from journalPartsRef).
            const nextBlock = allBlocks[nextIdx];
            if (nextBlock?.type === 'journal_prompt') {
              const accumulated = journalPartsRef.current.join('\n\n---\n\n');
              setJournalExerciseContext(accumulated.trim() ? accumulated : '');
            }

            // Mirror advanceBlock: update state index then delegate all
            // block-type-specific setup (including journal_prompt → block_journal)
            // to startBlock, which already handles every block type correctly.
            // Defer startBlock by one frame so React can flush setBlockIndex
            // before audio player hooks update (prevents the voiceover stall
            // when transitioning from a component block).
            setBlockIndex(nextIdx);
            requestAnimationFrame(() => startBlock(nextIdx));
          };
          if (block.type === 'prompt_cards') {
            return (
              <PromptCards
                key={blockIndex}
                cards={block.cards}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                onIndexChange={setPromptCardsIndex}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'bubble_sort') {
            return (
              <BubbleSortExercise
                key={blockIndex}
                entryInstruction={block.entry_instruction}
                entryDoneLabel={block.entry_done_label}
                discardInstruction={block.discard_instruction}
                canRestore={block.can_restore}
                actionPrompt={block.action_prompt}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'two_column_sort') {
            return (
              <TwoColumnSortExercise
                key={blockIndex}
                columns={block.columns}
                minPerColumn={block.min_per_column}
                closeColumnId={block.close_column_id}
                actionPrompt={block.action_prompt}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'list_builder') {
            return (
              <ListBuilderExercise
                key={blockIndex}
                prompts={block.prompts}
                minEntries={block.min_entries}
                minEntrySeconds={block.min_entry_seconds}
                summaryHeader={block.summary_header}
                summaryHoldSeconds={block.summary_hold_seconds}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'countdown_timer') {
            return (
              <CountdownTimerExercise
                key={blockIndex}
                durationSeconds={block.duration_seconds}
                taskList={block.task_list}
                completionMessage={block.completion_message}
                completionHoldSeconds={block.completion_hold_seconds}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                suspendForBackground={phase === 'paused_background'}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'physiological_sigh') {
            if (breathWaiting) return null;
            return (
              <PhysiologicalSighExercise
                key={blockIndex}
                firstInhaleSeconds={block.first_inhale_seconds}
                sneakInhaleSeconds={block.sneak_inhale_seconds}
                exhaleSeconds={block.exhale_seconds}
                phaseCues={block.phase_cues}
                doneLabel={block.done_label ?? 'Done'}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                suspendForBackground={phase === 'paused_background'}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'multi_field_entry') {
            return (
              <MultiFieldEntryExercise
                key={blockIndex}
                header={block.header}
                fields={block.fields}
                submitLabel={block.submit_label ?? 'Save'}
                summaryHeader={block.summary_header}
                continueLabel={block.continue_label ?? 'Continue'}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'multi_select') {
            return (
              <MultiSelectExercise
                key={blockIndex}
                prompt={block.prompt}
                options={block.options}
                confirmLabel={block.confirm_label ?? 'Confirm'}
                minSelect={block.min_select ?? 0}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'examples_with_entry') {
            return (
              <ExamplesWithEntryExercise
                key={blockIndex}
                examplesHeader={block.examples_header ?? ''}
                examples={block.examples}
                inputPrompt={block.input_prompt}
                submitLabel={block.submit_label ?? 'Save'}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                onComplete={handleComplete}
              />
            );
          }
          if (block.type === 'anchor_entry') {
            return (
              <AnchorEntryExercise
                key={blockIndex}
                entryPrompt={block.entry_prompt}
                saveLabel={block.save_label ?? 'Save'}
                holdPrompt={block.hold_prompt}
                continueLabel={block.continue_label ?? 'Continue'}
                catColor={catColor}
                accentColors={isMultiMac ? macAccentColorsRaw : undefined}
                onComplete={handleComplete}
              />
            );
          }
          return null;
        })()}

        {/* Progress bar for component-based blocks (they have no internal bar) */}
        {showPlayingChrome && lesson && hasBlocks && isComponentBlock && (
          <View style={styles.componentProgressWrap}>
            <View style={styles.progressBarTrack}>
              <Animated.View
                style={[
                  styles.progressBarFill,
                  { width: progressBarWidth, backgroundColor: progressBarColor },
                ]}
              />
            </View>
          </View>
        )}

        {/* Legacy flat-mode playing */}
        {showPlayingChrome && lesson && !hasBlocks && (
          <View style={styles.centered}>
            <View style={styles.timerContainer}>
              <Text style={styles.timerText}>{formatTime(legacyDisplayElapsed)}</Text>
              <Text style={styles.timerTotal}>/ {formatTime(legacyTotal)}</Text>
            </View>
            {hasLegacyVoiceover && !audioStatus.isLoaded && (
              <Text style={styles.bufferingHint}>Loading audio…</Text>
            )}
            <View style={styles.progressBarTrack}>
              <Animated.View
                style={[
                  styles.progressBarFill,
                  { width: progressBarWidth, backgroundColor: progressBarColor },
                ]}
              />
            </View>
            {lesson.on_screen_text && (
              <Text style={styles.onScreenText}>{lesson.on_screen_text}</Text>
            )}
          </View>
        )}

        {phase === 'block_journal' && lesson && (
          <View style={[styles.journalKeyboardRoot, { backgroundColor: colors.background }]}>
            <ScrollView
              ref={lessonJournalScrollRef}
              automaticallyAdjustKeyboardInsets
              onScroll={(e) => {
                lessonJournalScrollYRef.current = e.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={16}
              contentContainerStyle={[
                styles.reflectionContent,
                { paddingBottom: spacing.lg + insets.bottom + 12 },
              ]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            >
              <Ionicons
                name="create-outline"
                size={48}
                color={colors.accentLight}
                style={{ alignSelf: 'center', marginBottom: spacing.md }}
              />
              <Text style={styles.reflectionTitle}>Journal</Text>
              {journalExerciseContext ? (
                <View style={styles.journalContextCard}>
                  <FormattedJournalBody body={journalExerciseContext} />
                </View>
              ) : null}
              <Text style={styles.reflectionPrompt}>{onScreenText}</Text>
              <TextInput
                style={styles.journalInput}
                placeholder="Write your reflection..."
                placeholderTextColor={colors.textMuted}
                value={journalText}
                onChangeText={setJournalText}
                multiline
                scrollEnabled={false}
                enterKeyHint="enter"
                returnKeyLabel={Platform.OS === 'android' ? 'Enter' : undefined}
                autoCorrect
                spellCheck
                autoFocus
                onFocus={() =>
                  scheduleScrollFooterAboveKeyboard(
                    lessonJournalScrollRef,
                    lessonJournalFooterRef,
                    lessonJournalScrollYRef,
                  )
                }
                onContentSizeChange={() =>
                  scheduleScrollFooterAboveKeyboard(
                    lessonJournalScrollRef,
                    lessonJournalFooterRef,
                    lessonJournalScrollYRef,
                  )
                }
              />
              <View ref={lessonJournalFooterRef} collapsable={false}>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleBlockJournalContinue}
                  disabled={submitting}
                >
                  <Text style={styles.primaryBtnText}>
                    {journalText.trim().length > 0 ? 'Save & Finish' : 'Skip & Finish'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        )}

        {phase === 'reflection' && lesson && (
          <View style={[styles.journalKeyboardRoot, { backgroundColor: colors.background }]}>
            <ScrollView
              ref={lessonJournalScrollRef}
              automaticallyAdjustKeyboardInsets
              onScroll={(e) => {
                lessonJournalScrollYRef.current = e.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={16}
              contentContainerStyle={[
                styles.reflectionContent,
                { paddingBottom: spacing.lg + insets.bottom + 12 },
              ]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            >
              <Ionicons
                name="checkmark-circle"
                size={48}
                color={colors.success}
                style={{ alignSelf: 'center', marginBottom: spacing.md }}
              />
              <Text style={styles.reflectionTitle}>Nice work</Text>
              {lesson.reflection_prompt && (
                <>
                  <Text style={styles.reflectionPrompt}>{lesson.reflection_prompt}</Text>
                  <TextInput
                    style={styles.journalInput}
                    placeholder="Write your reflection..."
                    placeholderTextColor={colors.textMuted}
                    value={journalText}
                    onChangeText={setJournalText}
                    multiline
                    scrollEnabled={false}
                    enterKeyHint="enter"
                    returnKeyLabel={Platform.OS === 'android' ? 'Enter' : undefined}
                    autoCorrect
                    spellCheck
                    autoFocus
                    onFocus={() =>
                      scheduleScrollFooterAboveKeyboard(
                        lessonJournalScrollRef,
                        lessonJournalFooterRef,
                        lessonJournalScrollYRef,
                      )
                    }
                    onContentSizeChange={() =>
                      scheduleScrollFooterAboveKeyboard(
                        lessonJournalScrollRef,
                        lessonJournalFooterRef,
                        lessonJournalScrollYRef,
                      )
                    }
                  />
                </>
              )}
              <View ref={lessonJournalFooterRef} collapsable={false}>
                <TouchableOpacity style={styles.primaryBtn} onPress={completeLesson} disabled={submitting}>
                  {submitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {journalText.trim().length > 0 ? 'Save & Finish' : 'Finish'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        )}

        {phase === 'completing' && (
          <View style={styles.centered}>
            <ActivityIndicator color={colors.accent} size="large" />
            <Text style={styles.completingText}>Saving progress...</Text>
          </View>
        )}

        {phase === 'done' && lesson && (
          <View style={styles.centered}>
            <ConfettiBurst burstKey={confettiKey} colors={CONFETTI_COLORS} count={48} />

            <View style={styles.trophyStage}>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.trophyShockwaveRing,
                  {
                    opacity: trophyShockwave.interpolate({
                      inputRange: [0, 0.2, 1],
                      outputRange: [0, 0.55, 0],
                    }),
                    transform: [
                      {
                        scale: trophyShockwave.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.82, 1.58],
                        }),
                      },
                    ],
                  },
                ]}
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.trophyHaloRing,
                  {
                    opacity: glowPulse.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.28, 0.65],
                    }),
                    transform: [
                      {
                        scale: glowPulse.interpolate({
                          inputRange: [0, 1],
                          outputRange: [1, 1.1],
                        }),
                      },
                    ],
                  },
                ]}
              />
              <Animated.View style={{ opacity: doneAnim1, transform: [{ scale: doneScale }] }}>
                <View style={styles.trophyGlow}>
                  <Ionicons name="trophy" size={74} color={colors.accentLight} />
                </View>
              </Animated.View>
            </View>

            <Animated.View
              style={{
                opacity: doneAnim2,
                alignItems: 'center' as const,
                transform: [
                  {
                    translateY: doneAnim2.interpolate({
                      inputRange: [0, 1],
                      outputRange: [12, 0],
                    }),
                  },
                ],
              }}
            >
              <Text style={styles.doneTitle}>Workout Complete</Text>
              <Text style={styles.doneSub}>{lesson.title}</Text>
              {lesson.program_id &&
              typeof lesson.program_day === 'number' &&
              typeof lesson.program_total_days === 'number' &&
              lesson.program_total_days > 0 ? (
                <Text style={styles.doneProgramDay}>
                  Day {lesson.program_day} of {lesson.program_total_days} complete
                </Text>
              ) : null}
              {journalSaveFailed && (
                <Text style={styles.journalSaveNotice}>
                  Your journal entry couldn't be saved, but your workout is recorded.
                </Text>
              )}
            </Animated.View>

            <View style={styles.doneRingsSlot}>
            {doneScores ? (
              <Animated.View
                style={[
                  styles.doneRingsRow,
                  {
                    opacity: doneAnim3,
                    transform: [
                      {
                        translateY: doneAnim3.interpolate({
                          inputRange: [0, 1],
                          outputRange: [12, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                {isRoad ? (() => {
                  // One R Score ring: mean of the same "before" and "after" scores the MAC rings use.
                  const rOf = (s: { mindfulness: number; acceptance: number; commitment: number }) =>
                    Math.round((s.mindfulness + s.acceptance + s.commitment) / 3);
                  const beforeScores = {
                    mindfulness: 0,
                    acceptance: 0,
                    commitment: 0,
                  };
                  for (const cat of MAC_ORDER) {
                    const d = doneDeltas?.[cat];
                    beforeScores[cat] = Math.max(0, d && d.amount > 0 ? doneScores[cat] - d.amount : doneScores[cat]);
                  }
                  return (
                    <RScoreCelebration
                      before={rOf(beforeScores)}
                      after={rOf(doneScores)}
                      delayMs={RING_GAIN_DELAY_MS}
                    />
                  );
                })() : MAC_ORDER.map((cat) => {
                  const delta = doneDeltas?.[cat];
                  const after = doneScores[cat];
                  const base = delta && delta.amount > 0 ? after - delta.amount : after;
                  return (
                    <ProgressRing
                      key={cat}
                      size={80}
                      strokeWidth={6}
                      percentage={Math.max(0, base)}
                      label={cat.charAt(0).toUpperCase() + cat.slice(1)}
                      delta={delta && delta.amount > 0 ? delta : null}
                      ringColor={MAC_COLORS[cat]}
                      deltaDelayMs={RING_GAIN_DELAY_MS}
                    />
                  );
                })}
              </Animated.View>
            ) : doneDeltas && Object.keys(doneDeltas).length > 0 && (
              <Animated.View
                style={[
                  styles.doneDeltaRow,
                  {
                    opacity: doneAnim3,
                    transform: [
                      {
                        translateY: doneAnim3.interpolate({
                          inputRange: [0, 1],
                          outputRange: [12, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                {Object.entries(doneDeltas).map(([cat, d]) => (
                  <View key={cat} style={styles.doneDeltaBadge}>
                    <View
                      style={[
                        styles.doneDeltaDot,
                        {
                          backgroundColor: (MAC_ORDER as readonly string[]).includes(cat)
                            ? MAC_COLORS[cat as MacCategory]
                            : colors.accentLight,
                        },
                      ]}
                    />
                    <Text style={styles.doneDeltaCat}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</Text>
                    <Text style={[styles.doneDeltaValue, { color: d.amount >= 0 ? colors.success : colors.error }]}>
                      {d.amount >= 0 ? '+' : ''}{(Math.round(d.amount * 10) / 10).toFixed(1)}
                    </Text>
                  </View>
                ))}
              </Animated.View>
            )}
            </View>

            <Animated.View
              style={{
                opacity: doneAnim4,
                marginTop: spacing.sm,
                transform: [
                  {
                    translateY: doneAnim4.interpolate({
                      inputRange: [0, 1],
                      outputRange: [10, 0],
                    }),
                  },
                ],
              }}
            >
              <TouchableOpacity
                style={[styles.primaryBtn, continueLocked && { opacity: 0.7 }]}
                onPress={() => void continueFromTrophy()}
                disabled={continueLocked}
              >
                <Text style={styles.primaryBtnText}>Continue</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confettiReplayBtn, confettiCoolingDown && { opacity: 0.2 }]}
                onPress={() => {
                  if (!fireConfetti()) return;
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  playBundledSfx(confettiPopPlayerRef.current, 0.8);
                }}
                disabled={confettiCoolingDown}
                hitSlop={10}
                accessibilityLabel="Throw confetti again"
              >
                <MaterialCommunityIcons name="party-popper" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </Animated.View>
          </View>
        )}

        {phase === 'pack_congrats' && lesson && (
          <View style={styles.centered}>
            <Animated.View
              style={{
                opacity: packCongratsHero,
                transform: [{ scale: packCongratsHeroScale }],
                alignItems: 'center' as const,
              }}
            >
              <Animated.View style={{ transform: [{ scale: packCongratsPulse }] }}>
                <View style={styles.packCongratsRingWrap}>
                  <Animated.View
                    style={{
                      transform: [{
                        rotate: packCongratsSpin.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0deg', '360deg'],
                        }),
                      }],
                    }}
                  >
                    <MacAlternatingRing
                      size={168}
                      strokeWidth={10}
                      colors={MAC_ORDER.map((cat) => MAC_COLORS[cat])}
                    />
                  </Animated.View>
                  <View style={styles.packCongratsRingCore} pointerEvents="none">
                    <MaterialCommunityIcons name="bullseye-arrow" size={40} color={colors.accentLight} />
                  </View>
                </View>
              </Animated.View>
            </Animated.View>

            <Animated.View style={{ opacity: packCongratsCopy, alignItems: 'center' as const }}>
              <Text style={styles.packCongratsEyebrow}>PACK COMPLETE</Text>
              <Text style={styles.packCongratsTitle}>Congratulations</Text>
              <Text style={styles.packCongratsSub} numberOfLines={3}>
                {packComplete?.title || lesson.program_title
                  ? `You finished ${packComplete?.title ?? lesson.program_title}`
                  : 'You finished this lesson pack'}
              </Text>
            </Animated.View>

            <Animated.View style={[styles.packCongratsMacRow, { opacity: packCongratsMac }]}>
              {MAC_ORDER.map((cat) => (
                <View
                  key={cat}
                  style={[
                    styles.packCongratsMacBadge,
                    {
                      borderColor: MAC_COLORS[cat],
                      backgroundColor: `${MAC_COLORS[cat]}22`,
                    },
                  ]}
                >
                  <Text style={[styles.packCongratsMacLetter, { color: MAC_COLORS[cat] }]}>
                    {MAC_LETTER[cat]}
                  </Text>
                </View>
              ))}
            </Animated.View>

            <Animated.View style={{ opacity: packCongratsBtn, marginTop: spacing.sm }}>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={continueFromPackCongrats}
              >
                <Text style={styles.primaryBtnText}>Continue</Text>
              </TouchableOpacity>
            </Animated.View>
          </View>
        )}

        {phase === 'streak' && (
          <View style={styles.centered}>
            <Animated.View style={{ opacity: streakAnim1, transform: [{ scale: streakScale }], alignItems: 'center' as const }}>
              <View style={styles.streakGlow}>
                <Ionicons name="flame" size={80} color="#f59e0b" />
              </View>
              <Text style={styles.streakCount}>{streakCount}</Text>
              <Text style={styles.streakLabel}>
                {streakCount === 1 ? 'Day Streak' : 'Day Streak'}
              </Text>
            </Animated.View>
            <Animated.View style={{ opacity: streakAnim2, alignItems: 'center' as const, marginTop: spacing.lg }}>
              <View style={styles.streakWeekRow}>
                {streakWeekStrip(streakCount, streakActiveDates).map((d, i) => (
                  <View key={i} style={styles.streakWeekDay}>
                    <View
                      style={[
                        styles.streakWeekDot,
                        d.lit && styles.streakWeekDotLit,
                        d.today && styles.streakWeekDotToday,
                      ]}
                    >
                      {d.lit ? <Ionicons name="flame" size={14} color="#1A1A1B" /> : null}
                    </View>
                    <Text style={[styles.streakWeekLetter, d.today && styles.streakWeekLetterToday]}>
                      {d.letter}
                    </Text>
                  </View>
                ))}
              </View>
              {openedAsDailyWorkout &&
              lesson?.program_id &&
              typeof lesson.program_day === 'number' &&
              typeof lesson.program_total_days === 'number' &&
              lesson.program_day < lesson.program_total_days ? (
                <Text style={styles.streakUpNext}>
                  Up next: Day {lesson.program_day + 1} of {lesson.program_total_days}
                </Text>
              ) : null}
              {reminderOffer === 'on' ? (
                <Text style={styles.streakReminderOn}>
                  {reminderTimeLabel ? `Reminder set for ${reminderTimeLabel}. See you tomorrow.` : 'Reminder set. See you tomorrow.'}
                </Text>
              ) : reminderOffer !== 'hidden' ? (
                <TouchableOpacity
                  style={[styles.streakReminderBtn, reminderOffer === 'busy' && { opacity: 0.6 }]}
                  onPress={openStreakReminderPicker}
                  disabled={reminderOffer === 'busy'}
                >
                  <Ionicons name="notifications-outline" size={16} color={colors.accentLight} />
                  <Text style={styles.streakReminderBtnText}>
                    {reminderOffer === 'busy' ? 'Setting up…' : 'Remind me tomorrow'}
                  </Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[styles.primaryBtn, { marginTop: spacing.xl }]}
                onPress={leaveLessonAfterCelebration}
              >
                <Text style={styles.primaryBtnText}>Done</Text>
              </TouchableOpacity>
              {reminderPickerVisible && (
                <Modal visible transparent animationType="fade" onRequestClose={() => setReminderPickerVisible(false)}>
                  <View style={styles.reminderOverlay}>
                    <TouchableOpacity
                      style={StyleSheet.absoluteFill}
                      activeOpacity={1}
                      onPress={() => setReminderPickerVisible(false)}
                      accessibilityLabel="Close reminder picker"
                    />
                    <View style={[styles.reminderSheet, { paddingBottom: 36 + insets.bottom }]}>
                      <Text style={styles.reminderTitle}>When should we remind you?</Text>
                      <Text style={styles.reminderBody}>
                        Pick a time and we{"'"}ll remind you about that day{"'"}s session.
                      </Text>
                      <View style={styles.reminderPickerWrap}>
                        <DateTimePicker
                          value={reminderTime}
                          mode="time"
                          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                          textColor={colors.textPrimary}
                          onChange={(_event: unknown, selected?: Date) => {
                            if (selected) setReminderTime(selected);
                          }}
                        />
                      </View>
                      <TouchableOpacity style={styles.primaryBtn} onPress={() => void saveStreakReminder()}>
                        <Text style={styles.primaryBtnText}>Set reminder</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.secondaryBtn} onPress={() => setReminderPickerVisible(false)}>
                        <Text style={styles.secondaryBtnText}>Cancel</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </Modal>
              )}
            </Animated.View>
          </View>
        )}

        {phase === 'pack_complete' && (
          <View style={styles.journalKeyboardRoot}>
            <ScrollView
              ref={lessonJournalScrollRef}
              automaticallyAdjustKeyboardInsets
              onScroll={(e) => {
                lessonJournalScrollYRef.current = e.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={16}
              contentContainerStyle={[
                styles.packCompleteContent,
                { paddingBottom: spacing.lg + insets.bottom + 12 },
              ]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
            >
              <View style={styles.packPhotoWrap}>
                {packComplete?.coverImage || (lesson?.coach && coachAvatarSource(lesson.coach)) ? (
                  <Image
                    source={
                      packComplete?.coverImage
                        ? { uri: packComplete.coverImage }
                        : coachAvatarSource(lesson!.coach!)!
                    }
                    style={styles.packPhoto}
                    resizeMode="cover"
                  />
                ) : (
                  <Image source={GRANT_PHOTO} style={styles.packPhoto} resizeMode="cover" />
                )}
              </View>

              <Text style={styles.packCompleteTitle} numberOfLines={3}>
                {packComplete?.title
                  ? `You finished ${packComplete.title}`
                  : 'You finished the program'}
              </Text>

              <View style={styles.packFeedbackBlock}>
                <Text style={styles.packFeedbackLabel}>WE'D LOVE YOUR FEEDBACK</Text>
                <TextInput
                  style={[styles.journalInput, styles.packFeedbackInput]}
                  placeholder={
                    packComplete?.title
                      ? `What did you think of ${packComplete.title}?`
                      : 'What did you think of this program?'
                  }
                  placeholderTextColor={colors.textMuted}
                  value={packFeedbackText}
                  onChangeText={(t) => {
                    setPackFeedbackText(t);
                    if (packFeedbackError) setPackFeedbackError('');
                  }}
                  multiline
                  scrollEnabled={false}
                  editable={!packFeedbackSaving}
                  maxLength={2000}
                  onFocus={() =>
                    scheduleScrollFooterAboveKeyboard(
                      lessonJournalScrollRef,
                      lessonJournalFooterRef,
                      lessonJournalScrollYRef,
                    )
                  }
                  onContentSizeChange={() =>
                    scheduleScrollFooterAboveKeyboard(
                      lessonJournalScrollRef,
                      lessonJournalFooterRef,
                      lessonJournalScrollYRef,
                    )
                  }
                />
                {packFeedbackError ? (
                  <Text style={styles.packFeedbackErrorText}>{packFeedbackError}</Text>
                ) : null}
              </View>

              <View
                ref={lessonJournalFooterRef}
                collapsable={false}
                style={{ width: '100%', marginTop: spacing.lg }}
              >
                <TouchableOpacity
                  style={[styles.primaryBtn, packFeedbackSaving && { opacity: 0.5 }]}
                  disabled={packFeedbackSaving}
                  onPress={() => commitPackFeedback(() => { void continueAfterCelebration(); })}
                >
                  <Text style={styles.primaryBtnText}>
                    {packFeedbackSaving ? 'Sending...' : 'Continue'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        )}

        {phase === 'paused_background' && (
          <View style={styles.osPauseOverlay} pointerEvents="auto">
            <View style={styles.osPauseCard}>
              <Ionicons name="pause-circle-outline" size={48} color={colors.textMuted} />
              <Text style={styles.osPauseTitle}>Paused</Text>
              <Text style={styles.osPauseSub}>
                You left the app briefly. Tap Continue to pick up where you left off.
              </Text>
              <TouchableOpacity style={styles.primaryBtn} onPress={resumeFromOsBackgroundPause}>
                <Text style={styles.primaryBtnText}>Continue</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.osPauseExitBtn}
                onPress={exitFromPausedOsOverlay}
                hitSlop={{ top: 8, bottom: 8, left: 16, right: 16 }}
              >
                <Text style={styles.osPauseExitText}>Exit lesson</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* ── Pack rating modal ───────────────────────────────────────────────
            First-time only. Shown after trophy → pack congrats, when
            pack_complete begins. No dismiss until the user submits stars.     */}
        <Modal
          visible={packRatingVisible}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => {}}
        >
          <View style={styles.ratingOverlay}>
            <View style={styles.ratingCard}>
              <Text style={styles.ratingTitle}>Rate this program</Text>
              <Text style={styles.ratingSubtitle}>
                {packComplete?.title ? packComplete.title : 'How did we do?'}
              </Text>
              <View style={styles.ratingStarsRow}>
                {([1, 2, 3, 4, 5] as const).map((n) => (
                  <TouchableOpacity
                    key={n}
                    onPress={() => {
                      setPackRatingSelected(n);
                      setPackRatingError('');
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons
                      name={n <= (packRatingSelected ?? 0) ? 'star' : 'star-outline'}
                      size={52}
                      color={n <= (packRatingSelected ?? 0) ? '#FACC15' : colors.textMuted}
                    />
                  </TouchableOpacity>
                ))}
              </View>
              {packRatingError ? (
                <Text style={styles.ratingErrorText}>{packRatingError}</Text>
              ) : null}
              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  styles.ratingSubmitBtn,
                  (!packRatingSelected || packRatingSubmitting) && { opacity: 0.4 },
                ]}
                disabled={!packRatingSelected || packRatingSubmitting}
                onPress={async () => {
                  if (!packRatingSelected || packRatingSubmitting) return;
                  setPackRatingSubmitting(true);
                  setPackRatingError('');
                  const { error } = await apiFetch('/program-rating', {
                    method: 'POST',
                    body: {
                      rating: packRatingSelected,
                      ...(lessonRef.current?.program_id
                        ? { program_id: lessonRef.current.program_id }
                        : {}),
                      ...(packComplete?.title ? { program_name: packComplete.title } : {}),
                    },
                  });
                  setPackRatingSubmitting(false);
                  if (error) {
                    setPackRatingError('Could not save — please try again.');
                    return;
                  }
                  setPackRatingVisible(false);
                }}
              >
                <Text style={styles.primaryBtnText}>
                  {packRatingSubmitting ? 'Saving…' : 'Submit'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  /** Block journal / reflection: avoid stacking KeyboardAvoidingView + manual keyboard padding (black gap above IME). */
  journalKeyboardRoot: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  topBarCenter: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 4,
  },
  pauseBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catBadge: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  catBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  catBadgeMulti: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    minWidth: 32,
    alignItems: 'center',
  },
  catBadgeTextMulti: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  readyRoot: {
    flex: 1,
  },
  readyScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  readyCard: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  readyTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 28,
    marginBottom: spacing.md,
  },
  readyProgramLine: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: -spacing.sm,
  },
  coachCard: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  coachHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  coachAvatarRing: {
    width: 56,
    height: 56,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'rgba(167, 139, 250, 0.4)',
    overflow: 'hidden',
  },
  coachAvatarImg: {
    width: '100%' as any,
    height: '100%' as any,
  },
  coachAvatarPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  coachAboutLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.3,
    marginBottom: 2,
  },
  coachName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    lineHeight: 20,
  },
  coachBio: {
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 21,
    marginTop: spacing.md,
  },
  coachLongBioSection: {
    marginTop: spacing.md,
  },
  coachAboutMeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  coachAboutMeLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  coachActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: spacing.md,
  },
  coachOfferBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
    paddingVertical: 13,
    paddingHorizontal: 8,
    marginTop: spacing.md,
  },
  coachOfferBtnFlex: {
    flex: 1,
    marginTop: 0,
  },
  coachOfferBtnStandalone: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
    paddingVertical: 13,
    paddingHorizontal: 8,
    marginTop: spacing.md,
  },
  coachOfferBtnText: {
    width: '100%',
    fontSize: 14,
    fontWeight: '700',
    color: colors.accentLight,
    letterSpacing: 0.2,
    textAlign: 'center',
    lineHeight: 18,
  },
  readyTagline: {
    fontSize: 14,
    fontWeight: '400',
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
    marginTop: spacing.sm,
    marginBottom: 0,
    paddingHorizontal: spacing.xs,
  },
  readyDescWrap: {
    marginTop: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  readyDesc: {
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: spacing.xs,
  },
  readyBeginBtn: {
    width: '100%',
    marginTop: spacing.xl,
    alignSelf: 'stretch',
  },
  blockText: {
    fontSize: 22,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 32,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.xl,
  },
  // Upcoming words stay readable. Spoken words come up to full white.
  captionWordOn: {
    color: colors.textPrimary,
  },
  captionWordOff: {
    color: 'rgba(242, 242, 247, 0.40)',
  },
  exerciseStepDots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: spacing.lg,
  },
  stepDot: {
    height: 4,
    width: 8,
    borderRadius: 2,
  },
  exerciseCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 36,
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
    width: '100%',
    // Lock to 2-line coaching text + phase label so the card never jumps.
    // 2 × lineHeight(30) + marginTop(4) + phaseLabel(14) + 2 × paddingVertical(36) = 156.
    minHeight: 156,
    justifyContent: 'center',
    alignItems: 'center',
  },
  exerciseText: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 30,
  },
  // Phase indicator (Inhale / Exhale / Hold) at the top of the exercise card,
  // tinted with catColor inline. Prominent enough to read at a glance.
  exercisePhaseLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2,
    color: colors.textMuted,
    textAlign: 'center',
    textTransform: 'uppercase',
    lineHeight: 16,
  },
  // Fixed-height row for the INHALE / HOLD / EXHALE / HOLD label so the
  // card height never changes between phases.
  boxPhaseLabelRow: {
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  // Fixed-height container for the motivational cue text. 2 × lineHeight(30) =
  // 60 px. Text changes cross-fade within this fixed space, no layout shift.
  boxCueArea: {
    height: 60,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  exerciseOverlayText: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 26,
  },
  boxRepCounter: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.lg,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    zIndex: 10,
  },
  boxRepCounterText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  audioCue: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 34,
    marginBottom: spacing.lg,
  },
  audioCueBar: {
    width: 3,
    borderRadius: 1.5,
  },
  timerContainer: {
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  timerText: {
    fontSize: 56,
    fontWeight: '200',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  timerTotal: {
    fontSize: 16,
    color: colors.textMuted,
    marginTop: 4,
  },
  bufferingHint: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: spacing.md,
  },
  componentProgressWrap: {
    alignItems: 'center',
    paddingBottom: spacing.xl,
  },
  progressBarTrack: {
    width: '80%',
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.ringTrack,
    marginBottom: spacing.xl,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 2,
  },
  onScreenText: {
    fontSize: 17,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 26,
    paddingHorizontal: spacing.md,
  },
  reflectionContent: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
  },
  reflectionTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  reflectionPrompt: {
    fontSize: 16,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: spacing.lg,
  },
  journalContextCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    width: '100%',
  },
  journalContextText: {
    fontSize: 15,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  journalInput: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    color: colors.textPrimary,
    fontSize: 15,
    minHeight: 120,
    textAlignVertical: 'top',
    marginBottom: spacing.lg,
  },
  doneTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: spacing.lg,
  },
  doneSub: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  doneProgramDay: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.accentLight,
    letterSpacing: 0.4,
    textAlign: 'center' as const,
    marginTop: -spacing.sm,
    marginBottom: spacing.lg,
  },
  confettiReplayBtn: {
    alignSelf: 'center' as const,
    marginTop: spacing.lg,
    padding: 8,
    opacity: 0.45,
  },
  doneRingsSlot: {
    minHeight: 126,
    width: '100%' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  doneRingsRow: {
    flexDirection: 'row' as const,
    justifyContent: 'center' as const,
    gap: 16,
    marginBottom: spacing.lg,
  },
  journalSaveNotice: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center' as const,
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  trophyStage: {
    width: 140,
    height: 140,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  trophyShockwaveRing: {
    position: 'absolute' as const,
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 2,
    borderColor: colors.accentLight,
  },
  trophyHaloRing: {
    position: 'absolute' as const,
    width: 144,
    height: 144,
    borderRadius: 72,
    backgroundColor: 'rgba(155, 130, 212, 0.10)',
  },
  trophyGlow: {
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderWidth: 1.5,
    borderColor: 'rgba(167, 139, 250, 0.28)',
  },
  packCongratsRingWrap: {
    width: 168,
    height: 168,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginBottom: spacing.lg,
  },
  packCongratsRingCore: {
    position: 'absolute' as const,
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  packCongratsEyebrow: {
    fontSize: 12,
    fontWeight: '700' as const,
    letterSpacing: 2,
    color: colors.accentLight,
    marginTop: spacing.sm,
  },
  packCongratsTitle: {
    fontSize: 28,
    fontWeight: '800' as const,
    color: colors.textPrimary,
    marginTop: spacing.sm,
    textAlign: 'center' as const,
  },
  packCongratsSub: {
    fontSize: 16,
    fontWeight: '500' as const,
    color: colors.textSecondary,
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
    textAlign: 'center' as const,
    lineHeight: 22,
    paddingHorizontal: spacing.md,
  },
  packCongratsMacRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 14,
    marginBottom: spacing.lg,
  },
  packCongratsMacBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  packCongratsMacLetter: {
    fontSize: 22,
    fontWeight: '800' as const,
    letterSpacing: 0.5,
  },
  packCompleteContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  packPhotoWrap: {
    width: '100%',
    aspectRatio: 1.2,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  packPhoto: {
    width: '100%',
    height: '100%',
  },
  packCompleteTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    marginTop: spacing.lg,
    marginBottom: spacing.lg,
    lineHeight: 32,
  },
  packCtaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    width: '100%',
  },
  packCtaBtn: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 140,
    marginTop: 0,
    paddingHorizontal: 18,
  },
  packRepeatBtn: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 140,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  packRepeatBtnText: {
    color: colors.accentLight,
    fontSize: 16,
    fontWeight: '700',
  },
  packFeedbackInput: {
    minHeight: 72,
    marginBottom: spacing.sm,
  },
  packFeedbackBlock: {
    width: '100%',
  },
  packFeedbackLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: colors.textMuted,
    marginBottom: spacing.sm,
  },
  packFeedbackErrorText: {
    color: colors.error,
    fontSize: 13,
    marginBottom: spacing.sm,
  },
  packDoneBtn: {
    marginTop: spacing.md,
    paddingVertical: 10,
    alignSelf: 'center' as const,
  },
  packDoneText: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textMuted,
    textAlign: 'center' as const,
  },
  doneDeltaRow: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    justifyContent: 'center' as const,
    gap: 10,
    marginBottom: spacing.lg,
  },
  doneDeltaBadge: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  doneDeltaDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  doneDeltaCat: {
    fontSize: 13,
    fontWeight: '500' as const,
    color: colors.textSecondary,
  },
  doneDeltaValue: {
    fontSize: 14,
    fontWeight: '700' as const,
  },
  osPauseOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  osPauseCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  osPauseTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: spacing.lg,
    textAlign: 'center',
  },
  osPauseSub: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  osPauseExitBtn: {
    marginTop: spacing.xs,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
  },
  osPauseExitText: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textMuted,
    textAlign: 'center',
  },
  completingText: {
    color: colors.textMuted,
    fontSize: 14,
    marginTop: spacing.md,
  },
  errorText: {
    color: colors.error,
    fontSize: 14,
    textAlign: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  primaryBtn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 48,
    alignItems: 'center',
    minWidth: 200,
    marginTop: spacing.sm,
  },
  primaryBtnText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
  primaryBtnDisabled: {
    opacity: 0.42,
  },
  secondaryBtn: {
    marginTop: spacing.md,
    paddingVertical: 12,
    paddingHorizontal: 32,
  },
  secondaryBtnText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '500',
  },
  exerciseNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  exerciseNavBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exerciseNavBtnDisabled: {
    opacity: 0.35,
  },
  exerciseNextBtn: {
    marginTop: 0,
    minWidth: 160,
  },
  flashCardWrapper: {
    width: '100%',
    height: 200,
    marginBottom: spacing.lg,
  },
  flashCard: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  flashCardBack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  flashCardFrontText: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  flashCardBackText: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 30,
  },
  flashTapHint: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: spacing.sm,
    height: 18,
  },
  /** Day 3 baseline: full-height column — do not reuse `flashCard` (it uses `position: 'absolute'` and breaks layout). */
  flashBaselineOuter: {
    flex: 1,
    width: '100%',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  flashBaselineHeader: {
    flexShrink: 0,
    width: '100%',
    alignItems: 'center',
  },
  /** Tabs + prompt card (shrink-wrap height); spacer below pushes footer to bottom. */
  flashBaselineTopBlock: {
    flexShrink: 0,
    width: '100%',
    alignItems: 'stretch',
  },
  /**
   * Fills space between the prompt card and the bottom bar; paddingTop separates card from
   * scores. Spacer inside is capped so scores sit closer to the progress bar than to the card.
   */
  flashBaselineUpper: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    paddingTop: spacing.xl + spacing.md,
  },
  /**
   * Between scores and progress+Next. Capped so gap (scores → bar) stays smaller than
   * gap (description card → scores), while flex slack stays inside flashBaselineUpper.
   */
  flashBaselineSpacer: {
    flex: 1,
    minHeight: 0,
    maxHeight: 28,
    width: '100%',
  },
  flashBaselineScores: {
    flexShrink: 0,
    width: '100%',
  },
  flashBaselineBottomBar: {
    flexShrink: 0,
    width: '100%',
    alignItems: 'center',
  },
  flashBaselineMacTabs: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    marginBottom: spacing.lg,
    paddingHorizontal: 2,
  },
  flashBaselineMacTab: {
    flex: 1,
    maxWidth: 120,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flashBaselineMacTabLetter: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  flashCardBaselineShell: {
    alignSelf: 'stretch',
    width: '100%',
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    borderTopWidth: 2,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    overflow: 'hidden',
  },
  /** Caps height so long prompts scroll; shell wraps this instead of filling the screen. */
  flashCardBaselineScroll: {
    width: '100%',
    maxHeight: 236,
    flexGrow: 0,
  },
  flashCardBaselineScrollContent: {
    paddingBottom: spacing.md,
  },
  flashCardBaselineBody: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'left',
    lineHeight: 25,
  },
  flashBaselineProgressTrack: {
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
    alignSelf: 'center',
  },
  flashBaselineNextBtn: {
    marginTop: spacing.sm,
    alignSelf: 'center',
  },
  baselineScoreRows: {
    width: '100%',
    marginBottom: 0,
    gap: 8,
  },
  baselineScoreRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    paddingHorizontal: 2,
    gap: 6,
  },
  baselineScoreChip: {
    flex: 1,
    maxWidth: 52,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  baselineScoreChipText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  streakGlow: {
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.15)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  streakCount: {
    fontSize: 64,
    fontWeight: '900',
    color: colors.textPrimary,
    marginTop: spacing.lg,
  },
  streakLabel: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  streakWeekRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    marginBottom: spacing.lg,
  },
  streakWeekDay: {
    alignItems: 'center',
  },
  streakWeekDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakWeekDotLit: {
    backgroundColor: '#f59e0b',
    borderColor: '#f59e0b',
  },
  streakWeekDotToday: {
    borderWidth: 2,
    borderColor: '#fbbf24',
  },
  streakWeekLetter: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 6,
  },
  streakWeekLetterToday: {
    color: colors.textPrimary,
  },
  streakUpNext: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.accentLight,
    textAlign: 'center',
    marginTop: spacing.md,
  },
  streakReminderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.lg,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.4)',
  },
  streakReminderBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.accentLight,
  },
  reminderOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end' as const,
  },
  reminderSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 24,
    paddingTop: 24,
    alignItems: 'center' as const,
  },
  reminderTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  reminderBody: {
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 8,
  },
  reminderPickerWrap: {
    alignItems: 'center' as const,
    marginBottom: 12,
  },
  streakReminderOn: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.success,
    textAlign: 'center',
    marginTop: spacing.lg,
  },
  tapThroughContainer: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: 60,
    // paddingTop positions the dots at a fixed vertical location.
    // They are always at this distance from the top of the content area
    // regardless of how tall the paragraph text is.
    paddingTop: '66%',
  },
  tapThroughDots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 20,
    marginBottom: spacing.lg,
  },
  tapThroughText: {
    fontSize: 22,
    fontWeight: '500',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 34,
    width: '100%',
  },
  tapThroughHintRow: {
    position: 'absolute',
    bottom: spacing.xl,
    alignSelf: 'center',
    height: 20,
    justifyContent: 'center',
  },
  tapThroughProgressWrap: {
    position: 'absolute',
    bottom: spacing.xl + 28,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  tapThroughHint: {
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 0.5,
  },
  breathCircleWrapper: {
    width: 200,
    height: 200,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
  },
  breathRimOverlay: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 200,
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  breathCircle: {
    width: 200,
    height: 200,
    borderRadius: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  breathCountdown: {
    fontSize: 48,
    fontWeight: '200',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  breathPrepLabel: {
    marginBottom: spacing.lg,
  },
  breathPrepCount: {
    fontSize: 96,
    fontWeight: '200',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  breathPrepHint: {
    marginTop: spacing.md,
    marginBottom: spacing.xl,
    fontSize: 16,
    fontWeight: '500',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  // Body scan: row layout with zone dots on the left and text card on the right
  bodyScanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    width: '100%',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.xl,
  },
  bodyScanDots: {
    gap: 7,
    alignItems: 'center',
  },
  bodyScanDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  // Pack rating modal — JS-only dim (no expo-blur; that native view is
  // missing from the current binary and red-screens).
  ratingOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
  },
  ratingCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  ratingTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  ratingSubtitle: {
    fontSize: 15,
    color: colors.textMuted,
    textAlign: 'center',
  },
  ratingStarsRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginVertical: spacing.sm,
  },
  ratingSubmitBtn: {
    width: '100%',
    marginTop: spacing.sm,
  },
  ratingErrorText: {
    fontSize: 13,
    color: colors.error,
    textAlign: 'center',
  },
});
