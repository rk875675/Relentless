// Road onboarding data layer (docs/PRD_zoe_road.md sections 2, 3 and 9).
//
// - Public routes (`GET /road/status`, `POST /road/preview`) use a raw fetch with the publishable
//   anon key, the same way lib/referral.ts reads `/referral/config`: new users have no session yet.
// - In-progress answers + the current step are persisted locally so the flow resumes after a restart.
// - A pending-setup record is written when onboarding reaches the paywall and is sent to the server
//   after signup (same idea as lib/pending-grant-journal.ts). It lives under its own key so
//   clearOnboardingProgress() (which signup calls) does not wipe it.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { isProductionBuild } from '../app-env';
import { getDeviceLocalCalendarYmd } from '../device-calendar';
import { RoadApiError, getRoad, setupRoad } from './api';
import type {
  EventGroup,
  Level,
  Health,
  MeetInput,
  PreviewResponse,
  RoadCatalog,
  RoadResponse,
  RoadStatusResponse,
  SetupAnswers,
  SetupRequest,
  StruggleArea,
} from './types';

// ---------------------------------------------------------------------------
// Draft answers + persisted progress
// ---------------------------------------------------------------------------

export const ROAD_ONBOARDING_KEY = '@relentless/road_onboarding:v1';
export const ROAD_PENDING_SETUP_KEY = '@relentless/road_pending_setup:v1';

export type RoadStepKey =
  | 'intro'
  | 'meet_zoe'
  | 'event'
  | 'intake'
  | 'eval'
  | 'area'
  | 'phrases'
  | 'weakest'
  | 'meets'
  | 'zoom'
  | 'plan';

/** Everything the athlete has answered so far. Fields stay null/empty until answered. */
export type RoadDraft = {
  event_group: EventGroup | null;
  event: string | null;
  level: Level | null;
  health: Health | null;
  /** R Score answers by question key (onboarding only). */
  eval: Record<string, number>;
  struggle_area: StruggleArea | null;
  /** Phrases picked on "Which sounds most like you?" (kept for the plan summary). */
  phrase_texts: string[];
  /** Topic names of the picked phrases (what the server stores). */
  struggles: string[];
  weak_topics: string[];
  meets: MeetInput[];
};

export const EMPTY_ROAD_DRAFT: RoadDraft = {
  event_group: null,
  event: null,
  level: null,
  health: null,
  eval: {},
  struggle_area: null,
  phrase_texts: [],
  struggles: [],
  weak_topics: [],
  meets: [],
};

