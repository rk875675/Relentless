import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { FutureDatePicker } from '@/components/FutureDatePicker';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { getCached, setCached, bustCache } from '@/lib/api-cache';
import { calendarDaysUntilYmd, getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import GoalDatePrompt from '@/components/GoalDatePrompt';
import StreakSheet from '@/components/StreakSheet';
import { streakFreezeIsAvailable } from '@/lib/streak-freeze';
import {
  emptyGoalDetails,
  loadGoalDetails,
  saveGoalDetails,
  type GoalDetails,
} from '@/lib/goal-date-prompt-state';
import { colors, spacing, TAB_BAR_CLEARANCE } from '@/lib/theme';
import {
  MAX_OTHER_SPORT_LEN,
  OTHER_SENTINEL,
  PRESET_SPORTS,
  canSaveSports,
  joinSports,
  parseSports,
} from '@/lib/sport-presets';
import { RScoreRing } from '@/components/road/RScoreRing';
import { TesterProfileView } from '@/components/profile/TesterProfileView';
import { isProfilePreviewTester } from '@/lib/profile-preview';
import { refreshRoad, useRoadState } from '@/lib/road/state';
import { SUPERWALL_ENABLED } from '@/lib/superwall-config';
import { restoreFailureMessage, restorePurchasesViaStoreKit } from '@/lib/iap-restore';
import { PromoCodeSheet } from '@/components/PromoCodeSheet';
import type { PromoCodeType } from '@/lib/promo-codes';
import { isReferralEnabled } from '@/lib/referral';
import { trackReferralProfileCtaTapped } from '@/lib/referral-analytics';
import { supabase } from '@/lib/supabase';
import { LEGAL_PRIVACY_POLICY_URL, LEGAL_TERMS_OF_USE_URL } from '@/lib/legal-urls';
import { registerForPushNotifications, disablePushReminders } from '@/lib/push-notifications';
import {
  trackPushRemindersEnabled,
  trackPushRemindersDisabled,
  trackPushPermissionDenied,
  trackAppStoreReviewManualTapped,
} from '@/lib/core-analytics';

const MAX_DISPLAY_NAME_LEN = 80;

// Deep link straight to Apple's review composer for this app.
// App Store Connect app ID — matches ascAppId in mobile/eas.json.
const APP_STORE_REVIEW_URL = 'https://apps.apple.com/app/id6762413686?action=write-review';

type Streak = {
  current_streak: number;
  longest_streak: number;
  last_activity_date: string | null;
  freebie_used?: boolean;
  streak_freeze_available?: boolean;
  streak_freeze_resets_on?: string | null;
  recent_active_dates?: string[];
};

type ProgressSummary = {
  total_completions: number;
  mindfulness_score?: number;
  acceptance_score?: number;
  commitment_score?: number;
};

/** R Score = round((M + A + C) / 3); null when the scores are not all known. */
function rScoreFromProgress(p: ProgressSummary | null | undefined): number | null {
  if (
    !p ||
    typeof p.mindfulness_score !== 'number' ||
    typeof p.acceptance_score !== 'number' ||
    typeof p.commitment_score !== 'number'
  ) {
    return null;
  }
  return Math.round((p.mindfulness_score + p.acceptance_score + p.commitment_score) / 3);
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-');
  return `${m}/${d}/${y}`;
}

function toLocalISODate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export default function ProfileScreen() {
  const {
    session,
    signOut,
    competitionDate,
    sport,
    displayName,
    updateCompetitionDate,
    updateSport,
    updateDisplayName,
    refreshUserState,
    revokePremiumForTesting,
    isDevAccount,
    hasPremiumAccess,
    entitlementStatus,
  } = useAuth();
  const router = useRouter();
  const { response: roadResponse } = useRoadState();
  const roadActive = roadResponse?.state === 'active';
  const [streak, setStreak] = useState<Streak | null>(null);
  const [totalCompletions, setTotalCompletions] = useState<number | null>(null);
  const [rScore, setRScore] = useState<number | null>(null);
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [sportPickVisible, setSportPickVisible] = useState(false);
  const [sportPickSelected, setSportPickSelected] = useState<string[]>([]);
  const [sportPickOther, setSportPickOther] = useState('');
  const [pendingDate, setPendingDate] = useState<Date>(new Date());
  const [dateSaving, setDateSaving] = useState(false);
  const [sportSaving, setSportSaving] = useState(false);
  const [nameModalVisible, setNameModalVisible] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [pushRemindersEnabled, setPushRemindersEnabled] = useState(false);
  const [pushRemindersBusy, setPushRemindersBusy] = useState(false);
  const [devToolsVisible, setDevToolsVisible] = useState(false);
  const [profileStatsError, setProfileStatsError] = useState('');
  const [profileStatsLoading, setProfileStatsLoading] = useState(false);
  const [referralVisible, setReferralVisible] = useState(false);
  const [promoSheetVisible, setPromoSheetVisible] = useState(false);
  const [streakSheetVisible, setStreakSheetVisible] = useState(false);
  const [goalEditorMode, setGoalEditorMode] = useState<'setup' | 'edit' | null>(null);
  const [goalDetails, setGoalDetails] = useState<GoalDetails>(() => emptyGoalDetails());
  const profileSports = (sport ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const goalDaysLeft = (() => {
    const diff = calendarDaysUntilYmd(competitionDate);
    return diff != null && diff >= 0 ? diff : null;
  })();

  // Same editor as Home's goal pill (setup when no upcoming date, else edit).
  const openGoalEditor = useCallback(() => {
    const userId = session?.user?.id;
    if (!userId || goalEditorMode) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    void (async () => {
      const details = await loadGoalDetails(userId);
      setGoalDetails(details ?? emptyGoalDetails());
      const hasUpcoming = competitionDate != null && competitionDate >= getDeviceLocalCalendarYmd();
      setGoalEditorMode(hasUpcoming ? 'edit' : 'setup');
    })();
  }, [competitionDate, goalEditorMode, session?.user?.id]);

  const saveGoalDate = useCallback(
    async (ymd: string | null, details: GoalDetails): Promise<string | null> => {
      const err = await updateCompetitionDate(ymd);
      const userId = session?.user?.id;
      if (!err && userId) {
        const next = ymd ? details : emptyGoalDetails(details.sports);
        setGoalDetails(next);
        void saveGoalDetails(userId, next);
      }
      return err;
    },
    [session?.user?.id, updateCompetitionDate],
  );

  useEffect(() => {
    if (isDevAccount) setDevToolsVisible(true);
  }, [isDevAccount]);

  // The referral space is share-only and only meaningful to a subscriber, so
  // the row stays hidden unless the feature is on and this user has access.
  // Whether they can actually invite right now is decided server-side inside
  // the screen itself (PRD 10.5.3).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const on = await isReferralEnabled();
      if (!cancelled) setReferralVisible(on);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistCompDate = useCallback(
    async (date: string | null) => {
      setDateSaving(true);
      try {
        const err = await updateCompetitionDate(date);
        if (err) Alert.alert('Could not save', err);
      } finally {
        setDateSaving(false);
      }
    },
    [updateCompetitionDate],
  );

  const openSportPicker = useCallback(() => {
    const parsed = parseSports(sport);
    setSportPickSelected(parsed.selected);
    setSportPickOther(parsed.other);
    setSportPickVisible(true);
  }, [sport]);

  const persistSport = useCallback(async () => {
    if (!canSaveSports(sportPickSelected, sportPickOther)) return;
    const resolved = joinSports(sportPickSelected, sportPickOther);
    setSportSaving(true);
    try {
      const err = await updateSport(resolved);
      if (err) Alert.alert('Could not save', err);
      else setSportPickVisible(false);
    } finally {
      setSportSaving(false);
    }
  }, [sportPickSelected, sportPickOther, updateSport]);

  const openNameEditor = useCallback(() => {
    const email = session?.user?.email ?? '';
    const fallback = email.includes('@') ? email.split('@')[0] : '';
    setNameDraft(displayName?.trim() ?? fallback);
    setNameModalVisible(true);
  }, [session?.user?.email, displayName]);

  const persistDisplayName = useCallback(async () => {
    setNameSaving(true);
    try {
      const err = await updateDisplayName(nameDraft.trim() ? nameDraft : null);
      if (err) Alert.alert('Could not save', err);
      else setNameModalVisible(false);
    } finally {
      setNameSaving(false);
    }
  }, [nameDraft, updateDisplayName]);

  const [devDay, setDevDay] = useState<number | null>(null);
  const [devDayBusy, setDevDayBusy] = useState(false);

  const handlePushRemindersToggle = useCallback(async (value: boolean) => {
    if (pushRemindersBusy) return;
    const userId = session?.user?.id;
    if (!userId) return;

    setPushRemindersBusy(true);
    setPushRemindersEnabled(value); // optimistic
    if (pushRemindersCacheKey) void AsyncStorage.setItem(pushRemindersCacheKey, String(value));
    Haptics.selectionAsync();

    if (value) {
      const result = await registerForPushNotifications();
      if (!result.ok) {
        setPushRemindersEnabled(false); // revert
        if (pushRemindersCacheKey) void AsyncStorage.setItem(pushRemindersCacheKey, 'false');
        setPushRemindersBusy(false);
        if (result.reason === 'permission_denied') {
          trackPushPermissionDenied({ source: 'profile_toggle' });
          Alert.alert(
            'Notifications blocked',
            'To receive workout reminders, enable notifications for Relentless in Settings.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => Linking.openSettings() },
            ],
          );
        } else {
          Alert.alert('Could not enable reminders', result.message ?? 'Please try again.');
        }
        return;
      }
      trackPushRemindersEnabled({ source: 'profile_toggle' });
    } else {
      const err = await disablePushReminders(userId);
      if (err) {
        setPushRemindersEnabled(true); // revert
        if (pushRemindersCacheKey) void AsyncStorage.setItem(pushRemindersCacheKey, 'true');
        setPushRemindersBusy(false);
        Alert.alert('Could not disable reminders', err);
        return;
      }
      trackPushRemindersDisabled({ source: 'profile_toggle' });
    }

    setPushRemindersBusy(false);
  }, [pushRemindersBusy, session?.user?.id]);

  const brandTapCount = useRef(0);
  const brandTapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const handleBrandTap = () => {
    if (!isDevAccount) return;
    brandTapCount.current += 1;
    clearTimeout(brandTapTimer.current);
    if (brandTapCount.current >= 5) {
      brandTapCount.current = 0;
      setDevToolsVisible((v) => !v);
    } else {
      brandTapTimer.current = setTimeout(() => { brandTapCount.current = 0; }, 800);
    }
  };

  const loadProfileStats = useCallback(async () => {
    setProfileStatsError('');
    const cachedStreak = getCached<Streak>('/streak');
    const cachedProgress = getCached<ProgressSummary>('/progress');
    if (cachedStreak) setStreak(cachedStreak);
    if (cachedProgress) {
      setTotalCompletions(cachedProgress.total_completions ?? 0);
      setRScore(rScoreFromProgress(cachedProgress));
    }

    setProfileStatsLoading(true);
    const [sRes, pRes] = await Promise.all([
      apiFetch<Streak>('/streak'),
      apiFetch<ProgressSummary>('/progress'),
    ]);
    setProfileStatsLoading(false);

    if (sRes.data) {
      setStreak(sRes.data);
      setCached('/streak', sRes.data);
    }
    if (pRes.data) {
      setTotalCompletions(pRes.data.total_completions ?? 0);
      setRScore(rScoreFromProgress(pRes.data));
      setCached('/progress', pRes.data);
    }

    const errs = [sRes.error, pRes.error].filter(Boolean) as string[];
    setProfileStatsError(errs.length > 0 ? errs.join(' · ') : '');
  }, []);

  // Load push reminders toggle state — AsyncStorage cache for instant render,
  // DB sync in background to stay accurate.
  const pushRemindersCacheKey = session?.user?.id
    ? `relentless:push_reminders_enabled:${session.user.id}`
    : null;

  useFocusEffect(
    useCallback(() => {
      void refreshUserState().catch(() => {});
      void loadProfileStats();
      void refreshRoad();
      if (__DEV__ || isDevAccount) {
        supabase.rpc('dev_get_program_day')
          .then(({ data }) => { if (typeof data === 'number') setDevDay(data); });
      }
      const userId = session?.user?.id;
      if (!userId || !pushRemindersCacheKey) return;
      // Instant: load from cache
      void AsyncStorage.getItem(pushRemindersCacheKey).then((cached) => {
        if (cached !== null) setPushRemindersEnabled(cached === 'true');
      });
      // Background: sync from DB and update cache
      void supabase
        .from('profiles')
        .select('push_reminders_enabled')
        .eq('id', userId)
        .maybeSingle()
        .then(({ data }) => {
          if (data) {
            const v = data.push_reminders_enabled === true;
            setPushRemindersEnabled(v);
            void AsyncStorage.setItem(pushRemindersCacheKey, String(v));
          }
        });
    }, [isDevAccount, refreshUserState, loadProfileStats, session?.user?.id, pushRemindersCacheKey]),
  );

  const handleRestore = async () => {
    if (restoreBusy) return;
    setRestoreBusy(true);
    try {
      const res = await restorePurchasesViaStoreKit();
      if (res.ok) {
        await refreshUserState().catch(() => {});
        Alert.alert('Subscription restored', 'Your purchase has been restored to this account.');
      } else {
        Alert.alert('Restore purchases', restoreFailureMessage(res));
      }
    } catch (err) {
      console.warn('[Profile] Restore purchases failed', err);
      Alert.alert('Restore purchases', 'Something went wrong. Please try again.');
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleManageSubscription = () => {
    Linking.openURL('https://apps.apple.com/account/subscriptions');
  };

  const handlePromoRedeemed = (_kind?: 'apple', promoType?: PromoCodeType) => {
    setPromoSheetVisible(false);
    void refreshUserState().catch(() => {});
    if (promoType !== 'lifetime') return;
    Alert.alert(
      'Lifetime access is on this account',
      'Your lessons and journal stay here. If you have an App Store subscription, cancel it so Apple does not bill you again.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Manage Subscription', onPress: handleManageSubscription },
      ],
    );
  };

  const handleRateApp = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    trackAppStoreReviewManualTapped();
    Linking.openURL(APP_STORE_REVIEW_URL);
  };

  const performAccountDeletion = async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    try {
      const { error } = await apiFetch('/account', { method: 'DELETE' });
      if (error) {
        Alert.alert('Could not delete account', error);
        return;
      }
      // Auth row is gone; clear local session. RouteGuard sends user to welcome.
      await signOut();
    } finally {
      setDeleteBusy(false);
    }
  };

  const closeDeleteConfirm = () => {
    if (deleteBusy) return;
    setDeleteConfirmVisible(false);
    setDeleteConfirmText('');
  };

  const handleDeleteAccount = () => {
    if (deleteBusy) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setDeleteConfirmText('');
    setDeleteConfirmVisible(true);
  };

  const confirmDeleteAccount = () => {
    if (deleteBusy || deleteConfirmText !== 'DELETE') return;
    setDeleteConfirmVisible(false);
    setDeleteConfirmText('');
    void performAccountDeletion();
  };

  const handleDevSetDay = async (day: number) => {
    if (devDayBusy || day < 1 || day > 30) return;
    setDevDayBusy(true);
    try {
      const { data } = await supabase.rpc('dev_set_program_day', { p_day: day });
      if (typeof data === 'number') setDevDay(data);
      bustCache('/lessons/next', '/progress', '/streak');
    } catch { /* RPC may not be deployed yet */ }
    setDevDayBusy(false);
  };

  const email = session?.user?.email ?? '';
  const emailLocal = email.includes('@') ? email.split('@')[0] : '';
  const heroDisplayName = displayName?.trim() || emailLocal || 'Account';
  const heroSportLine = (sport ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' · ');

  const sportPickCanSave = canSaveSports(sportPickSelected, sportPickOther);
  const isTesterProfile = isProfilePreviewTester({
    email: session?.user?.email,
    isTester: roadResponse?.is_tester,
  });
  const activeRoad = roadResponse?.state === 'active' ? roadResponse.road : null;

  const daysUntilCompetition = competitionDate
    ? calendarDaysUntilYmd(competitionDate)
    : null;
  const showCountdown = daysUntilCompetition != null && daysUntilCompetition > 0;

  const lastActiveText = streak?.last_activity_date
    ? (() => {
        const lastDate = new Date(streak.last_activity_date + 'T00:00:00');
        const todayMidnight = new Date();
        todayMidnight.setHours(0, 0, 0, 0);
        const diffDays = Math.round(
          (todayMidnight.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24),
        );
        if (diffDays <= 0) return 'Active today';
        if (diffDays === 1) return 'Active yesterday';
        return `Last active ${diffDays} days ago`;
      })()
    : null;

  return (
    <>
    {isTesterProfile ? (
      <TesterProfileView
        displayName={heroDisplayName}
        sportLine={heroSportLine}
        road={activeRoad}
        rScore={rScore}
        streak={streak?.current_streak ?? 0}
        longestStreak={streak?.longest_streak ?? 0}
        totalCompletions={totalCompletions}
        lastActiveText={lastActiveText}
        recentActiveDates={streak?.recent_active_dates ?? []}
        freezeAvailable={streakFreezeIsAvailable(streak)}
        freezeResetsOn={streak?.streak_freeze_resets_on ?? null}
        statsError={profileStatsError}
        statsLoading={profileStatsLoading}
        onRetryStats={() => { void loadProfileStats(); }}
        onBrandTap={handleBrandTap}
        goalDaysLeft={goalDaysLeft}
        onOpenGoal={openGoalEditor}
        onOpenStreak={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          setStreakSheetVisible(true);
        }}
        showCountdown={showCountdown}
        daysUntilCompetition={daysUntilCompetition}
        referralVisible={referralVisible}
        hasPremiumAccess={hasPremiumAccess}
        entitlementStatus={entitlementStatus}
        onInvite={() => {
          if (entitlementStatus === 'trial') return;
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          trackReferralProfileCtaTapped({ entitlement_status: entitlementStatus });
          router.push('/referral' as any);
        }}
        nameValue={displayName?.trim() ? displayName.trim() : '—'}
        onEditName={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          openNameEditor();
        }}
        competitionDate={competitionDate}
        competitionValue={dateSaving ? 'Saving...' : formatDate(competitionDate)}
        onEditCompetition={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          setPendingDate(
            competitionDate ? new Date(competitionDate + 'T00:00:00') : new Date(),
          );
          setDatePickerVisible(true);
        }}
        sportValue={sportSaving ? 'Saving...' : sport?.trim() ? sport.trim() : '—'}
        onEditSport={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          openSportPicker();
        }}
        onOpenJournal={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          router.push('/journal' as any);
        }}
        onRateApp={handleRateApp}
        canSwitchRoad={roadResponse?.can_switch === true}
        onSwitchRoad={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          Alert.alert('Switch to Zoe\'s road?', 'You can\'t go back to the old app.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Switch',
              onPress: () => router.push({ pathname: '/road-setup', params: { mode: 'switch' } } as any),
            },
          ]);
        }}
        pushRemindersEnabled={pushRemindersEnabled}
        pushRemindersBusy={pushRemindersBusy}
        onPushToggle={(v) => { void handlePushRemindersToggle(v); }}
        superwallEnabled={SUPERWALL_ENABLED}
        restoreBusy={restoreBusy}
        onRestore={handleRestore}
        onManageSubscription={handleManageSubscription}
        onPromo={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          setPromoSheetVisible(true);
        }}
        onTerms={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); Linking.openURL(LEGAL_TERMS_OF_USE_URL); }}
        onPrivacy={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); Linking.openURL(LEGAL_PRIVACY_POLICY_URL); }}
        isDevAccount={isDevAccount}
        devToolsVisible={devToolsVisible}
        devDay={devDay}
        devDayBusy={devDayBusy}
        onDevSetDay={(day) => { void handleDevSetDay(day); }}
        onJumpPaywall={() => revokePremiumForTesting()}
        onSignOut={signOut}
        deleteBusy={deleteBusy}
        onDeleteAccount={handleDeleteAccount}
      />
    ) : (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={handleBrandTap}>
          <Text style={styles.brand}>RELENTLESS</Text>
        </Pressable>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.countdownPill}
            activeOpacity={0.8}
            onPress={openGoalEditor}
            accessibilityRole="button"
            accessibilityLabel={goalDaysLeft != null ? `${goalDaysLeft} days to go. Edit goal` : 'Set a goal date'}
          >
            <MaterialCommunityIcons
              name="bullseye-arrow"
              size={17}
              color={goalDaysLeft != null ? colors.accentLight : colors.textMuted}
            />
            <Text style={[styles.countdownText, goalDaysLeft != null && { color: colors.accentLight }]}>
              {goalDaysLeft != null ? `${goalDaysLeft}d` : '—'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.streakPill}
            activeOpacity={0.8}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              setStreakSheetVisible(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="View your streak"
          >
            <Text style={styles.streakNum}>{streak?.current_streak ?? 0}</Text>
            <Ionicons name="flame" size={16} color="#f59e0b" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Identity Hero */}
      <View style={styles.heroSection}>
        <View style={styles.avatarOuter}>
          <View style={styles.avatar}>
            <Ionicons name="person" size={38} color={colors.accent} />
          </View>
        </View>
        <Text style={styles.userName}>{heroDisplayName}</Text>
        {heroSportLine ? (
          <Text style={styles.userSport}>{heroSportLine}</Text>
        ) : (
          <Text style={styles.userSportMuted}>Set your sport in Settings</Text>
        )}
      </View>

      {profileStatsError ? (
        <View style={styles.statsErrorBanner}>
          <Ionicons name="cloud-offline-outline" size={18} color={colors.error} style={{ marginRight: 8 }} />
          <Text style={styles.statsErrorText} numberOfLines={3}>{profileStatsError}</Text>
          <TouchableOpacity
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); void loadProfileStats(); }}
            style={styles.statsRetryBtn}
            disabled={profileStatsLoading}
          >
            {profileStatsLoading ? (
              <ActivityIndicator color={colors.accentLight} size="small" />
            ) : (
              <Text style={styles.statsRetryText}>Retry</Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Stats Card */}
      <View style={styles.statsCard}>
        <View style={styles.statsColumns}>
          <StatColumn
            label="Streak"
            value={streak?.current_streak ?? 0}
            icon="flame"
            iconColor="#f59e0b"
            iconBg="rgba(245, 158, 11, 0.10)"
          />
          <View style={styles.statDivider} />
          <StatColumn
            label="Best Streak"
            value={streak?.longest_streak ?? 0}
            icon="trophy-outline"
            iconColor={colors.accentLight}
            iconBg={colors.accentSubtle}
          />
          <View style={styles.statDivider} />
          <StatColumn
            label="Lessons"
            value={totalCompletions ?? 0}
            icon="checkmark-circle-outline"
            iconColor={colors.success}
            iconBg="rgba(74, 222, 128, 0.10)"
          />
          {roadActive && rScore != null && (
            <>
              <View style={styles.statDivider} />
              <View style={styles.statCol}>
                <View style={styles.statIconWrap}>
                  <RScoreRing value={rScore} size="small" />
                </View>
                <Text style={styles.statValue}>{rScore}</Text>
                <Text style={styles.statLabel}>R Score</Text>
              </View>
            </>
          )}
        </View>
        {lastActiveText && (
          <View style={styles.lastActiveRow}>
            <Ionicons name="time-outline" size={12} color={colors.textMuted} />
            <Text style={styles.lastActiveText}>{lastActiveText}</Text>
          </View>
        )}
      </View>

      {/* Competition Countdown */}
      {showCountdown && (
        <View style={styles.countdownCard}>
          <View style={styles.countdownIconWrap}>
            <Ionicons name="calendar" size={18} color={colors.accent} />
          </View>
          <View style={styles.countdownTextCol}>
            <Text style={styles.countdownDays}>{daysUntilCompetition} days</Text>
            <Text style={styles.countdownLabel}>until competition</Text>
          </View>
        </View>
      )}

      {/* Community — visually distinct accent card so it stands out from settings */}
      {referralVisible && hasPremiumAccess && (
        <TouchableOpacity
          style={[styles.communityCard, entitlementStatus === 'trial' && styles.communityCardLocked]}
          activeOpacity={entitlementStatus === 'trial' ? 1 : 0.85}
          disabled={entitlementStatus === 'trial'}
          onPress={() => {
            if (entitlementStatus === 'trial') return;
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            trackReferralProfileCtaTapped({ entitlement_status: entitlementStatus });
            router.push('/referral' as any);
          }}
        >
          <View style={styles.communityLeft}>
            <View style={[styles.communityIconWrap, entitlementStatus === 'trial' && styles.communityIconWrapLocked]}>
              <Ionicons
                name="people"
                size={20}
                color={entitlementStatus === 'trial' ? colors.textMuted : colors.accent}
              />
            </View>
            <View style={styles.communityText}>
              <Text style={[styles.communityTitle, entitlementStatus === 'trial' && styles.communityTitleLocked]}>
                Invite a teammate
              </Text>
              <Text style={[styles.communitySubtitle, entitlementStatus === 'trial' && styles.communitySubtitleLocked]}>
                {entitlementStatus === 'trial' ? 'Unlocks after your first payment' : 'You both get 20% OFF'}
              </Text>
            </View>
          </View>
          {entitlementStatus === 'trial' ? (
            <Ionicons name="lock-closed" size={14} color={colors.textMuted} />
          ) : (
            <View style={styles.communityBadge}>
              <Text style={styles.communityBadgeText}>20% OFF</Text>
            </View>
          )}
        </TouchableOpacity>
      )}

      {/* Settings Section */}
      <Text style={styles.sectionLabel}>SETTINGS</Text>
      <View style={styles.rowsContainer}>
        <ProfileRow
          icon="person-outline"
          label="Name"
          value={displayName?.trim() ? displayName.trim() : '—'}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            openNameEditor();
          }}
        />
        <ProfileRow
          icon="calendar-outline"
          label="Competition Date"
          value={dateSaving ? 'Saving...' : formatDate(competitionDate)}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setPendingDate(
              competitionDate ? new Date(competitionDate + 'T00:00:00') : new Date(),
            );
            setDatePickerVisible(true);
          }}
        />
        <ProfileRow
          icon="football-outline"
          label="Sport"
          value={sportSaving ? 'Saving...' : sport?.trim() ? sport.trim() : '—'}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            openSportPicker();
          }}
        />
        <ProfileRow
          icon="journal-outline"
          label="Journal Entries"
          chevron
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push('/journal' as any);
          }}
        />
        {Platform.OS === 'ios' && (
          <ProfileRow
            icon="star-outline"
            label="Rate Relentless"
            chevron
            onPress={handleRateApp}
          />
        )}
        {roadResponse?.can_switch === true && (
          <ProfileRow
            icon="walk-outline"
            label="Switch to Zoe's road"
            chevron
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              Alert.alert('Switch to Zoe\'s road?', 'You can\'t go back to the old app.', [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Switch',
                  onPress: () => router.push({ pathname: '/road-setup', params: { mode: 'switch' } } as any),
                },
              ]);
            }}
          />
        )}
        <ProfileToggleRow
          icon="notifications-outline"
          label="Workout reminders"
          value={pushRemindersEnabled}
          disabled={pushRemindersBusy}
          onValueChange={(v) => { void handlePushRemindersToggle(v); }}
          last
        />
      </View>

      {/* Subscription Section */}
      <Text style={styles.sectionLabel}>SUBSCRIPTION</Text>
      <View style={styles.rowsContainer}>
        {SUPERWALL_ENABLED && (
          <ProfileRow
            icon="arrow-down-circle-outline"
            label="Restore Purchases"
            value={restoreBusy ? 'Restoring...' : undefined}
            onPress={restoreBusy ? undefined : handleRestore}
          />
        )}
        <ProfileRow
          icon="card-outline"
          label="Manage Subscription"
          chevron
          onPress={handleManageSubscription}
        />
        <ProfileRow
          icon="pricetag-outline"
          label="Have a code?"
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setPromoSheetVisible(true);
          }}
          last
        />
      </View>

      {/* Legal */}
      <Text style={styles.sectionLabel}>LEGAL</Text>
      <View style={styles.rowsContainer}>
        <ProfileRow
          icon="document-text-outline"
          label="Terms of Use"
          chevron
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); Linking.openURL(LEGAL_TERMS_OF_USE_URL); }}
        />
        <ProfileRow
          icon="shield-checkmark-outline"
          label="Privacy Policy"
          chevron
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); Linking.openURL(LEGAL_PRIVACY_POLICY_URL); }}
          last
        />
      </View>

      {/* Dev Tools — is_dev accounts only; tap "RELENTLESS" 5× to toggle */}
      {isDevAccount && devToolsVisible && (
        <>
          <Text style={styles.sectionLabel}>DEV TOOLS</Text>
          <Text style={styles.devStreakHint}>
            Dev tools are not for normal accounts—they only appear on internal test accounts and are
            meant for QA, not everyday use.
          </Text>
          <View style={styles.rowsContainer}>
            <View style={[styles.profileRow, { justifyContent: 'space-between' }]}>
              <View style={styles.rowLeft}>
                <View style={styles.rowIconWrap}>
                  <Ionicons name="calendar-outline" size={17} color={colors.accentLight} />
                </View>
                <Text style={styles.rowLabel}>Program Day</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <TouchableOpacity
                  onPress={() => handleDevSetDay((devDay ?? 1) - 1)}
                  disabled={devDayBusy || (devDay ?? 1) <= 1}
                  style={{ opacity: (devDay ?? 1) <= 1 ? 0.3 : 1 }}
                >
                  <Ionicons name="remove-circle-outline" size={24} color={colors.accentLight} />
                </TouchableOpacity>
                <Text style={[styles.rowValue, { minWidth: 36, textAlign: 'center' }]}>
                  {devDayBusy ? '...' : devDay ?? '—'}
                </Text>
                <TouchableOpacity
                  onPress={() => handleDevSetDay((devDay ?? 1) + 1)}
                  disabled={devDayBusy || (devDay ?? 1) >= 30}
                  style={{ opacity: (devDay ?? 1) >= 30 ? 0.3 : 1 }}
                >
                  <Ionicons name="add-circle-outline" size={24} color={colors.accentLight} />
                </TouchableOpacity>
              </View>
            </View>
            <ProfileRow
              icon="card-outline"
              label="Jump to Paywall"
              chevron
              onPress={() => revokePremiumForTesting()}
              last
            />
          </View>
        </>
      )}

      {/* Sign Out — neutral secondary (session end, not “danger”) */}
      <TouchableOpacity style={styles.signOutBtn} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); signOut(); }}>
        <Ionicons name="log-out-outline" size={16} color={colors.textSecondary} style={{ marginRight: 8 }} />
        <Text style={styles.signOutText}>Sign Out</Text>
      </TouchableOpacity>

      {/* Delete account — typed DELETE, then Confirm, before the API call */}
      <TouchableOpacity
        style={[styles.deleteAccountBtn, deleteBusy && styles.deleteAccountBtnBusy]}
        onPress={handleDeleteAccount}
        disabled={deleteBusy}
        accessibilityRole="button"
        accessibilityLabel="Delete account"
      >
        <Ionicons name="trash-outline" size={16} color={colors.error} style={{ marginRight: 8 }} />
        <Text style={styles.deleteAccountText}>
          {deleteBusy ? 'Deleting…' : 'Delete Account'}
        </Text>
      </TouchableOpacity>
    </ScrollView>
    )}

    {sportPickVisible && (
      <Modal
        visible
        transparent
        animationType="fade"
        onRequestClose={() => !sportSaving && setSportPickVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.sportOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
        >
          <Pressable
            style={styles.trackBackdrop}
            accessibilityRole="button"
            accessibilityLabel="Close sport picker"
            onPress={() => !sportSaving && setSportPickVisible(false)}
          />
          <View style={styles.sportSheet}>
            <Text style={styles.sportSheetTitle}>{"What's your sport?"}</Text>
            <Text style={styles.sportSheetBody}>
              Select all that apply. Updates your profile right away.
            </Text>
            <ScrollView
              style={styles.sportScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.trackOptions}>
                {PRESET_SPORTS.map((opt) => (
                  <TouchableOpacity
                    key={opt}
                    style={[
                      styles.trackOptionBtn,
                      sportPickSelected.includes(opt) && styles.trackOptionBtnActive,
                    ]}
                    disabled={sportSaving}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setSportPickSelected((prev) =>
                        prev.includes(opt) ? prev.filter((s) => s !== opt) : [...prev, opt],
                      );
                    }}
                  >
                    <Text
                      style={[
                        styles.trackOptionText,
                        sportPickSelected.includes(opt) && styles.trackOptionTextActive,
                      ]}
                    >
                      {opt}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {sportPickSelected.includes(OTHER_SENTINEL) ? (
                <TextInput
                  style={styles.sportOtherInput}
                  placeholder="Type your sport"
                  placeholderTextColor={colors.textMuted}
                  value={sportPickOther}
                  onChangeText={setSportPickOther}
                  maxLength={MAX_OTHER_SPORT_LEN}
                  autoCapitalize="words"
                  autoCorrect
                  editable={!sportSaving}
                />
              ) : null}
            </ScrollView>
            <View style={styles.sportActions}>
              <TouchableOpacity
                style={styles.dateClearBtn}
                disabled={sportSaving}
                onPress={() => setSportPickVisible(false)}
              >
                <Text style={styles.dateClearText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.dateSaveBtn,
                  (!sportPickCanSave || sportSaving) && styles.dateSaveBtnDisabled,
                ]}
                disabled={!sportPickCanSave || sportSaving}
                onPress={() => void persistSport()}
              >
                <Text style={styles.dateSaveText}>{sportSaving ? 'Saving…' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    )}

    {deleteConfirmVisible && (
      <Modal
        visible
        transparent
        animationType="fade"
        onRequestClose={closeDeleteConfirm}
      >
        <KeyboardAvoidingView
          style={styles.sportOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
        >
          <Pressable
            style={styles.trackBackdrop}
            accessibilityRole="button"
            accessibilityLabel="Close delete confirmation"
            onPress={closeDeleteConfirm}
          />
          <View style={styles.sportSheet}>
            <Text style={styles.sportSheetTitle}>Delete your account?</Text>
            <Text style={styles.sportSheetBody}>
              This permanently deletes all your data and cannot be undone. Type DELETE in all caps, then tap Confirm.
            </Text>
            <TextInput
              style={styles.sportOtherInput}
              placeholder="DELETE"
              placeholderTextColor={colors.textMuted}
              value={deleteConfirmText}
              onChangeText={setDeleteConfirmText}
              autoCapitalize="characters"
              autoCorrect={false}
              autoFocus
              editable={!deleteBusy}
              accessibilityLabel="Type DELETE to confirm"
            />
            <View style={styles.sportActions}>
              <TouchableOpacity
                style={styles.dateClearBtn}
                disabled={deleteBusy}
                onPress={closeDeleteConfirm}
              >
                <Text style={styles.deleteConfirmCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.deleteConfirmBtn,
                  (deleteConfirmText !== 'DELETE' || deleteBusy) && styles.dateSaveBtnDisabled,
                ]}
                disabled={deleteConfirmText !== 'DELETE' || deleteBusy}
                onPress={confirmDeleteAccount}
                accessibilityRole="button"
                accessibilityLabel="Confirm delete account"
              >
                <Text style={styles.dateSaveText}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    )}

    {nameModalVisible && (
      <Modal
        visible
        transparent
        animationType="fade"
        onRequestClose={() => !nameSaving && setNameModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.sportOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
        >
          <Pressable
            style={styles.trackBackdrop}
            accessibilityRole="button"
            accessibilityLabel="Close name editor"
            onPress={() => !nameSaving && setNameModalVisible(false)}
          />
          <View style={styles.sportSheet}>
            <Text style={styles.sportSheetTitle}>Your name</Text>
            <Text style={styles.sportSheetBody}>
              Shown at the top of your profile. Clear the field and save to use your sign-in email prefix again.
            </Text>
            <TextInput
              style={styles.sportOtherInput}
              placeholder="Your name"
              placeholderTextColor={colors.textMuted}
              value={nameDraft}
              onChangeText={(t) => setNameDraft(t.slice(0, MAX_DISPLAY_NAME_LEN))}
              maxLength={MAX_DISPLAY_NAME_LEN}
              autoCapitalize="words"
              autoCorrect={false}
              editable={!nameSaving}
              textContentType="name"
            />
            <View style={styles.sportActions}>
              <TouchableOpacity
                style={styles.dateClearBtn}
                disabled={nameSaving}
                onPress={() => setNameModalVisible(false)}
              >
                <Text style={styles.dateClearText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.dateSaveBtn, nameSaving && styles.dateSaveBtnDisabled]}
                disabled={nameSaving}
                onPress={() => void persistDisplayName()}
              >
                <Text style={styles.dateSaveText}>{nameSaving ? 'Saving…' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    )}

    {datePickerVisible && (
      <Modal visible transparent animationType="fade" onRequestClose={() => setDatePickerVisible(false)}>
        <View style={styles.dateOverlay} pointerEvents="box-none">
          <Pressable
            style={styles.trackBackdrop}
            accessibilityRole="button"
            accessibilityLabel="Close date picker"
            onPress={() => setDatePickerVisible(false)}
          />
          <View style={styles.dateSheet}>
            <FutureDatePicker
              value={pendingDate}
              minimumDate={new Date()}
              onChange={setPendingDate}
            />
            <View style={styles.dateActions}>
              <TouchableOpacity
                style={styles.dateClearBtn}
                onPress={() => {
                  setDatePickerVisible(false);
                  void persistCompDate(null);
                }}
              >
                <Text style={styles.dateClearText}>Clear</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.dateSaveBtn}
                onPress={() => {
                  setDatePickerVisible(false);
                  void persistCompDate(toLocalISODate(pendingDate));
                }}
              >
                <Text style={styles.dateSaveText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    )}
    <PromoCodeSheet
      visible={promoSheetVisible}
      creatorOnly
      onClose={() => setPromoSheetVisible(false)}
      onRedeemed={handlePromoRedeemed}
      onValidatedPreAuth={() => setPromoSheetVisible(false)}
    />
    <StreakSheet
      visible={streakSheetVisible}
      onClose={() => setStreakSheetVisible(false)}
      currentStreak={streak?.current_streak ?? 0}
      longestStreak={streak?.longest_streak ?? 0}
      totalLessons={totalCompletions}
      recentActiveDates={streak?.recent_active_dates ?? []}
      freezeAvailable={streakFreezeIsAvailable(streak)}
      freezeResetsOn={streak?.streak_freeze_resets_on ?? null}
    />
    {goalEditorMode && (
      <GoalDatePrompt
        visible
        mode={goalEditorMode}
        initialDate={competitionDate}
        initialDetails={goalDetails}
        defaultSports={profileSports}
        onSave={saveGoalDate}
        onClose={() => setGoalEditorMode(null)}
      />
    )}
    </>
  );
}

function StatColumn({
  label,
  value,
  icon,
  iconColor,
  iconBg,
}: {
  label: string;
  value: number;
  icon: keyof typeof Ionicons.glyphMap;
  iconColor: string;
  iconBg?: string;
}) {
  return (
    <View style={styles.statCol}>
      <View style={[styles.statIconWrap, iconBg ? { backgroundColor: iconBg } : undefined]}>
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function ProfileRow({
  icon,
  label,
  value,
  chevron,
  onPress,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value?: string;
  chevron?: boolean;
  onPress?: () => void;
  last?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.profileRow, last && styles.profileRowLast]}
      activeOpacity={onPress ? 0.7 : 1}
      onPress={onPress}
      disabled={!onPress}
    >
      <View style={styles.rowLeft}>
        <View style={styles.rowIconWrap}>
          <Ionicons name={icon} size={17} color={colors.accentLight} />
        </View>
        <Text style={styles.rowLabel}>{label}</Text>
      </View>
      {chevron ? (
        <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
      ) : (
        <Text style={styles.rowValue} numberOfLines={1}>
          {value}
        </Text>
      )}
    </TouchableOpacity>
  );
}

function ProfileToggleRow({
  icon,
  label,
  value,
  disabled,
  onValueChange,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (v: boolean) => void;
  last?: boolean;
}) {
  return (
    <View style={[styles.profileRow, last && styles.profileRowLast]}>
      <View style={styles.rowLeft}>
        <View style={styles.rowIconWrap}>
          <Ionicons name={icon} size={17} color={colors.accentLight} />
        </View>
        <Text style={styles.rowLabel}>{label}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.border, true: colors.accent }}
        thumbColor={colors.white}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 64,
    paddingBottom: TAB_BAR_CLEARANCE,
  },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 32,
  },
  brand: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 3,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  streakNum: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  countdownPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  countdownText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.5,
  },

  // Identity Hero
  heroSection: {
    alignItems: 'center',
    marginBottom: 32,
  },
  avatarOuter: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: 'rgba(139, 92, 246, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.accentSubtle,
    borderWidth: 1.5,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userName: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  userSport: {
    fontSize: 13,
    color: colors.textSecondary,
    letterSpacing: 0.5,
    textAlign: 'center',
    paddingHorizontal: spacing.xl,
  },
  userSportMuted: {
    fontSize: 13,
    color: colors.textMuted,
    letterSpacing: 0.3,
    fontStyle: 'italic',
  },

  statsErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 16,
  },
  statsErrorText: {
    flex: 1,
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  statsRetryBtn: {
    marginLeft: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minWidth: 64,
    alignItems: 'center',
  },
  statsRetryText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.accentLight,
  },
  devStreakHint: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
    marginBottom: 10,
    paddingHorizontal: 4,
  },

  // Stats Card
  statsCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    borderTopWidth: 2,
    borderTopColor: 'rgba(139, 92, 246, 0.3)',
    paddingTop: 22,
    paddingBottom: 16,
    marginBottom: 36,
  },
  statsColumns: {
    flexDirection: 'row',
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
  },
  statIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  statValue: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.textPrimary,
    lineHeight: 36,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginTop: 2,
  },
  lastActiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    marginHorizontal: 20,
  },
  lastActiveText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
    letterSpacing: 0.3,
  },
  countdownCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 16,
    paddingHorizontal: 18,
    marginBottom: 36,
  },
  countdownIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownTextCol: {
    flex: 1,
  },
  countdownDays: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  countdownLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
    marginTop: 1,
  },

  // Settings section
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 1.5,
    marginBottom: 12,
    marginLeft: 4,
  },
  rowsContainer: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginBottom: 16,
  },
  profileRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  profileRowLast: {
    borderBottomWidth: 0,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  rowIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  rowValue: {
    flexShrink: 1,
    marginLeft: spacing.md,
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'right',
  },

  trackBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
  },
  sportOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sportSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomWidth: 0,
    maxHeight: '88%',
    zIndex: 2,
    elevation: 12,
  },
  sportSheetTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  sportSheetBody: {
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: 14,
  },
  sportScroll: {
    maxHeight: 340,
  },
  sportOtherInput: {
    marginTop: 4,
    marginBottom: 12,
    backgroundColor: colors.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  sportActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  trackOptions: { gap: 12 },
  trackOptionBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  trackOptionBtnActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  trackOptionText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  trackOptionTextActive: {
    color: colors.accentLight,
  },
  // Date picker
  dateOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  dateSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 40,
    paddingHorizontal: 20,
    paddingTop: 16,
    zIndex: 2,
    elevation: 12,
  },
  dateActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  dateClearBtn: {
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  dateClearText: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.error,
  },
  deleteConfirmBtn: {
    backgroundColor: colors.error,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 32,
  },
  deleteConfirmCancelText: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  dateSaveBtn: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 32,
  },
  dateSaveBtnDisabled: {
    opacity: 0.45,
  },
  dateSaveText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.white,
  },

  // Community card — visually distinct from settings rows
  communityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(139, 92, 246, 0.08)',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(139, 92, 246, 0.30)',
    paddingVertical: 18,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  communityCardLocked: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    opacity: 0.72,
  },
  communityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 14,
  },
  communityIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  communityText: { flex: 1 },
  communityTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  communitySubtitle: {
    fontSize: 13,
    color: colors.accentLight,
    fontWeight: '600',
  },
  communityIconWrapLocked: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  communityTitleLocked: {
    color: colors.textSecondary,
  },
  communitySubtitleLocked: {
    color: colors.textMuted,
    fontWeight: '500',
  },
  communityBadge: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  communityBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: 0.4,
  },

  // Sign out — same chrome as settings rows, muted label
  signOutBtn: {
    marginTop: 48,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  signOutText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },

  // Delete account — full-width destructive hint (tint + border), stronger than sign out
  deleteAccountBtn: {
    marginTop: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.28)',
    backgroundColor: 'rgba(239, 68, 68, 0.07)',
  },
  deleteAccountBtnBusy: {
    opacity: 0.55,
  },
  deleteAccountText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.error,
    letterSpacing: 0.2,
  },
});
