import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { RoadSetupFlow } from '@/components/road/setup/RoadSetupFlow';
import { PrimaryButton, TextLinkButton } from '@/components/road/setup/ui';
import { useAuth } from '@/lib/auth-context';
import { clearPendingRoadSetup, hasPendingRoadSetup, submitPendingRoadSetup } from '@/lib/road/onboarding';
import { refreshRoad, useRoadState } from '@/lib/road/state';
import { colors, spacing } from '@/lib/theme';

type FlowConfig = { mode: 'migrated' | 'switched'; startWithEventPrompt: boolean };
type PendingPhase = 'checking' | 'submitting' | 'failed' | 'none';

/** A pending onboarding road only belongs to an account created right after that onboarding. */
const PENDING_SETUP_ACCOUNT_MAX_AGE_MS = 48 * 60 * 60 * 1000;

function isNewAccount(createdAt: string | undefined): boolean {
  const created = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(created) && Date.now() - created <= PENDING_SETUP_ACCOUNT_MAX_AGE_MS;
}

/**
 * Road setup for people who are not in the new-user onboarding (docs/PRD_zoe_road.md section 3), and the
 * place a road answered during onboarding is finished when the post-signup save did not go through.
 */
export default function RoadSetupScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string | string[] }>();
  const modeParam = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const { response, hydrated, error: roadError, refresh } = useRoadState();
  const accountCreatedAt = useAuth().session?.user?.created_at;

  const [pending, setPending] = useState<PendingPhase>('checking');
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [config, setConfig] = useState<FlowConfig | null>(null);

  const leaveToTabs = useCallback(() => {
    router.replace('/(tabs)' as any);
  }, [router]);

  const submitPending = useCallback(async () => {
    setPending('submitting');
    setPendingError(null);
    const result = await submitPendingRoadSetup();
    if (result.status === 'failed') {
      setPendingError(result.error);
      setPending('failed');
      return;
    }
    if (result.status === 'none') {
      setPending('none');
      return;
    }
    void refreshRoad();
    leaveToTabs();
  }, [leaveToTabs]);

  // 1. A road answered during onboarding that never reached the server is sent first.
  // Testers rerun onboarding on old accounts, so the account-age check skips them.
  const isTester = response?.is_tester === true;
  useEffect(() => {
    if (!hydrated || pending !== 'checking') return;
    let cancelled = false;
    void hasPendingRoadSetup().then(async (has) => {
      if (cancelled) return;
      if (has && (isNewAccount(accountCreatedAt) || isTester)) {
        void submitPending();
        return;
      }
      // Someone else's abandoned onboarding on this device: never apply it to this account.
      if (has) await clearPendingRoadSetup();
      if (!cancelled) setPending('none');
    });
    return () => {
      cancelled = true;
    };
  }, [hydrated, pending, submitPending, accountCreatedAt, isTester]);

  // 2. Otherwise decide which setup to show. Decided once, so finishing it cannot flip the screen underneath.
  useEffect(() => {
    if (pending !== 'none' || config) return;
    const state = response?.state;
    if (modeParam === 'switch') {
      if (state === 'active') leaveToTabs();
      else if (hydrated) setConfig({ mode: 'switched', startWithEventPrompt: false });
      return;
    }
    if (state === 'needs_event') setConfig({ mode: 'migrated', startWithEventPrompt: true });
    else if (state === 'needs_setup') setConfig({ mode: 'migrated', startWithEventPrompt: false });
    else if (state) leaveToTabs(); // active, declined, not_eligible, off
  }, [pending, config, response?.state, hydrated, modeParam, leaveToTabs]);

  if (pending === 'failed') {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>[Could not set up your road]</Text>
        {pendingError ? <Text style={styles.body}>{pendingError}</Text> : null}
        <View style={styles.actions}>
          <PrimaryButton label="Try again" onPress={() => void submitPending()} />
          <TextLinkButton
            label="[Answer the questions again]"
            onPress={() => {
              void clearPendingRoadSetup().then(() => setPending('none'));
            }}
          />
        </View>
      </View>
    );
  }

  if (config) {
    return <RoadSetupFlow mode={config.mode} startWithEventPrompt={config.startWithEventPrompt} />;
  }

  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.accentLight} />
      <Text style={styles.body}>{pending === 'submitting' ? '[Setting up your road…]' : ''}</Text>
      {roadError && hydrated && !response && pending === 'none' ? (
        <View style={styles.actions}>
          <Text style={styles.body}>{roadError}</Text>
          <TextLinkButton label="Try again" onPress={() => void refresh()} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.white, textAlign: 'center' },
  body: { marginTop: spacing.sm, fontSize: 15, color: colors.textSecondary, textAlign: 'center' },
  actions: { alignSelf: 'stretch', marginTop: spacing.lg },
});
