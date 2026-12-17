import { apiFetch, clearInflightGets } from './api';
import { HOME_PROGRAM_ANCHOR_HEADERS } from './device-calendar';
import { prefetchRemoteImages } from './prefetch-images';

const _cache = new Map<string, { data: unknown; ts: number }>();
const TTL = 120_000; // 2 minutes — covers typical tab-switching; pull-to-refresh busts cache

const PROGRAMS_KEY = '/programs';
const PACKS_KEY = '/programs?include_active=1';
/** Matches the Library tab: pack art stays valid much longer than the home TTL. */
const PACKS_STALE_MS = 15 * 60_000;

type ProgramListCache = {
  items?: Array<{
    id?: string;
    is_active?: boolean;
    cover_image?: string | null;
    coach_avatar_url?: string | null;
  }>;
};

type LessonCache = {
  data?: unknown;
  rawBody?: Record<string, unknown>;
};

/** `maxAgeMs` lets stale-while-revalidate callers show older data instantly. */
export function getCached<T>(key: string, maxAgeMs: number = TTL): T | null {
  const entry = _cache.get(key);
  if (!entry) return null;
  // Too old for this caller only; another caller may accept an older copy,
  // so keep it until it's overwritten or busted.
  if (Date.now() - entry.ts > maxAgeMs) return null;
  return entry.data as T;
}

export function setCached(key: string, data: unknown): void {
  _cache.set(key, { data, ts: Date.now() });
}

export function bustCache(...keys: string[]): void {
  clearInflightGets();
  if (keys.length === 0) {
    _cache.clear();
  } else {
    for (const k of keys) _cache.delete(k);
  }
}

function warmProgramImages(list: ProgramListCache | null): void {
  if (!list?.items) return;
  prefetchRemoteImages(list.items.flatMap((item) => [item.cover_image, item.coach_avatar_url]));
}

function warmLessonImages(lesson: LessonCache | null): void {
  if (!lesson) return;
  const coach = lesson.data && typeof lesson.data === 'object'
    ? (lesson.data as { coach?: { avatar_url?: string | null } | null }).coach
    : null;
  const cover = lesson.rawBody?.pack_cover_image;
  prefetchRemoteImages([
    coach?.avatar_url,
    typeof cover === 'string' ? cover : null,
  ]);
}

let _prefetchInFlight = false;
let _programsPrefetch = false;

/** Warm one pack's lesson list so opening it skips the network wait. */
export function prefetchPackDetail(programId: string | null | undefined): void {
  if (!programId) return;
  const key = `/programs/${programId}`;
  if (getCached(key)) return;
  void apiFetch(key)
    .then((res) => {
      const data = res.data;
      if (
        !data ||
        typeof data !== 'object' ||
        !Array.isArray((data as { lessons?: unknown }).lessons)
      ) {
        return;
      }
      setCached(key, data);
      const row = data as { cover_image?: string | null; coach_avatar_url?: string | null };
      prefetchRemoteImages([row.cover_image, row.coach_avatar_url]);
    })
    .catch(() => {});
}

function prefetchProgramLists(): void {
  const cachedPrograms = getCached<ProgramListCache>(PROGRAMS_KEY);
  const cachedPacks = getCached<ProgramListCache>(PACKS_KEY, PACKS_STALE_MS);
  warmProgramImages(cachedPrograms);
  warmProgramImages(cachedPacks);
  const activeId = cachedPacks?.items?.find((item) => item.is_active)?.id;
  if (activeId) prefetchPackDetail(activeId);
  if (_programsPrefetch || (cachedPrograms && cachedPacks)) return;

  _programsPrefetch = true;
  Promise.all([
    cachedPrograms ? Promise.resolve(null) : apiFetch<ProgramListCache>(PROGRAMS_KEY),
    cachedPacks ? Promise.resolve(null) : apiFetch<ProgramListCache>(PACKS_KEY),
  ])
    .then(([programsRes, packsRes]) => {
      if (programsRes && !programsRes.error && programsRes.data) {
        setCached(PROGRAMS_KEY, programsRes.data);
      }
      if (packsRes && !packsRes.error && packsRes.data) {
        setCached(PACKS_KEY, packsRes.data);
      }
      const programs = getCached<ProgramListCache>(PROGRAMS_KEY);
      const packs = getCached<ProgramListCache>(PACKS_KEY, PACKS_STALE_MS);
      warmProgramImages(programs);
      warmProgramImages(packs);
      const active = packs?.items?.find((item) => item.is_active)?.id;
      if (active) prefetchPackDetail(active);
    })
    .catch(() => {})
    .finally(() => {
      _programsPrefetch = false;
    });
}

/**
 * Fire-and-forget: kick off home screen API calls so results land in cache
 * before HomeScreen mounts. Safe to call multiple times; skips if already
 * running or if data is already cached.
 */
export function prefetchHomeData(): void {
  const cachedLesson = getCached<LessonCache>('/lessons/next');
  if (cachedLesson) warmLessonImages(cachedLesson);
  if (cachedLesson && getCached('/progress') && getCached('/streak')) {
    prefetchProgramLists();
    return;
  }
  if (_prefetchInFlight) return;
  _prefetchInFlight = true;
  const headers = { ...HOME_PROGRAM_ANCHOR_HEADERS };
  Promise.all([
    apiFetch('/lessons/next', { headers }),
    apiFetch('/progress', { headers }),
    apiFetch('/streak', { headers }),
  ])
    .then(([lessonRes, progressRes, streakRes]) => {
      if (!lessonRes.error) {
        const entry = { data: lessonRes.data, rawBody: lessonRes.rawBody };
        setCached('/lessons/next', entry);
        warmLessonImages(entry);
      }
      if (!progressRes.error && progressRes.data) setCached('/progress', progressRes.data);
      if (!streakRes.error && streakRes.data) setCached('/streak', streakRes.data);
    })
    .catch(() => {})
    .finally(() => {
      _prefetchInFlight = false;
      prefetchProgramLists();
    });
}
