import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { RoadSetupFlow } from '@/components/road/setup/RoadSetupFlow';
import { saveOnboardingAnswers } from '@/lib/onboarding-local-state';
import { savePendingRoadSetup } from '@/lib/road/onboarding';
import type { SetupRequest } from '@/lib/road/types';
import { MAX_SPORT_LEN } from '@/lib/sport-presets';

/** Road onboarding for new distance runners (docs/PRD_zoe_road.md section 2). Ends at today's paywall. */
export default function RoadOnboardingScreen() {
  const router = useRouter();

  const handleContinue = useCallback(
    async ({ request, event }: { request: SetupRequest; event: string }) => {
      // Sent to the server after signup (lib/onboarding-completion-extras.ts), or from /road-setup if that fails.
      await savePendingRoadSetup(request);
      // Same as sport-selection: save the sport answer, then hand it to the paywall as a param.
      // The paywall persists it for resume and signup writes it to profiles.sport.
      // profiles.sport is a comma-joined list, so "10,000 m" must not add a comma.
      const sport = `Distance running · ${event.replace(/,/g, '')}`.slice(0, MAX_SPORT_LEN);
      await saveOnboardingAnswers({ sport });
      router.push({
        pathname: '/(onboarding)/paywall' as any,
        params: { sport },
      });
    },
    [router],
  );

  return <RoadSetupFlow mode="onboarding" onOnboardingContinue={handleContinue} />;
}
