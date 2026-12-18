// "Personalizing your road": four rows fill one after another, then the flow moves on by itself.
// Layout and feel follow the Bytepal "Personalizing your plan" screens; colors, type and spacing are the app's own.
// Onboarding only: while row k is at 50% the fill pauses and ONE R Score question from the server catalog
// pops up (rounded card + speech-bubble tail over a dimmed backdrop). Answering records it and resumes the fill.
// Only rows 2 and 4 have a pop-up (the flow passes null for rows 1 and 3), so a calm row sits between them.
// Migrated / switched modes pass no questions, so nothing pauses.
// Fixed screen (no scroll): title, four rows, trust line close under the last row, Relentless mark anchoring the bottom.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, LayoutAnimation, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { RelentlessMark } from '@/components/brand/RelentlessMark';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import { diffDays } from '@/lib/road/format';
import type { RoadDraft } from '@/lib/road/onboarding';
import type { EvalQuestion, Level } from '@/lib/road/types';
import { ONBOARDING_TRUST_HEADLINE } from '@/lib/onboarding-testimonials';
import { colors, spacing } from '@/lib/theme';
import { formatMeetDate } from './MeetFormSheet';

const ROW_LABELS = [
  'Reading your answers',
  'Mapping your meets',
  "Choosing Zoe's lessons",
  'Building your road',
] as const;

const LEVEL_LABEL: Record<Level, string> = {
  high_school: 'High school',
  college: 'College',
  adult: 'Adult',
};

const ROW_COUNT = ROW_LABELS.length;
/** Where a row pauses for its question. */
const PAUSE_AT = 0.5;
/** One row, start to finish, without a question (ms). With a question it is two halves of this. */
const ROW_MS = 1400;
const SETTLE_MS = 200;

// Fixed vertical rhythm (pt). The rows block reserves room for the one expanded row so nothing below it jumps.
const ROW_HEAD_H = 24;
const ROW_GAP = 28;
const EXPANDED_EXTRA = 48; // bar margin 10 + bar 8 + detail margin 8 + detail line 22
const ROWS_MIN_H = ROW_COUNT * ROW_HEAD_H + (ROW_COUNT - 1) * ROW_GAP + EXPANDED_EXTRA;
const TRUST_GAP = 36;
const MARK_MAX = 150;
const MARK_MIN = 64;

type Props = {
  draft: RoadDraft;
  /** One entry per row (index 0..3): the R Score question that pops up on that row, or null for none. */
  questions: (EvalQuestion | null)[];
  /** Reuse of the approved onboarding trust line (unlocked-potential). Onboarding only. */
  showTrust: boolean;
  onAnswer: (key: string, value: number) => void;
  /** Called once, when all four rows have finished. */
  onDone: () => void;
};

function buildDetails(draft: RoadDraft): string[] {
  const today = getDeviceLocalCalendarYmd();
  const sorted = [...draft.meets].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const first = sorted.find((m) => m.date >= today) ?? null;

  const read = [draft.event, draft.level ? LEVEL_LABEL[draft.level] : null].filter(Boolean).join(' · ');

  let meet = 'No meets yet';
  if (first) {
    const name = first.name ?? (first.kind === 'time_trial' ? 'Time trial' : 'Meet');
    meet = `${name} · ${formatMeetDate(first.date)}`;
  }

  const topics = Array.from(new Set([...draft.struggles, ...draft.weak_topics]));
  const lessons = topics.length > 0 ? topics.join(', ') : 'Your topics';

  let build = 'Your first week';
  if (first) {
    const days = diffDays(today, first.date);
    if (days !== null && days > 0) build = `${days} ${days === 1 ? 'day' : 'days'} to your first meet`;
  }

  return [read || 'Your answers', meet, lessons, build];
}

function animateTo(value: Animated.Value, toValue: number, duration: number, easing: (t: number) => number) {
  return new Promise<boolean>((resolve) => {
    Animated.timing(value, { toValue, duration, easing, useNativeDriver: false }).start(({ finished }) => resolve(finished));
  });
}

function Percent({ value }: { value: Animated.Value }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const id = value.addListener(({ value: v }) => setPct(Math.round(v * 100)));
    return () => value.removeListener(id);
  }, [value]);
  return <Text style={styles.percent}>{`${pct}%`}</Text>;
}

