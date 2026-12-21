import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { colors, TAB_BAR_CLEARANCE } from '@/lib/theme';
import { MEET_GOLD, STREAK_FLAME } from '@/lib/road/colors';
import { diffDays, monthDayUpper } from '@/lib/road/format';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import type { ActiveRoad, Level, Meet } from '@/lib/road/types';
import { LEVEL_OPTIONS } from '@/components/road/setup/LevelStep';
import { ProfileSettingsSheet } from './ProfileSettingsSheet';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// Strava-inspired dark mode: deep coal canvas gaps between full-bleed matte bands.
const CANVAS_DEEP = '#121213';
const BAND_BG = '#1C1C1E';
const CONTROL_BG = '#262629';
const HAIRLINE = 'rgba(255, 255, 255, 0.08)';
const ICE_BLUE = '#7dd3fc';
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

type Props = {
  displayName: string;
  sportLine: string;
  road: ActiveRoad | null;
  rScore: number | null;
  streak: number;
  longestStreak: number;
  totalCompletions: number | null;
  lastActiveText: string | null;
  recentActiveDates: string[];
  freezeAvailable: boolean;
  freezeResetsOn: string | null;
  statsError: string;
  statsLoading: boolean;
  onRetryStats: () => void;
  onBrandTap: () => void;
  goalDaysLeft: number | null;
  onOpenGoal: () => void;
  onOpenStreak: () => void;
  showCountdown: boolean;
  daysUntilCompetition: number | null;
  referralVisible: boolean;
  hasPremiumAccess: boolean;
  entitlementStatus: string | null;
  onInvite: () => void;
  nameValue: string;
  onEditName: () => void;
  competitionDate: string | null;
  competitionValue: string;
  onEditCompetition: () => void;
  sportValue: string;
  onEditSport: () => void;
  onOpenJournal: () => void;
  onRateApp: () => void;
  canSwitchRoad: boolean;
  onSwitchRoad: () => void;
  pushRemindersEnabled: boolean;
  pushRemindersBusy: boolean;
  onPushToggle: (value: boolean) => void;
  superwallEnabled: boolean;
  restoreBusy: boolean;
  onRestore: () => void;
  onManageSubscription: () => void;
  onPromo: () => void;
  onTerms: () => void;
  onPrivacy: () => void;
  isDevAccount: boolean;
  devToolsVisible: boolean;
  devDay: number | null;
  devDayBusy: boolean;
  onDevSetDay: (day: number) => void;
  onJumpPaywall: () => void;
  onSignOut: () => void;
  deleteBusy: boolean;
  onDeleteAccount: () => void;
};

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'R';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function levelLabel(level: Level | null | undefined): string | null {
  if (!level) return null;
  return LEVEL_OPTIONS.find((opt) => opt.value === level)?.label ?? null;
}

function meetName(meet: Meet): string {
  return meet.name ?? (meet.kind === 'time_trial' ? 'Time trial' : 'Meet');
}

function parseYmdParts(ymd: string | null | undefined): {
  month: string;
  day: number;
  weekday: string;
} | null {
  if (!ymd) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return { month: SHORT_MONTHS[mo - 1], day: d, weekday: SHORT_WEEKDAYS[wd] };
}

function ymdOf(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function buildLastSevenDays(): { ymd: string; letter: string; dayNum: number; today: boolean }[] {
  const now = new Date();
  const todayYmd = getDeviceLocalCalendarYmd();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
    const ymd = ymdOf(d);
    return {
      ymd,
      letter: WEEKDAY_LETTERS[d.getDay()],
      dayNum: d.getDate(),
      today: ymd === todayYmd,
    };
  });
}

