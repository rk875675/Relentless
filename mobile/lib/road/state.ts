// Tiny module-level store for the last GET /road response (no React context, no provider).
//
// Contract with the rest of the app:
// - No cached state and no successful fetch yet => `response` is null, so every caller renders
//   today's app. Only a server answer of `active` (or a cached one) changes anything.
// - The last response is persisted per user so a road user does not wait or flicker on launch.
// - A failed fetch keeps whatever we already have.

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../auth-context';
import { getRoad } from './api';
import type { RoadResponse } from './types';

type Snapshot = {
  /** Which user this snapshot belongs to; null when signed out. */
  userId: string | null;
  response: RoadResponse | null;
  /** True once the persisted copy (if any) has been read. */
  hydrated: boolean;
  /** True while a GET /road is in flight. */
  loading: boolean;
  error: string | null;
};

const SIGNED_OUT: Snapshot = { userId: null, response: null, hydrated: true, loading: false, error: null };

let snapshot: Snapshot = SIGNED_OUT;
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let appStateSub: { remove: () => void } | null = null;
/** Bumps on user change so late async work from a previous user is dropped. */
let generation = 0;
/** Bumps on every mutation response so an older in-flight GET cannot overwrite it. */
let writeVersion = 0;

function storageKey(userId: string): string {
  return `relentless:road_state:v1:${userId}`;
}

function setSnapshot(next: Snapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Snapshot {
  return snapshot;
}

function isRoadResponse(value: unknown): value is RoadResponse {
  if (!value || typeof value !== 'object') return false;
  const v = value as { state?: unknown; road?: unknown };
  if (typeof v.state !== 'string') return false;
  // An `active` answer without its road would crash the Road screens; treat it as unusable.
  if (v.state === 'active' && (v.road == null || typeof v.road !== 'object')) return false;
  return true;
}

function persist(userId: string, response: RoadResponse): void {
  AsyncStorage.setItem(storageKey(userId), JSON.stringify(response)).catch(() => {});
}

/** Home renders blank until hydration; never let a stuck storage read hold it there. */
const HYDRATE_TIMEOUT_MS = 1500;

async function hydrate(userId: string, gen: number): Promise<void> {
  let cached: RoadResponse | null = null;
  try {
    const raw = await Promise.race([
      AsyncStorage.getItem(storageKey(userId)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), HYDRATE_TIMEOUT_MS)),
    ]);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRoadResponse(parsed)) cached = parsed;
    }
  } catch {
    cached = null;
  }
  if (gen !== generation) return;
  // A fetch that already finished is newer than the persisted copy; keep it.
  setSnapshot({
    ...snapshot,
    response: snapshot.response ?? cached,
    hydrated: true,
  });
}

/**
 * Fetches GET /road, keeping the cached value on error. Concurrent calls share one request, unless
 * `fresh` is set: then a request already in flight may predate the change the caller just made
 * (e.g. the lesson's saved answers), so a new one starts after it settles.
 */
export function refreshRoad(options?: { fresh?: boolean }): Promise<void> {
  const userId = snapshot.userId;
  if (!userId) return Promise.resolve();
  if (inFlight) return options?.fresh ? inFlight.then(() => refreshRoad()) : inFlight;

  const gen = generation;
  const version = writeVersion;
  setSnapshot({ ...snapshot, loading: true });

  const run = (async () => {
    try {
      const data = await getRoad();
      if (gen !== generation) return;
      if (version !== writeVersion) {
        setSnapshot({ ...snapshot, loading: false });
        return;
      }
      if (!isRoadResponse(data)) {
        setSnapshot({ ...snapshot, loading: false, error: 'Unexpected response' });
        return;
      }
      persist(userId, data);
      setSnapshot({ ...snapshot, response: data, loading: false, error: null });
    } catch (err) {
      if (gen !== generation) return;
      setSnapshot({
        ...snapshot,
        loading: false,
        error: err instanceof Error ? err.message : 'Something went wrong. Please try again.',
      });
    }
  })();

  const tracked = run.finally(() => {
    if (inFlight === tracked) inFlight = null;
  });
  inFlight = tracked;
  return tracked;
}

/** For mutations: replace the stored response with the one the server just returned. */
export function setRoadResponse(response: RoadResponse): void {
  const userId = snapshot.userId;
  if (!userId || !isRoadResponse(response)) return;
  writeVersion += 1;
  persist(userId, response);
  setSnapshot({ ...snapshot, response, error: null });
}

function bindUser(userId: string | null): void {
  if (userId === snapshot.userId) return;
  generation += 1;
  inFlight = null;

  if (!userId) {
    appStateSub?.remove();
    appStateSub = null;
    setSnapshot(SIGNED_OUT);
    return;
  }

  setSnapshot({ userId, response: null, hydrated: false, loading: false, error: null });
  if (!appStateSub) {
    appStateSub = AppState.addEventListener('change', (status) => {
      if (status === 'active') void refreshRoad();
    });
  }
  const gen = generation;
  void hydrate(userId, gen);
  void refreshRoad();
}

export type RoadStateValue = {
  /** Last known response; null until the cache is read or the fetch returns. */
  response: RoadResponse | null;
  /** False only for the instant between sign-in and reading the persisted copy. */
  hydrated: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

export function useRoadState(): RoadStateValue {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;

  useEffect(() => {
    bindUser(userId);
  }, [userId]);

  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const refresh = useCallback(() => refreshRoad(), []);

  // The store may still hold the previous user for one render after a sign-in switch.
  const mine = snap.userId === userId;
  return useMemo<RoadStateValue>(
    () => ({
      response: mine ? snap.response : null,
      hydrated: userId === null ? true : mine && snap.hydrated,
      loading: mine ? snap.loading : false,
      error: mine ? snap.error : null,
      refresh,
    }),
    [mine, snap, userId, refresh],
  );
}