export function PersonalizingStep({ draft, questions, showTrust, onAnswer, onDone }: Props) {
  const details = useMemo(() => buildDetails(draft), [draft]);
  const [active, setActive] = useState(0);
  const [popup, setPopup] = useState<EvalQuestion | null>(null);

  const progress = useRef(Array.from({ length: ROW_COUNT }, () => new Animated.Value(0))).current;
  const emphasis = useRef(Array.from({ length: ROW_COUNT }, () => new Animated.Value(0))).current;
  const reveal = useRef(Array.from({ length: ROW_COUNT }, () => new Animated.Value(0))).current;
  const checks = useRef(Array.from({ length: ROW_COUNT }, () => new Animated.Value(0))).current;
  const markFade = useRef(new Animated.Value(0)).current;
  const [bottomH, setBottomH] = useState(0);
  const markSize = Math.min(MARK_MAX, Math.floor(bottomH - spacing.lg - spacing.md));

  const askRef = useRef<((value: number) => void) | null>(null);
  const latest = useRef({ onAnswer, onDone, questions, answered: draft.eval });
  latest.current = { onAnswer, onDone, questions, answered: latest.current.answered };

  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        timers.push(setTimeout(resolve, ms));
      });
    const ask = (question: EvalQuestion) =>
      new Promise<number>((resolve) => {
        askRef.current = resolve;
        setPopup(question);
      });

    const run = async () => {
      progress.forEach((v) => v.setValue(0));
      Animated.stagger(
        90,
        emphasis.map((v) => Animated.timing(v, { toValue: 1, duration: 320, useNativeDriver: true })),
      ).start();
      Animated.timing(markFade, { toValue: 1, duration: 700, delay: 250, useNativeDriver: true }).start();
      await sleep(550);

      for (let k = 0; k < ROW_COUNT; k++) {
        if (cancelled) return;
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setActive(k);
        Animated.timing(reveal[k]!, { toValue: 1, duration: 260, useNativeDriver: true }).start();

        const question = latest.current.questions[k];
        const needsAnswer = !!question && latest.current.answered[question.key] === undefined;
        if (needsAnswer) {
          if (!(await animateTo(progress[k]!, PAUSE_AT, ROW_MS / 2, Easing.out(Easing.quad)))) return;
          const value = await ask(question);
          if (cancelled) return;
          latest.current.onAnswer(question.key, value);
          await sleep(120);
          if (cancelled) return;
          if (!(await animateTo(progress[k]!, 1, ROW_MS / 2, Easing.in(Easing.quad)))) return;
        } else if (!(await animateTo(progress[k]!, 1, ROW_MS, Easing.inOut(Easing.cubic)))) {
          return;
        }
        if (cancelled) return;

        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setActive(k + 1);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        Animated.spring(checks[k]!, { toValue: 1, friction: 6, tension: 140, useNativeDriver: true }).start();
        await sleep(SETTLE_MS);
      }

      await sleep(450);
      if (!cancelled) latest.current.onDone();
    };
    void run();

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      progress.forEach((v) => v.stopAnimation());
    };
  }, [emphasis, reveal, checks, progress, markFade]);

  const onSelect = (value: number) => {
    setPopup(null);
    askRef.current?.(value);
    askRef.current = null;
  };

  return (
    <View style={styles.inner}>
      <Text style={styles.title}>{'Personalizing\nyour road'}</Text>

      <View style={styles.rows}>
        {ROW_LABELS.map((label, i) => {
          const done = i < active;
          const current = i === active;
          const notStarted = i > active;
          const checkScale = checks[i]!.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
          return (
            <Animated.View key={label} style={{ opacity: emphasis[i]! }}>
              <View style={styles.rowHead}>
                <Text style={[styles.label, notStarted && styles.labelMuted]}>{label}</Text>
                {done ? (
                  <Animated.View style={[styles.check, { opacity: checks[i]!, transform: [{ scale: checkScale }] }]}>
                    <Ionicons name="checkmark" size={12} color={colors.white} />
                  </Animated.View>
                ) : current ? (
                  <Percent value={progress[i]!} />
                ) : null}
              </View>
              {current ? (
                <Animated.View style={{ opacity: reveal[i]! }}>
                  <View style={styles.track}>
                    <Animated.View
                      style={[
                        styles.fill,
                        { width: progress[i]!.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
                      ]}
                    />
                  </View>
                  <Text style={styles.detail} numberOfLines={1}>
                    {details[i]}
                  </Text>
                </Animated.View>
              ) : null}
            </Animated.View>
          );
        })}
      </View>

      {showTrust ? (
        <View style={styles.trust}>
          <Text style={styles.trustHeadline}>{ONBOARDING_TRUST_HEADLINE}</Text>
          <View style={styles.stars}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Ionicons key={n} name="star" size={18} color="#f59e0b" />
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.bottom} onLayout={(e) => setBottomH(e.nativeEvent.layout.height)}>
        {markSize >= MARK_MIN ? (
          <Animated.View
            style={{ opacity: markFade }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <RelentlessMark size={markSize} />
          </Animated.View>
        ) : null}
      </View>

      {popup ? (
        <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => {}}>
          <PopupCard key={popup.key} question={popup} onSelect={onSelect} />
        </Modal>
      ) : null}
    </View>
  );
}

function PopupCard({ question, onSelect }: { question: EvalQuestion; onSelect: (value: number) => void }) {
  const backdrop = useRef(new Animated.Value(0)).current;
  const card = useRef(new Animated.Value(0)).current;
  const pickedRef = useRef(false);

  useEffect(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.parallel([
      Animated.timing(backdrop, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.spring(card, { toValue: 1, friction: 8, tension: 70, useNativeDriver: true }),
    ]).start();
  }, [backdrop, card]);

  const pick = (value: number) => {
    if (pickedRef.current) return;
    pickedRef.current = true;
    Haptics.selectionAsync();
    Animated.parallel([
      Animated.timing(backdrop, { toValue: 0, duration: 180, useNativeDriver: true }),
      Animated.timing(card, { toValue: 0, duration: 160, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => onSelect(value));
  };

  return (
    <View style={styles.popupRoot}>
      <Animated.View style={[styles.backdrop, { opacity: backdrop }]} />
      <Animated.View
        style={[
          styles.popupWrap,
          {
            opacity: card,
            transform: [
              { translateY: card.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
              { scale: card.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
            ],
          },
        ]}
      >
        <View style={styles.popup}>
          <Text style={styles.popupTitle}>{question.text}</Text>
          <View style={styles.popupOptions}>
            {question.options.map((opt) => (
              <TouchableOpacity
                key={`${question.key}:${opt.value}`}
                style={styles.popupOption}
                onPress={() => pick(opt.value)}
                accessibilityRole="button"
              >
                <Text style={styles.popupOptionText}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <View style={styles.tail} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  inner: { flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
  title: {
    fontSize: 39,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 42,
    letterSpacing: -0.6,
    textAlign: 'center',
    marginBottom: 40,
  },
  rows: { gap: ROW_GAP, minHeight: ROWS_MIN_H },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: ROW_HEAD_H },
  label: { flex: 1, fontSize: 17, fontWeight: '600', color: colors.textPrimary, lineHeight: ROW_HEAD_H },
  labelMuted: { color: colors.textMuted },
  percent: { fontSize: 17, fontWeight: '700', color: colors.accentLight, marginLeft: spacing.md },
  check: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.md,
  },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.border,
    overflow: 'hidden',
    marginTop: 10,
  },
  fill: { height: '100%', borderRadius: 4, backgroundColor: colors.accent },
  detail: { marginTop: 8, fontSize: 15, lineHeight: 22, fontWeight: '500', color: colors.textSecondary },

  trust: { alignItems: 'center', marginTop: TRUST_GAP },
  bottom: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: spacing.lg, overflow: 'hidden' },
  trustHeadline: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.white,
    textAlign: 'center',
    letterSpacing: 0.2,
    marginBottom: spacing.sm,
  },
  stars: { flexDirection: 'row', gap: 4 },

  popupRoot: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: spacing.lg, paddingBottom: spacing.xl * 2 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.65)' },
  popupWrap: { alignItems: 'center' },
  popup: {
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  popupTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.white,
    lineHeight: 28,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  popupOptions: { gap: 10 },
  popupOption: {
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 15,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  popupOptionText: { fontSize: 16, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  // Speech-bubble tail: a rotated square tucked under the card's bottom edge.
  tail: {
    width: 18,
    height: 18,
    marginTop: -10,
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    transform: [{ rotate: '45deg' }],
  },
});