function computeMeetRunway(road: ActiveRoad, nextMeet: Meet): { pct: number; startLabel: string } {
  if (nextMeet.days_until <= 0) {
    return { pct: 1, startLabel: `Day ${road.day_number}` };
  }
  // Start the runway from the most recent passed meet if one exists after started_on, else started_on.
  const passed = road.meets.filter((m) => m.days_until < 0);
  const lastPassed = passed.length > 0 ? passed[passed.length - 1] : null;
  const segmentStart =
    lastPassed && lastPassed.date > road.started_on ? lastPassed.date : road.started_on;
  const totalSpan = diffDays(segmentStart, nextMeet.date);
  const elapsed = diffDays(segmentStart, road.today.date);
  const raw =
    totalSpan != null && totalSpan > 0 && elapsed != null ? elapsed / totalSpan : 0.1;
  const pct = Math.max(0.06, Math.min(0.96, raw));
  const startLabel = lastPassed && segmentStart === lastPassed.date
    ? `Since ${monthDayUpper(lastPassed.date)}`
    : `Day ${road.day_number}`;
  return { pct, startLabel };
}

function lightHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function TesterProfileView(props: Props) {
  const router = useRouter();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const road = props.road;
  const nextMeet = road?.next_meet ?? null;
  const upcomingMeets = useMemo(
    () => (road ? road.meets.filter((m) => m.days_until >= 0) : []),
    [road],
  );
  const extraUpcomingCount = Math.max(0, upcomingMeets.length - 1);
  const nextMeetParts = useMemo(() => parseYmdParts(nextMeet?.date), [nextMeet?.date]);
  const compDateParts = useMemo(() => parseYmdParts(props.competitionDate), [props.competitionDate]);
  const runway = useMemo(
    () => (road && nextMeet ? computeMeetRunway(road, nextMeet) : null),
    [road, nextMeet],
  );

  const level = levelLabel(road?.profile.level);
  const sportDisplay = props.sportLine || road?.event || '';
  const roadSubLine = road
    ? [`Day ${road.day_number}`, level].filter(Boolean).join(' · ')
    : props.lastActiveText;
  const score = road?.r_score?.value ?? props.rScore;
  const showInvite = props.referralVisible && props.hasPremiumAccess;
  const isTrialInviteLocked = props.entitlementStatus === 'trial';
  const showReviewButton = Platform.OS === 'ios';

  const activeSet = useMemo(() => new Set(props.recentActiveDates), [props.recentActiveDates]);
  const sevenDays = useMemo(() => buildLastSevenDays(), [props.recentActiveDates]);
  const activeCountThisWeek = useMemo(
    () => sevenDays.reduce((acc, d) => acc + (activeSet.has(d.ymd) ? 1 : 0), 0),
    [sevenDays, activeSet],
  );
  const isAtPersonalBest = props.streak > 1 && props.streak >= props.longestStreak;

  const openMeets = () => {
    lightHaptic();
    router.push('/road-meets' as any);
  };

  return (
    <>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* BAND 1: Athlete Header (Strava-style full-bleed top band) */}
        <View style={styles.headerBand}>
          <View style={styles.topBar}>
            <Pressable onPress={props.onBrandTap} hitSlop={8}>
              <Text style={styles.brand}>RELENTLESS</Text>
            </Pressable>
            <TouchableOpacity
              style={styles.settingsBtn}
              activeOpacity={0.65}
              hitSlop={10}
              onPress={() => {
                lightHaptic();
                setSettingsOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Open settings"
            >
              <Ionicons name="settings-outline" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.identityRow}>
            <TouchableOpacity
              style={styles.avatar}
              activeOpacity={0.75}
              onPress={props.onEditName}
              accessibilityRole="button"
              accessibilityLabel="Edit your name"
            >
              <Text style={styles.avatarText}>{initialsFromName(props.displayName)}</Text>
            </TouchableOpacity>

            <View style={styles.identityCopy}>
              {/* Tap name directly to edit */}
              <TouchableOpacity
                style={styles.editableLine}
                activeOpacity={0.65}
                hitSlop={{ top: 6, bottom: 4, left: 4, right: 8 }}
                onPress={props.onEditName}
                accessibilityRole="button"
                accessibilityLabel={`Name: ${props.displayName}. Tap to edit`}
              >
                <Text style={styles.name} numberOfLines={1}>
                  {props.displayName}
                </Text>
                <Ionicons name="pencil-outline" size={14} color={colors.textMuted} />
              </TouchableOpacity>

              {/* Tap sport directly to edit */}
              <TouchableOpacity
                style={styles.editableLine}
                activeOpacity={0.65}
                hitSlop={{ top: 4, bottom: 6, left: 4, right: 8 }}
                onPress={props.onEditSport}
                accessibilityRole="button"
                accessibilityLabel={
                  sportDisplay ? `Sport: ${sportDisplay}. Tap to edit` : 'Add your sport'
                }
              >
                <Text
                  style={sportDisplay ? styles.sportText : styles.sportPlaceholder}
                  numberOfLines={1}
                >
                  {sportDisplay || 'Add your sport'}
                </Text>
                <Ionicons
                  name="pencil-outline"
                  size={12}
                  color={sportDisplay ? colors.textMuted : colors.accentLight}
                />
              </TouchableOpacity>

              {roadSubLine ? (
                <Text style={styles.subMeta} numberOfLines={1}>
                  {roadSubLine}
                </Text>
              ) : null}
            </View>

            {score != null ? <CleanRScoreRing value={score} /> : null}
          </View>

          {props.statsError ? (
            <View style={styles.errorRow}>
              <Ionicons name="cloud-offline-outline" size={16} color={colors.error} />
              <Text style={styles.errorText} numberOfLines={2}>
                {props.statsError}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  lightHaptic();
                  props.onRetryStats();
                }}
                disabled={props.statsLoading}
                hitSlop={8}
              >
                {props.statsLoading ? (
                  <ActivityIndicator color={colors.accentLight} size="small" />
                ) : (
                  <Text style={styles.retryText}>Retry</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Strava-style prominent CTA bar: Invite a teammate + Leave a review */}
          {showInvite || showReviewButton ? (
            <View style={styles.ctaBar}>
              {showInvite ? (
                <TouchableOpacity
                  style={[
                    styles.ctaPrimary,
                    isTrialInviteLocked && styles.ctaLocked,
                  ]}
                  activeOpacity={isTrialInviteLocked ? 1 : 0.82}
                  disabled={isTrialInviteLocked}
                  onPress={props.onInvite}
                  accessibilityRole="button"
                  accessibilityLabel="Invite a teammate"
                >
                  <View style={styles.ctaTitleRow}>
                    <Ionicons
                      name={isTrialInviteLocked ? 'lock-closed' : 'people'}
                      size={15}
                      color={isTrialInviteLocked ? colors.textMuted : colors.white}
                    />
                    <Text
                      style={[
                        styles.ctaPrimaryTitle,
                        isTrialInviteLocked && styles.ctaLockedTitle,
                      ]}
                      numberOfLines={1}
                    >
                      Invite a teammate
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.ctaPrimarySub,
                      isTrialInviteLocked && styles.ctaLockedSub,
                    ]}
                    numberOfLines={1}
                  >
                    {isTrialInviteLocked
                      ? 'Unlocks after first payment'
                      : 'You both get 20% OFF'}
                  </Text>
                </TouchableOpacity>
              ) : null}

              {showReviewButton ? (
                <TouchableOpacity
                  style={styles.ctaSecondary}
                  activeOpacity={0.78}
                  onPress={props.onRateApp}
                  accessibilityRole="button"
                  accessibilityLabel="Give us a review"
                >
                  <View style={styles.ctaTitleRow}>
                    <Ionicons name="star" size={14} color={MEET_GOLD} />
                    <Text style={styles.ctaSecondaryTitle} numberOfLines={1}>
                      Give us a review
                    </Text>
                  </View>
                  <Text style={styles.ctaSecondarySub} numberOfLines={1}>
                    Rate on App Store
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* BAND 2: Streak & Weekly Rhythm — connected consecutive-day chain + calendar strip */}
        <TouchableOpacity
          style={styles.band}
          activeOpacity={0.85}
          onPress={props.onOpenStreak}
          accessibilityRole="button"
          accessibilityLabel={`Current streak ${props.streak} days. View weekly activity`}
        >
          <View style={styles.bandHeader}>
            <Text style={styles.bandEyebrow}>CONSISTENCY</Text>
            <View style={styles.bandLinkRow}>
              {props.freezeAvailable ? (
                <View style={styles.freezeChip}>
                  <Ionicons name="snow" size={12} color={ICE_BLUE} />
                  <Text style={styles.freezeChipText}>Freeze ready</Text>
                </View>
              ) : null}
              <Ionicons name="chevron-forward" size={15} color={colors.textMuted} />
            </View>
          </View>

          <View style={styles.streakHeroRow}>
            <Ionicons
              name="flame"
              size={28}
              color={props.streak > 0 ? STREAK_FLAME : colors.textMuted}
              style={styles.streakFlameIcon}
            />
            <Text style={styles.streakHeroNum}>{props.streak}</Text>
            <View style={styles.streakHeroCopy}>
              <View style={styles.streakLabelLine}>
                <Text style={styles.streakHeroLabel}>day streak</Text>
                {isAtPersonalBest ? (
                  <Text style={styles.bestTag}>NEW BEST</Text>
                ) : null}
              </View>
              <Text style={styles.streakHeroSub}>
                {activeCountThisWeek === 7
                  ? 'Perfect week · 7 of 7 days'
                  : `${activeCountThisWeek} of last 7 days`}
              </Text>
            </View>
          </View>

          {/* 7-day connected rhythm strip with weekday + calendar date */}
          <View style={styles.rhythmStrip}>
            {sevenDays.map((day, idx) => {
              const active = activeSet.has(day.ymd);
              const prevActive = idx > 0 && activeSet.has(sevenDays[idx - 1].ymd);
              const nextActive =
                idx < sevenDays.length - 1 && activeSet.has(sevenDays[idx + 1].ymd);
              return (
                <View
                  key={day.ymd}
                  style={[styles.rhythmCol, day.today && styles.rhythmColToday]}
                >
                  <Text
                    style={[
                      styles.rhythmLetter,
                      day.today && styles.rhythmLetterToday,
                    ]}
                  >
                    {day.letter}
                  </Text>

                  <View style={styles.rhythmDotRow}>
                    {active && prevActive ? <View style={styles.chainLeft} /> : null}
                    {active && nextActive ? <View style={styles.chainRight} /> : null}
                    <View
                      style={[
                        styles.rhythmDot,
                        active && styles.rhythmDotActive,
                        day.today && !active && styles.rhythmDotTodayIdle,
                      ]}
                    >
                      {active ? (
                        <Ionicons name="checkmark" size={14} color="#121213" />
                      ) : day.today ? (
                        <View style={styles.todayPip} />
                      ) : null}
                    </View>
                  </View>

                  <Text
                    style={[
                      styles.rhythmDate,
                      active && styles.rhythmDateActive,
                      day.today && styles.rhythmDateToday,
                    ]}
                  >
                    {day.dayNum}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* Crisp 3-up precision stats footer */}
          <View style={styles.streakStatsBar}>
            <View style={styles.streakStatCell}>
              <Text style={styles.statLabel}>THIS WEEK</Text>
              <Text style={styles.statValue}>{`${activeCountThisWeek} / 7`}</Text>
            </View>
            <View style={styles.statVertRule} />
            <View style={[styles.streakStatCell, styles.streakStatCellMid]}>
              <Text style={styles.statLabel}>BEST STREAK</Text>
              <Text style={styles.statValue}>{`${props.longestStreak}d`}</Text>
            </View>
            <View style={styles.statVertRule} />
            <View style={[styles.streakStatCell, styles.streakStatCellEnd]}>
              <Text style={styles.statLabel}>LESSONS</Text>
              <Text style={styles.statValue}>
                {props.totalCompletions != null ? props.totalCompletions : '—'}
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* BAND 3: Next Meet / Competition Date — race-day calendar stub + runway */}
        <TouchableOpacity
          style={styles.band}
          activeOpacity={0.82}
          onPress={road ? openMeets : props.onEditCompetition}
          accessibilityRole="button"
          accessibilityLabel={road ? 'Manage meets and races' : 'Edit competition date'}
        >
          <View style={styles.bandHeader}>
            <View style={styles.eyebrowWithIcon}>
              <Ionicons
                name={road ? 'flag' : 'calendar-outline'}
                size={12}
                color={road ? MEET_GOLD : colors.accentLight}
              />
              <Text
                style={[
                  styles.bandEyebrow,
                  road && nextMeet && { color: MEET_GOLD },
                ]}
              >
                {nextMeet
                  ? nextMeet.kind === 'time_trial'
                    ? 'NEXT TIME TRIAL'
                    : 'NEXT MEET'
                  : road
                    ? 'MEETS & RACES'
                    : 'COMPETITION DATE'}
              </Text>
            </View>
            <Text style={[styles.bandLink, road && { color: MEET_GOLD }]}>
              {nextMeet || props.showCountdown ? 'Manage' : '+ Add'}
            </Text>
          </View>

          {nextMeet && nextMeetParts ? (
            <>
              <View style={styles.meetHero}>
                {/* Race-date calendar stub */}
                <View style={styles.dateStub}>
                  <Text style={styles.dateStubMonth}>{nextMeetParts.month}</Text>
                  <Text style={styles.dateStubDay}>{nextMeetParts.day}</Text>
                </View>

                <View style={styles.meetHeroCopy}>
                  <Text style={styles.meetTitle} numberOfLines={2}>
                    {meetName(nextMeet)}
                  </Text>
                  <Text style={styles.meetSubline} numberOfLines={1}>
                    {`${nextMeet.kind === 'time_trial' ? 'Time trial' : 'Meet'} · ${nextMeetParts.weekday}, ${nextMeetParts.month[0]}${nextMeetParts.month.slice(1).toLowerCase()} ${nextMeetParts.day}`}
                  </Text>
                </View>

                <View style={styles.meetCountdownCol}>
                  <Text
                    style={[
                      styles.meetBigNum,
                      nextMeet.days_until === 0 && styles.meetBigWord,
                    ]}
                  >
                    {nextMeet.days_until === 0 ? 'TODAY' : String(nextMeet.days_until)}
                  </Text>
                  {nextMeet.days_until > 0 ? (
                    <Text style={styles.meetBigCaption}>
                      {nextMeet.days_until === 1 ? 'DAY TO GO' : 'DAYS TO GO'}
                    </Text>
                  ) : (
                    <Text style={styles.meetBigCaption}>RACE DAY</Text>
                  )}
                </View>
              </View>

              {/* Precision road-to-meet runway bar */}
              {runway ? (
                <View style={styles.runwayBlock}>
                  <View style={styles.runwayTrackRow}>
                    <View style={styles.runwayTrack}>
                      <View
                        style={[
                          styles.runwayFill,
                          { width: `${Math.round(runway.pct * 100)}%` },
                        ]}
                      />
                      <View
                        style={[
                          styles.runwayDot,
                          { left: `${Math.round(runway.pct * 100)}%` },
                        ]}
                      />
                    </View>
                    <Ionicons
                      name="flag"
                      size={13}
                      color={MEET_GOLD}
                      style={styles.runwayFlag}
                    />
                  </View>
                  <View style={styles.runwayLabels}>
                    <Text style={styles.runwayLabelText}>{runway.startLabel}</Text>
                    <Text style={styles.runwayLabelRight}>
                      {monthDayUpper(nextMeet.date)}
                    </Text>
                  </View>
                </View>
              ) : null}

              {extraUpcomingCount > 0 ? (
                <View style={styles.extraMeetsRow}>
                  <Text style={styles.extraMeetsText}>
                    {`+ ${extraUpcomingCount} more ${extraUpcomingCount === 1 ? 'meet' : 'meets'} on your road`}
                  </Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
                </View>
              ) : null}
            </>
          ) : road ? (
            <View style={styles.meetEmptyRow}>
              <View style={styles.dateStubEmpty}>
                <Ionicons name="flag-outline" size={20} color={MEET_GOLD} />
              </View>
              <View style={styles.meetHeroCopy}>
                <Text style={styles.meetEmptyTitle}>No upcoming meet set</Text>
                <Text style={styles.meetSubline}>
                  Add a meet or time trial to anchor your road
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </View>
          ) : props.showCountdown && props.daysUntilCompetition != null && compDateParts ? (
            <View style={styles.meetHero}>
              <View style={[styles.dateStub, styles.dateStubPurple]}>
                <Text style={[styles.dateStubMonth, { color: colors.accentLight }]}>
                  {compDateParts.month}
                </Text>
                <Text style={styles.dateStubDay}>{compDateParts.day}</Text>
              </View>

              <View style={styles.meetHeroCopy}>
                <Text style={styles.meetTitle}>Competition Day</Text>
                <Text style={styles.meetSubline}>
                  {`${compDateParts.weekday}, ${compDateParts.month[0]}${compDateParts.month.slice(1).toLowerCase()} ${compDateParts.day} · Tap to edit`}
                </Text>
              </View>

              <View style={styles.meetCountdownCol}>
                <Text style={styles.meetBigNum}>{props.daysUntilCompetition}</Text>
                <Text style={[styles.meetBigCaption, { color: colors.accentLight }]}>
                  {props.daysUntilCompetition === 1 ? 'DAY TO GO' : 'DAYS TO GO'}
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.meetEmptyRow}>
              <View style={styles.dateStubEmpty}>
                <Ionicons name="calendar-outline" size={20} color={colors.accentLight} />
              </View>
              <View style={styles.meetHeroCopy}>
                <Text style={styles.meetEmptyTitle}>Set a competition date</Text>
                <Text style={styles.meetSubline}>Track your countdown to game day</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </View>
          )}
        </TouchableOpacity>

        {/* BAND 4: Clean Strava-style navigation list */}
        <View style={styles.listBand}>
          <TouchableOpacity
            style={[styles.listRow, props.canSwitchRoad && styles.listRowDivider]}
            activeOpacity={0.7}
            onPress={props.onOpenJournal}
            accessibilityRole="button"
            accessibilityLabel="Journal Entries"
          >
            <Ionicons name="journal-outline" size={20} color={colors.textSecondary} />
            <View style={styles.listCopy}>
              <Text style={styles.listTitle}>Journal Entries</Text>
              <Text style={styles.listSub}>Reflections and lesson notes</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </TouchableOpacity>

          {props.canSwitchRoad ? (
            <TouchableOpacity
              style={styles.listRow}
              activeOpacity={0.7}
              onPress={props.onSwitchRoad}
              accessibilityRole="button"
              accessibilityLabel="Switch to Zoe's road"
            >
              <Ionicons name="trail-sign-outline" size={20} color={colors.accentLight} />
              <View style={styles.listCopy}>
                <Text style={styles.listTitle}>{"Switch to Zoe's road"}</Text>
                <Text style={styles.listSub}>Personalized distance running road</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* BAND 5: Bottom Sign Out & Delete Account */}
        <View style={styles.listBand}>
          <TouchableOpacity
            style={[styles.listRow, styles.listRowDivider]}
            activeOpacity={0.7}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              props.onSignOut();
            }}
            accessibilityRole="button"
          >
            <Ionicons name="log-out-outline" size={20} color={colors.textSecondary} />
            <Text style={styles.signOutLabel}>Sign Out</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.listRow, props.deleteBusy && styles.btnDisabled]}
            activeOpacity={0.7}
            disabled={props.deleteBusy}
            onPress={props.onDeleteAccount}
            accessibilityRole="button"
            accessibilityLabel="Delete account"
          >
            <Ionicons name="trash-outline" size={19} color={colors.error} />
            <Text style={styles.deleteLabel}>
              {props.deleteBusy ? 'Deleting…' : 'Delete Account'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <ProfileSettingsSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        hasRoad={road != null}
        nameValue={props.nameValue}
        onEditName={props.onEditName}
        sportValue={props.sportValue}
        onEditSport={props.onEditSport}
        competitionValue={props.competitionValue}
        onEditCompetition={props.onEditCompetition}
        onOpenMeets={openMeets}
        pushRemindersEnabled={props.pushRemindersEnabled}
        pushRemindersBusy={props.pushRemindersBusy}
        onPushToggle={props.onPushToggle}
        superwallEnabled={props.superwallEnabled}
        restoreBusy={props.restoreBusy}
        onRestore={props.onRestore}
        onManageSubscription={props.onManageSubscription}
        onPromo={props.onPromo}
        onRateApp={props.onRateApp}
        canSwitchRoad={props.canSwitchRoad}
        onSwitchRoad={props.onSwitchRoad}
        onTerms={props.onTerms}
        onPrivacy={props.onPrivacy}
        isDevAccount={props.isDevAccount}
        devToolsVisible={props.devToolsVisible}
        devDay={props.devDay}
        devDayBusy={props.devDayBusy}
        onDevSetDay={props.onDevSetDay}
        onJumpPaywall={props.onJumpPaywall}
        onSignOut={props.onSignOut}
        deleteBusy={props.deleteBusy}
        onDeleteAccount={props.onDeleteAccount}
      />
    </>
  );
}

const RING_SIZE = 54;
const RING_STROKE = 4;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function CleanRScoreRing({ value }: { value: number }) {
  const pct = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const sweep = useRef(new Animated.Value(pct)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    Animated.timing(sweep, {
      toValue: pct,
      duration: 600,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [pct, sweep]);

  const dashOffset = sweep.interpolate({
    inputRange: [0, 100],
    outputRange: [RING_CIRCUMFERENCE, 0],
    extrapolate: 'clamp',
  });

  return (
    <View
      style={styles.rScoreWrap}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`R Score ${Math.round(pct)}`}
    >
      <View style={{ width: RING_SIZE, height: RING_SIZE }}>
        <Svg width={RING_SIZE} height={RING_SIZE}>
          <Circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            stroke={colors.ringTrack}
            strokeWidth={RING_STROKE}
            fill="none"
          />
          <AnimatedCircle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            stroke={colors.accentLight}
            strokeWidth={RING_STROKE}
            fill="none"
            strokeDasharray={`${RING_CIRCUMFERENCE}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
          />
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.ringCenter]}>
          <Text style={styles.ringValue}>{Math.round(pct)}</Text>
        </View>
      </View>
      <Text style={styles.ringCaption}>R SCORE</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: CANVAS_DEEP,
  },
  content: {
    gap: 8,
    paddingBottom: TAB_BAR_CLEARANCE + 12,
  },

  // Band 1: Header + Identity + CTAs
  headerBand: {
    backgroundColor: BAND_BG,
    paddingTop: 64,
    paddingBottom: 20,
    paddingHorizontal: 18,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    height: 36,
  },
  brand: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 3,
  },
  settingsBtn: {
    width: 36,
    height: 36,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },

  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 18,
  },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: CONTROL_BG,
    borderWidth: 2,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 0.4,
  },
  identityCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  editableLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  name: {
    fontSize: 23,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: colors.textPrimary,
    flexShrink: 1,
  },
  sportText: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: colors.textSecondary,
    flexShrink: 1,
  },
  sportPlaceholder: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: colors.accentLight,
    flexShrink: 1,
  },
  subMeta: {
    marginTop: 1,
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textMuted,
  },

  // R Score Ring
  rScoreWrap: {
    alignItems: 'center',
    gap: 3,
  },
  ringCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringValue: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  ringCaption: {
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 1.1,
    color: colors.textMuted,
  },

  // Error Row
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.10)',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: colors.textSecondary,
  },
  retryText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.accentLight,
  },

  // Strava 2-Button CTA Bar
  ctaBar: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  ctaPrimary: {
    flex: 1.15,
    backgroundColor: colors.accent,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  ctaLocked: {
    backgroundColor: CONTROL_BG,
  },
  ctaTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ctaPrimaryTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.white,
    flexShrink: 1,
  },
  ctaLockedTitle: {
    color: colors.textSecondary,
  },
  ctaPrimarySub: {
    marginTop: 2,
    fontSize: 11.5,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.85)',
  },
  ctaLockedSub: {
    color: colors.textMuted,
  },
  ctaSecondary: {
    flex: 1,
    backgroundColor: CONTROL_BG,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  ctaSecondaryTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    flexShrink: 1,
  },
  ctaSecondarySub: {
    marginTop: 2,
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.textSecondary,
  },

  // Standard Full-Bleed Band
  band: {
    backgroundColor: BAND_BG,
    paddingVertical: 18,
    paddingHorizontal: 18,
  },
  bandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  eyebrowWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bandEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    color: colors.textSecondary,
  },
  bandLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bandLink: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.accentLight,
  },

  // Band 2: Consistency / Streak Hero + Connected 7-Day Chain
  freezeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  freezeChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: ICE_BLUE,
  },
  streakHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  streakFlameIcon: {
    marginTop: -2,
  },
  streakHeroNum: {
    fontSize: 40,
    lineHeight: 44,
    fontWeight: '800',
    letterSpacing: -1.2,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  streakHeroCopy: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  streakLabelLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  streakHeroLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  bestTag: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: MEET_GOLD,
  },
  streakHeroSub: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },

  rhythmStrip: {
    flexDirection: 'row',
    marginTop: 18,
  },
  rhythmCol: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 10,
  },
  rhythmColToday: {
    backgroundColor: CONTROL_BG,
  },
  rhythmLetter: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.textMuted,
    marginBottom: 8,
  },
  rhythmLetterToday: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  rhythmDotRow: {
    width: '100%',
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chainLeft: {
    position: 'absolute',
    left: 0,
    right: '50%',
    height: 8,
    backgroundColor: 'rgba(245, 158, 11, 0.28)',
  },
  chainRight: {
    position: 'absolute',
    left: '50%',
    right: 0,
    height: 8,
    backgroundColor: 'rgba(245, 158, 11, 0.28)',
  },
  rhythmDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#29292D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rhythmDotActive: {
    backgroundColor: STREAK_FLAME,
  },
  rhythmDotTodayIdle: {
    backgroundColor: '#1C1C1E',
    borderWidth: 1.5,
    borderColor: colors.accentLight,
  },
  todayPip: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accentLight,
  },
  rhythmDate: {
    marginTop: 7,
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  rhythmDateActive: {
    color: colors.textSecondary,
  },
  rhythmDateToday: {
    color: colors.textPrimary,
    fontWeight: '700',
  },

  streakStatsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  streakStatCell: {
    flex: 1,
  },
  streakStatCellMid: {
    paddingLeft: 14,
  },
  streakStatCellEnd: {
    paddingLeft: 14,
  },
  statVertRule: {
    width: StyleSheet.hairlineWidth,
    height: 28,
    backgroundColor: HAIRLINE,
  },
  statLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.7,
    color: colors.textMuted,
  },
  statValue: {
    marginTop: 3,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },

  // Band 3: Next Meet / Competition Date — Calendar Stub + Runway
  meetHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  dateStub: {
    width: 48,
    height: 52,
    borderRadius: 10,
    backgroundColor: CONTROL_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateStubPurple: {
    backgroundColor: CONTROL_BG,
  },
  dateStubEmpty: {
    width: 48,
    height: 52,
    borderRadius: 10,
    backgroundColor: CONTROL_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateStubMonth: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: MEET_GOLD,
  },
  dateStubDay: {
    marginTop: 1,
    fontSize: 20,
    lineHeight: 23,
    fontWeight: '800',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  meetHeroCopy: {
    flex: 1,
    minWidth: 0,
  },
  meetTitle: {
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: colors.textPrimary,
  },
  meetEmptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  meetSubline: {
    marginTop: 3,
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  meetCountdownCol: {
    alignItems: 'flex-end',
  },
  meetBigNum: {
    fontSize: 32,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: -0.8,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  meetBigWord: {
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: 0.4,
    color: MEET_GOLD,
  },
  meetBigCaption: {
    marginTop: 2,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: MEET_GOLD,
  },

  runwayBlock: {
    marginTop: 18,
  },
  runwayTrackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  runwayTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#2B2B2F',
    justifyContent: 'center',
  },
  runwayFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accentLight,
  },
  runwayDot: {
    position: 'absolute',
    marginLeft: -4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.white,
  },
  runwayFlag: {
    marginTop: -1,
  },
  runwayLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 7,
  },
  runwayLabelText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
  },
  runwayLabelRight: {
    fontSize: 11,
    fontWeight: '700',
    color: MEET_GOLD,
  },

  extraMeetsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  extraMeetsText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },

  meetEmptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },

  // Full-Bleed Navigation List Bands
  listBand: {
    backgroundColor: BAND_BG,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 15,
    paddingHorizontal: 18,
  },
  listRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HAIRLINE,
  },
  listCopy: {
    flex: 1,
    minWidth: 0,
  },
  listTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  listSub: {
    marginTop: 2,
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  signOutLabel: {
    fontSize: 15.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  deleteLabel: {
    fontSize: 15.5,
    fontWeight: '600',
    color: colors.error,
  },
  btnDisabled: {
    opacity: 0.55,
  },
});