export type RoadOnboardingProgress = {
  /** Screen id inside the flow, e.g. "event" or "eval:2". */
  screen: string;
  draft: RoadDraft;
  /** The two areas picked on "Which are you weakest at?". Kept so Back and resume can restore that page. */
  weak_areas?: StruggleArea[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function nullableString<T extends string>(value: unknown): T | null {
  return typeof value === 'string' ? (value as T) : null;
}

function sanitizeDraft(value: unknown): RoadDraft {
  if (!isRecord(value)) return { ...EMPTY_ROAD_DRAFT };
  const evalAnswers: Record<string, number> = {};
  if (isRecord(value.eval)) {
    for (const [key, v] of Object.entries(value.eval)) {
      if (typeof v === 'number' && Number.isFinite(v)) evalAnswers[key] = v;
    }
  }
  const meets: MeetInput[] = [];
  if (Array.isArray(value.meets)) {
    for (const m of value.meets) {
      if (!isRecord(m)) continue;
      if ((m.kind !== 'meet' && m.kind !== 'time_trial') || typeof m.date !== 'string') continue;
      meets.push({ kind: m.kind, name: typeof m.name === 'string' ? m.name : null, date: m.date });
    }
  }
  return {
    event_group: nullableString<EventGroup>(value.event_group),
    event: nullableString(value.event),
    level: nullableString<Level>(value.level),
    health: nullableString<Health>(value.health),
    eval: evalAnswers,
    struggle_area: nullableString<StruggleArea>(value.struggle_area),
    phrase_texts: strings(value.phrase_texts),
    struggles: strings(value.struggles),
    weak_topics: strings(value.weak_topics),
    meets,
  };
}

export async function loadRoadOnboarding(): Promise<RoadOnboardingProgress | null> {
  try {
    const raw = await AsyncStorage.getItem(ROAD_ONBOARDING_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || typeof parsed.screen !== 'string') return null;
    const weakAreas = strings(parsed.weak_areas).filter(
      (area): area is StruggleArea => area === 'before_races' || area === 'during_races' || area === 'believing' || area === 'training_life',
    );
    return { screen: parsed.screen, draft: sanitizeDraft(parsed.draft), weak_areas: weakAreas };
  } catch {
    return null;
  }
}

export async function saveRoadOnboarding(progress: RoadOnboardingProgress): Promise<void> {
  await AsyncStorage.setItem(ROAD_ONBOARDING_KEY, JSON.stringify(progress)).catch(() => {});
}

export async function clearRoadOnboarding(): Promise<void> {
  await AsyncStorage.removeItem(ROAD_ONBOARDING_KEY).catch(() => {});
}

const LEGACY_TRACK_EVENTS = new Set(['3200 m', '5000 m', '10,000 m']);

/** Keep a saved event only if the current catalog still offers it. Old long-track answers become 3200+. */
export function normalizeDraftEvent(draft: RoadDraft, catalog: RoadCatalog): RoadDraft {
  if (!draft.event_group || !draft.event) return draft;
  const group = catalog.event_groups.find((g) => g.key === draft.event_group);
  if (group?.events.includes(draft.event)) return draft;
  if (draft.event_group === 'track_distance' && LEGACY_TRACK_EVENTS.has(draft.event) && group?.events.includes('3200+')) {
    return { ...draft, event: '3200+' };
  }
  return { ...draft, event: null };
}

/** Draft -> API answers. Null while the required event is still unanswered. */
export function buildSetupAnswers(draft: RoadDraft, mode: SetupRequest['mode']): SetupAnswers | null {
  if (!draft.event_group || !draft.event) return null;
  const hasEval = mode === 'onboarding' && Object.keys(draft.eval).length > 0;
  return {
    event_group: draft.event_group,
    event: draft.event,
    level: draft.level,
    health: draft.health,
    struggle_area: draft.struggle_area,
    struggles: draft.struggles.slice(0, 2),
    weak_topics: draft.weak_topics.slice(0, 3),
    eval: hasEval ? draft.eval : null,
    meets: draft.meets.slice(0, 20),
  };
}

// ---------------------------------------------------------------------------
// Public routes
// ---------------------------------------------------------------------------

/** How long the rollout check may hold up the onboarding branch screen. */
const BRANCH_TIMEOUT_MS = 2000;
/** Hard cap on any one public request. */
const REQUEST_TIMEOUT_MS = 15000;

function localDateHeader(): string {
  return getDeviceLocalCalendarYmd();
}

async function publicRoadFetch<T>(
  path: string,
  init?: { method?: 'GET' | 'POST'; body?: unknown },
): Promise<T> {
  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
  if (!baseUrl || !anonKey) throw new RoadApiError('Not configured', null);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}/functions/v1/road${path}`, {
      method: init?.method ?? 'GET',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
        'X-Local-Date': localDateHeader(),
      },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (!res.ok) {
      const err = isRecord(json) && isRecord(json.error) ? json.error : null;
      throw new RoadApiError(
        typeof err?.message === 'string' ? err.message : 'Something went wrong. Please try again.',
        typeof err?.code === 'string' ? err.code : null,
      );
    }
    if (!isRecord(json) || json.data === undefined) {
      throw new RoadApiError('Something went wrong. Please try again.', null);
    }
    return json.data as T;
  } catch (err) {
    if (err instanceof RoadApiError) throw err;
    throw new RoadApiError('Could not connect. Check your internet and try again.', 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
}

function isCatalog(value: unknown): value is RoadCatalog {
  if (!isRecord(value)) return false;
  return (
    Array.isArray(value.event_groups) &&
    Array.isArray(value.areas) &&
    Array.isArray(value.phrases) &&
    Array.isArray(value.topics) &&
    Array.isArray(value.adult_hidden_topics) &&
    Array.isArray(value.eval_questions)
  );
}

function isStatus(value: unknown): value is RoadStatusResponse {
  return isRecord(value) && typeof value.enabled === 'boolean' && isCatalog(value.catalog);
}

let statusCache: RoadStatusResponse | null = null;
let statusInFlight: Promise<RoadStatusResponse> | null = null;

/** GET /road/status, shared and cached for the session. Failures are not cached. */
function loadStatus(): Promise<RoadStatusResponse> {
  if (statusCache) return Promise.resolve(statusCache);
  if (statusInFlight) return statusInFlight;
  const request = publicRoadFetch<unknown>('/status')
    .then((data) => {
      if (!isStatus(data)) throw new RoadApiError('Unexpected response', null);
      statusCache = data;
      return data;
    })
    .finally(() => {
      if (statusInFlight === request) statusInFlight = null;
    });
  statusInFlight = request;
  return request;
}

/**
 * Whether the onboarding branch screen ("What's your sport?") shows. Always true in dev-client
 * and internal preview builds, so testers can walk road onboarding while signed out
 * (docs/PRD_zoe_road.md section 1). Production builds follow the server's global switch,
 * waiting at most 2 s; false on any error or timeout. A slow answer still lands in the
 * cache for the next call.
 */
export async function roadBranchEnabled(): Promise<boolean> {
  if (__DEV__ || !isProductionBuild) return true;
  try {
    const status = await Promise.race([
      loadStatus(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), BRANCH_TIMEOUT_MS)),
    ]);
    return status?.enabled === true;
  } catch {
    return false;
  }
}

/** The server-driven question catalog (cached after the first successful load). */
export async function getRoadCatalog(): Promise<RoadCatalog> {
  return (await loadStatus()).catalog;
}

/** POST /road/preview, no writes. */
export async function previewRoad(answers: SetupAnswers): Promise<PreviewResponse> {
  const data = await publicRoadFetch<unknown>('/preview', { method: 'POST', body: { answers } });
  if (
    !isRecord(data) ||
    !isRecord(data.r_score) ||
    typeof data.r_score.value !== 'number' ||
    !Array.isArray(data.days)
  ) {
    throw new RoadApiError('Unexpected response', null);
  }
  return data as unknown as PreviewResponse;
}

// ---------------------------------------------------------------------------
// Pending setup (written at the paywall, sent after signup)
// ---------------------------------------------------------------------------

type PendingSetup = { request: SetupRequest; saved_at: string };

const PENDING_SETUP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export async function savePendingRoadSetup(request: SetupRequest): Promise<void> {
  const record: PendingSetup = { request, saved_at: new Date().toISOString() };
  await AsyncStorage.setItem(ROAD_PENDING_SETUP_KEY, JSON.stringify(record)).catch(() => {});
}

export async function loadPendingRoadSetup(): Promise<SetupRequest | null> {
  try {
    const raw = await AsyncStorage.getItem(ROAD_PENDING_SETUP_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed.request)) return null;
    // Anything older than a week is an abandoned onboarding, not this signup's.
    const savedAt = typeof parsed.saved_at === 'string' ? Date.parse(parsed.saved_at) : NaN;
    if (!Number.isFinite(savedAt) || Date.now() - savedAt > PENDING_SETUP_MAX_AGE_MS) return null;
    const request = parsed.request;
    if (request.mode !== 'onboarding' || !isRecord(request.answers)) return null;
    return request as unknown as SetupRequest;
  } catch {
    return null;
  }
}

export async function hasPendingRoadSetup(): Promise<boolean> {
  return (await loadPendingRoadSetup()) !== null;
}

export async function clearPendingRoadSetup(): Promise<void> {
  await AsyncStorage.removeItem(ROAD_PENDING_SETUP_KEY).catch(() => {});
}

export type PendingSetupResult =
  | { status: 'none' }
  | { status: 'done'; response: RoadResponse }
  | { status: 'failed'; error: string };

let submitInFlight: Promise<PendingSetupResult> | null = null;

/** Lazy: road/state imports the auth context, which imports onboarding-completion-extras, which imports this file. */
function publishRoadResponse(response: RoadResponse): void {
  try {
    (require('./state') as typeof import('./state')).setRoadResponse(response);
  } catch {
    // The store is only a cache; the next GET /road fills it.
  }
}

async function runSubmit(): Promise<PendingSetupResult> {
  const pending = await loadPendingRoadSetup();
  if (!pending) return { status: 'none' };

  // A meet whose date has passed while the athlete was at the paywall would be rejected; drop it.
  const today = getDeviceLocalCalendarYmd();
  const request: SetupRequest = {
    mode: 'onboarding',
    answers: { ...pending.answers, meets: (pending.answers.meets ?? []).filter((m) => m.date >= today) },
  };

  try {
    const res = await setupRoad(request);
    publishRoadResponse(res.road);
    await clearPendingRoadSetup();
    await clearRoadOnboarding();
    return { status: 'done', response: res.road };
  } catch (err) {
    // The rollout switch is off for this account: there is no road to finish, so drop the record and
    // leave them in today's app instead of retrying it forever.
    if (err instanceof RoadApiError && err.code === 'ROAD_UNAVAILABLE') {
      await clearPendingRoadSetup();
      await clearRoadOnboarding();
      return { status: 'none' };
    }
    // The server may simply already have this road (an earlier attempt landed, or a second submit
    // raced this one). If it reports an active road, there is nothing left to send.
    try {
      const current = await getRoad();
      if (current.state === 'active') {
        publishRoadResponse(current);
        await clearPendingRoadSetup();
        await clearRoadOnboarding();
        return { status: 'done', response: current };
      }
    } catch {
      // fall through: keep the record
    }
    return {
      status: 'failed',
      error: err instanceof Error ? err.message : 'Something went wrong. Please try again.',
    };
  }
}

/**
 * POST /road/setup `{ mode: 'onboarding', answers }` for the saved record. Clears the record on success (or when
 * the server already has an active road) and keeps it on failure. Concurrent calls share one request.
 */
export function submitPendingRoadSetup(): Promise<PendingSetupResult> {
  if (submitInFlight) return submitInFlight;
  const run = runSubmit().finally(() => {
    if (submitInFlight === run) submitInFlight = null;
  });
  submitInFlight = run;
  return run;
}
