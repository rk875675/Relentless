import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Local state for the Home goal-date prompts:
 * - "setup": no upcoming date set → ask for one, at most once every 3 weeks.
 * - "debrief": the saved date has passed → one quick survey per date.
 * - "edit": opened from the Home countdown pill; never auto-shown.
 * The date itself lives in `profiles.competition_date`; the optional details
 * (kind, name, target, sports) are kept on-device per user.
 * All gates fail closed (no prompt) when storage can't be read.
 */

export type GoalKind = 'competition' | 'goal';
export type GoalPromptMode = 'setup' | 'debrief';
export type GoalSheetMode = GoalPromptMode | 'edit';

export type GoalDetails = {
  kind: GoalKind;
  title: string;
  target: string;
  sports: string[];
};

export const GOAL_TITLE_MAX = 60;
export const GOAL_TARGET_MAX = 200;

const SETUP_COOLDOWN_MS = 21 * 24 * 60 * 60 * 1000;
/** Past dates older than this skip the debrief and fall through to setup. */
const DEBRIEF_MAX_DAYS_AGO = 14;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function ymdToUtcDay(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

const lastSetupKey = (userId: string) => `relentless:goal_prompt_last_shown:v2:${userId}`;
const debriefedKey = (userId: string) => `relentless:goal_debriefed_date:${userId}`;
const detailsKey = (userId: string) => `relentless:goal_details:v1:${userId}`;

export async function decideGoalPrompt(
  userId: string,
  goalDate: string | null,
  todayYmd: string,
): Promise<GoalPromptMode | null> {
  try {
    const date = goalDate && YMD_RE.test(goalDate) ? goalDate : null;
    if (date && date >= todayYmd) return null;
    if (date && date < todayYmd && ymdToUtcDay(todayYmd) - ymdToUtcDay(date) <= DEBRIEF_MAX_DAYS_AGO) {
      const debriefed = await AsyncStorage.getItem(debriefedKey(userId));
      if (debriefed !== date) return 'debrief';
    }
    const raw = await AsyncStorage.getItem(lastSetupKey(userId));
    const last = raw ? Number.parseInt(raw, 10) : Number.NaN;
    if (Number.isFinite(last) && Date.now() - last < SETUP_COOLDOWN_MS) return null;
    return 'setup';
  } catch {
    return null;
  }
}

/** Starts the 3-week cooldown. Also called on debrief so setup doesn't follow right after. */
export async function recordGoalPromptShown(userId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(lastSetupKey(userId), String(Date.now()));
  } catch {
    // Worst case the prompt is offered again next session.
  }
}

export async function recordGoalDebriefed(userId: string, goalDate: string): Promise<void> {
  try {
    await AsyncStorage.setItem(debriefedKey(userId), goalDate);
  } catch {
    // Worst case the survey is offered once more.
  }
}

export function emptyGoalDetails(sports: string[] = []): GoalDetails {
  return { kind: 'competition', title: '', target: '', sports };
}

/** Returns null when nothing (valid) is stored. */
export async function loadGoalDetails(userId: string): Promise<GoalDetails | null> {
  try {
    const raw = await AsyncStorage.getItem(detailsKey(userId));
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<GoalDetails> | null;
    if (!p || typeof p !== 'object') return null;
    return {
      kind: p.kind === 'goal' ? 'goal' : 'competition',
      title: typeof p.title === 'string' ? p.title.slice(0, GOAL_TITLE_MAX) : '',
      target: typeof p.target === 'string' ? p.target.slice(0, GOAL_TARGET_MAX) : '',
      sports: Array.isArray(p.sports) ? p.sports.filter((s): s is string => typeof s === 'string') : [],
    };
  } catch {
    return null;
  }
}

export async function saveGoalDetails(userId: string, details: GoalDetails): Promise<void> {
  try {
    await AsyncStorage.setItem(detailsKey(userId), JSON.stringify(details));
  } catch {
    // Details only personalize copy.
  }
}
