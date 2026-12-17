// Push-permission pre-prompt for Road Home. Today's Home builds this inline in
// `app/(tabs)/index.tsx` (no reusable component), so this mirrors it exactly: same
// AsyncStorage key, same gates (focused, loaded, >= 1 lesson done, shared prompt slot,
// not already enabled, no review dialog up), same 1.5s delay, same copy, same registration call.
// No analytics (deferred), no referral popup and no goal-date prompt on Road Home.

import { useCallback, useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused } from '@react-navigation/native';
import { supabase } from '@/lib/supabase';
import { colors } from '@/lib/theme';
import { claimHomePromptSlot, homePromptSlotAvailable } from '@/lib/home-prompt-gate';
import { reviewPromptMayBeOnScreen } from '@/lib/app-store-review-prompt';
import { registerForPushNotifications } from '@/lib/push-notifications';

const PUSH_PROMPT_DELAY_MS = 1500;
// Same window Home uses for "a review request may still be on screen".
const REVIEW_WINDOW_MS = 60_000;

function pushPromptShownKey(userId: string): string {
  return `relentless:push_prompt_shown:${userId}`;
}

type Props = {
  userId: string | null;
  /** Lifetime completions from /progress; the prompt only shows once this is >= 1. */
  totalCompletions: number | null;
};

export function RoadPushPrompt({ userId, totalCompletions }: Props) {
  const focused = useIsFocused();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const allowed = typeof totalCompletions === 'number' && totalCompletions >= 1;

  useEffect(() => {
    if (!focused || !userId || !allowed || !homePromptSlotAvailable(userId)) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const key = pushPromptShownKey(userId);
      const shown = await AsyncStorage.getItem(key);
      if (shown || cancelled) return;
      const { data: profile } = await supabase
        .from('profiles')
        .select('push_reminders_enabled')
        .eq('id', userId)
        .maybeSingle();
      if (cancelled) return;
      if (profile?.push_reminders_enabled) {
        await AsyncStorage.setItem(key, 'true');
        return;
      }
      timer = setTimeout(() => {
        void (async () => {
          if (cancelled) return;
          if (await reviewPromptMayBeOnScreen(REVIEW_WINDOW_MS)) return;
          if (cancelled) return;
          if (!claimHomePromptSlot(userId)) return;
          setVisible(true);
        })();
      }, PUSH_PROMPT_DELAY_MS);
    })();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [focused, userId, allowed]);

  const dismiss = useCallback(async () => {
    if (!userId) return;
    await AsyncStorage.setItem(pushPromptShownKey(userId), 'true');
    setVisible(false);
  }, [userId]);

  const accept = useCallback(async () => {
    if (!userId || busy) return;
    setBusy(true);
    await AsyncStorage.setItem(pushPromptShownKey(userId), 'true');
    await registerForPushNotifications();
    setBusy(false);
    setVisible(false);
  }, [userId, busy]);

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Ionicons name="notifications-outline" size={36} color={colors.accent} />
          </View>
          <Text style={styles.title}>Daily session reminders</Text>
          <Text style={styles.body}>
            We{"'"}ll remind you about each day{"'"}s session, and stay quiet once you{"'"}ve done it. You can pick the time after a workout.
          </Text>
          <TouchableOpacity
            style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
            onPress={() => {
              void accept();
            }}
            disabled={busy}
          >
            <Text style={styles.primaryText}>{busy ? 'Setting up…' : 'Turn on reminders'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => {
              void dismiss();
            }}
            disabled={busy}
          >
            <Text style={styles.secondaryText}>Not now</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 28,
    alignItems: 'center',
  },
  iconWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 10,
    letterSpacing: 0.2,
  },
  body: {
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 28,
  },
  primaryBtn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 32,
    alignItems: 'center',
    width: '100%',
    marginBottom: 12,
  },
  primaryText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  secondaryBtn: {
    paddingVertical: 12,
    alignItems: 'center',
    width: '100%',
  },
  secondaryText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '500',
  },
});
