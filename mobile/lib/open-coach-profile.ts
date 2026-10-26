import type { Router } from 'expo-router';
import * as Haptics from 'expo-haptics';

/** Coach payload the profile screen reads from the route param. Same shape as a lesson coach. */
export type PackCoach = {
  coach_key?: string | null;
  name: string;
  credentials?: string | null;
  bio?: string | null;
  long_bio?: string | null;
  avatar_url?: string | null;
  offer_label?: string | null;
  external_url?: string | null;
  intro_video_url?: string | null;
};

/** Opens the existing coach profile. No-op when the pack has no coach payload yet. */
export function openCoachProfile(
  router: Router,
  coach: PackCoach | null | undefined,
): void {
  if (!coach?.name) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  router.push({
    pathname: '/coach/[key]' as any,
    params: {
      key: coach.coach_key ?? 'unknown',
      coach: JSON.stringify(coach),
    },
  });
}
