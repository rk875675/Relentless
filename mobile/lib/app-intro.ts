import { useEffect, useState } from 'react';

/**
 * Coordinates the cold-start intro overlay (`AppIntro`) with the router and
 * the welcome screen. Module-level so it survives navigator remounts.
 */

export type IntroTarget = { x: number; y: number; width: number; height: number };

let appReady = false;
let introDone = false;
let handedOff = false;
let measurer: (() => Promise<IntroTarget | null>) | null = null;
const readyListeners = new Set<() => void>();
const doneListeners = new Set<() => void>();

/** First route is settled; the intro may exit once its assembly finishes. */
export function markAppReady(): void {
  if (appReady) return;
  appReady = true;
  readyListeners.forEach((l) => l());
  readyListeners.clear();
}

export function onAppReady(cb: () => void): () => void {
  if (appReady) {
    cb();
    return () => {};
  }
  readyListeners.add(cb);
  return () => {
    readyListeners.delete(cb);
  };
}

export function markIntroDone(didHandOff = false): void {
  if (introDone) return;
  introDone = true;
  handedOff = didHandOff;
  doneListeners.forEach((l) => l());
  doneListeners.clear();
}

/** True once, right after the intro lockup landed exactly on the welcome lockup. */
export function consumeIntroHandoff(): boolean {
  const v = handedOff;
  handedOff = false;
  return v;
}

/** Registered by the focused welcome screen; cleared on blur. */
export function setIntroTargetMeasurer(fn: (() => Promise<IntroTarget | null>) | null): void {
  measurer = fn;
}

export async function measureIntroTarget(timeoutMs = 150): Promise<IntroTarget | null> {
  const fn = measurer;
  if (!fn) return null;
  return Promise.race([
    fn().catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

/** True once the intro overlay is gone, or after `fallbackMs` so UI can never stay hidden. */
export function useIntroDone(fallbackMs = 7000): boolean {
  const [done, setDone] = useState(introDone);
  useEffect(() => {
    if (done) return;
    if (introDone) {
      setDone(true);
      return;
    }
    const finish = () => setDone(true);
    doneListeners.add(finish);
    const t = setTimeout(finish, fallbackMs);
    return () => {
      doneListeners.delete(finish);
      clearTimeout(t);
    };
  }, [done, fallbackMs]);
  return done;
}
