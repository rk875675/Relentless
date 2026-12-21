import { useEffect, useMemo, useRef, type ComponentProps } from 'react';
import { Animated, Easing, Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import { ONBOARDING_TESTIMONIALS, type OnboardingTestimonial } from '@/lib/onboarding-testimonials';
import { MEET_GOLD, topicColorHex } from '@/lib/road/colors';
import { dayOfMonth } from '@/lib/road/format';
import type { RoadDraft } from '@/lib/road/onboarding';
import type { AreaOption, EventGroup, Meet, RoadDay } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { CARD_RADIUS, Card } from './plan/PlanCards';
import { buildPlanModel, shortDate, type PlanModel } from './plan/planModel';
import { ProjectionChart } from './plan/ProjectionChart';
import { Reveal, Skeleton } from './plan/Reveal';
import { RoadPreview } from './plan/RoadPreview';
import { ScoreReveal } from './plan/ScoreReveal';
import type { PreviewState } from './usePreview';
import { ErrorNote, PrimaryButton, TextLinkButton, type FlowMode } from './ui';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Props = {
  mode: FlowMode;
  draft: RoadDraft;
  areas: AreaOption[];
  preview: PreviewState;
  onRetryPreview: () => void;
  /** Onboarding: "Continue" (to the paywall). Migrated/switched: "Start this road". */
  onContinue: () => void;
  busy?: boolean;
  error?: string | null;
};

/** Distance runners only (Fuad Omer runs the 400 m), led by the one closest to the athlete's event. */
const RUNNERS_TRACK = ['Svenya Stoyanoff', 'Carlos Lanzagorta', 'Niko Schultz'];
const RUNNERS_ROAD = ['Brock Kelly', 'Svenya Stoyanoff', 'Carlos Lanzagorta'];

function runnersFor(group: EventGroup | null): OnboardingTestimonial[] {
  const order = group === 'marathon_beyond' || group === 'for_the_love' ? RUNNERS_ROAD : RUNNERS_TRACK;
  return order.flatMap((name) => ONBOARDING_TESTIMONIALS.filter((t) => t.name === name));
}

function capitalize(text: string): string {
  return text.length > 0 ? text[0].toUpperCase() + text.slice(1) : text;
}

function clampScore(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

export function PlanStep({ mode, draft, areas, preview, onRetryPreview, onContinue, busy, error }: Props) {
  const isOnboarding = mode === 'onboarding';
  const ready = preview.status === 'ready' ? preview.data : null;
  const today = getDeviceLocalCalendarYmd();
  const model = useMemo(() => (ready ? buildPlanModel(draft, areas, ready, today) : null), [ready, draft, areas, today]);
  const runners = useMemo(() => (isOnboarding ? runnersFor(draft.event_group) : []), [isOnboarding, draft.event_group]);

  const startLabel = isOnboarding ? 'Start my road' : 'Start this road';
  // Onboarding never waits on the preview (the road is built after signup); a failed preview must not trap the athlete.
  const continueDisabled = busy || (!isOnboarding && preview.status === 'loading');

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {model && ready ? (
          <PlanContent model={model} runners={runners} days={ready.days} meet={ready.first_meet} />
        ) : preview.status === 'error' ? (
          <PlanError message={preview.error} onRetry={onRetryPreview} />
        ) : (
          <PlanSkeleton />
        )}
      </ScrollView>

      <View style={styles.footer} pointerEvents="box-none">
        {error ? <ErrorNote message={error} /> : null}
        <View style={styles.floatingButton}>
          <PrimaryButton label={startLabel} onPress={onContinue} disabled={continueDisabled} loading={busy} />
        </View>
      </View>
    </View>
  );
}

type ContentProps = {
  model: PlanModel;
  runners: OnboardingTestimonial[];
  days: RoadDay[];
  meet: Meet | null;
};

function PlanContent({ model, runners, days, meet }: ContentProps) {
  const endLabel = model.endDate ? shortDate(model.endDate) : null;
  const meetPhrase = model.meetPhrase ?? 'your meet';
  const gain = model.scoreEnd - model.scoreStart;
  const byLine = endLabel ? `by ${endLabel}${model.meetName ? ` \u00B7 ${model.meetName}` : ''}` : null;
  const dayWord = model.totalDays === 1 ? 'day' : 'days';
  const meetDay = model.hasMeet && model.endDate ? days.find((d) => d.date === model.endDate) ?? null : null;

  return (
    <>
      <Reveal index={0} style={styles.hero}>
        <Text style={styles.title}>{'Your road\nis ready'}</Text>
        <ScoreReveal start={model.scoreStart} end={model.scoreEnd} byLine={byLine} />
      </Reveal>

      {model.chart ? (
        <Reveal index={1} style={styles.block}>
          <Card>
            <View style={styles.cardHead}>
              <View style={styles.flex}>
                <Text style={styles.heading}>Projected R Score</Text>
                <Text style={styles.note}>With one lesson every day</Text>
              </View>
              {gain > 0 ? (
                <View style={styles.gainPill}>
                  <Ionicons name="trending-up" size={16} color={colors.white} />
                  <Text style={styles.gainText}>{`+${gain}`}</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.chartWrap}>
              <ProjectionChart
                points={model.chart.points}
                startValue={model.chart.start}
                endValue={model.chart.end}
                startLabel="Today"
                endLabel={endLabel ?? ''}
                hasMeet={model.hasMeet}
              />
            </View>
          </Card>
        </Reveal>
      ) : null}

      <Reveal index={2} style={styles.block}>
        <View style={styles.roadCard}>
          <RoadPreview course={model.course} days={days} meet={meet} />
          <View style={styles.roadBody}>
            <Text style={styles.heading}>
              {model.hasMeet ? `${model.totalDays} ${dayWord} to ${meetPhrase}` : 'Your road starts today'}
            </Text>
            <View style={styles.facts}>
              <Fact icon="play-circle-outline" text="Day 1 is today" />
              {model.minutes !== null ? <Fact icon="time-outline" text={`About ${model.minutes} min a day`} /> : null}
              {model.raceWeekStart ? <Fact icon="flag-outline" text={`Race week starts ${shortDate(model.raceWeekStart)}`} /> : null}
            </View>
          </View>
        </View>
      </Reveal>

      <Reveal index={3} style={styles.section}>
        <Text style={styles.kicker}>Built for you</Text>
        {model.event ? (
          <Text style={styles.forEvent} numberOfLines={2} adjustsFontSizeToFit>
            {model.event}
          </Text>
        ) : null}
        {model.levelPhrase || model.areaLabel ? (
          <View style={styles.forFacts}>
            {model.levelPhrase ? (
              <View style={styles.forFact}>
                <Text style={styles.forFactLabel}>Level</Text>
                <Text style={styles.forFactValue}>{`${capitalize(model.levelPhrase)} runner`}</Text>
              </View>
            ) : null}
            {model.areaLabel ? (
              <View style={styles.forFact}>
                <Text style={styles.forFactLabel}>Hardest area</Text>
                <Text style={styles.forFactValue}>{model.areaLabel}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {model.focus.length > 0 ? (
          <View style={styles.lanes}>
            <View style={styles.guessHead}>
              <Text style={styles.guessHeadText}>Now</Text>
              <Text style={styles.guessHeadText}>Prediction</Text>
            </View>
            {model.focus.map((f, i) => (
              <FocusGuess
                key={f.topic}
                topic={f.topic}
                color={f.tint}
                now={f.now}
                prediction={f.prediction}
                delay={i * 80}
              />
            ))}
          </View>
        ) : null}
      </Reveal>

      {model.hasMeet && model.raceWeek.length > 0 ? (
        <Reveal index={4} style={styles.section}>
          <Text style={styles.heading}>Race week, covered</Text>
          <Text style={styles.sectionLead}>{`Written for the days around ${meetPhrase}`}</Text>
          <View style={styles.timeline}>
            {model.raceWeek.map((r) => (
              <TimelineRow key={r.key} date={r.dateLabel} title={r.title} />
            ))}
            {model.endDate ? (
              <TimelineRow
                date={meetDay ? `${meetDay.weekday}, ${shortDate(model.endDate)}` : shortDate(model.endDate)}
                title={model.meetName ?? capitalize(meetPhrase)}
                meet
                last
              />
            ) : null}
          </View>
        </Reveal>
      ) : null}

      <Reveal index={5} style={styles.section}>
        <Text style={styles.heading}>Every week</Text>
        <View style={styles.weekStrip}>
          {days.slice(0, 4).map((day, i) => {
            const today = i === 0;
            return (
              <View key={day.date || String(i)} style={styles.weekCell}>
                <View style={[styles.weekDay, today ? styles.weekDayToday : styles.weekDayRest]}>
                  <Text style={[styles.weekLabel, today ? styles.weekOnAccent : null]}>{day.weekday}</Text>
                  <Text style={[styles.weekNum, today ? styles.weekOnAccent : null]}>{dayOfMonth(day.date) ?? ''}</Text>
                  <View style={styles.weekMark}>
                    <View style={[styles.weekDot, today ? styles.weekDotToday : null]} />
                  </View>
                </View>
              </View>
            );
          })}
        </View>
        <Text style={styles.weekNote}>A new lesson every day</Text>
      </Reveal>

      {model.coming.length > 0 ? (
        <Reveal index={6} style={styles.section}>
          <Text style={styles.heading}>Coming up</Text>
          <View style={styles.coming}>
            {model.coming.map((lesson, i) => {
              const tint = lesson.color ? topicColorHex(lesson.color) : colors.accentLight;
              return (
                <View key={lesson.key} style={styles.comingRow}>
                  <Text style={styles.comingWhen}>{lesson.when}</Text>
                  <View style={[styles.comingTick, { backgroundColor: tint }]} />
                  <View style={styles.flex}>
                    <Text style={styles.comingTitle}>{lesson.title}</Text>
                    <Text style={styles.comingTopic}>{lesson.topic}</Text>
                  </View>
                  {i < model.coming.length - 1 ? <View style={styles.comingRule} /> : null}
                </View>
              );
            })}
          </View>
        </Reveal>
      ) : null}

      {runners.length > 0 ? (
        <Reveal index={7} style={styles.section}>
          <Text style={styles.heading}>From runners who race like you</Text>
          {runners.map((t, i) => (
            <View key={t.name} style={[styles.runner, i > 0 && styles.runnerBorder]}>
              <Text style={styles.runnerQuote}>{`\u201C${t.quote}\u201D`}</Text>
              <View style={styles.runnerFoot}>
                <Image source={t.avatar} style={styles.runnerAvatar} resizeMode="cover" />
                <View style={styles.flex}>
                  <Text style={styles.runnerName}>{t.name}</Text>
                  <Text style={styles.runnerDetail}>{t.detail}</Text>
                </View>
              </View>
            </View>
          ))}
        </Reveal>
      ) : null}
    </>
  );
}

/** A focus topic: today's R Score as the guess, the projected R Score as the prediction. */
function FocusGuess({
  topic,
  color,
  now,
  prediction,
  delay,
}: {
  topic: string;
  color: string;
  now: number;
  prediction: number;
  delay: number;
}) {
  const start = clampScore(now);
  const end = Math.max(start, clampScore(prediction));
  const fill = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.timing(fill, {
      toValue: 1,
      duration: 700,
      delay: 200 + delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [fill, delay]);

  return (
    <View style={styles.guess}>
      <View style={styles.guessTop}>
        <Text style={styles.guessTopic} numberOfLines={1}>
          {topic}
        </Text>
        <Text style={styles.guessNums}>{`${Math.round(start)}  →  ${Math.round(end)}`}</Text>
      </View>
      <View style={styles.guessTrack}>
        <Animated.View
          style={[
            styles.guessPred,
            { width: `${end}%`, backgroundColor: color, transform: [{ scaleX: fill }], transformOrigin: ['0%', '50%', 0] },
          ]}
        />
        <Animated.View
          style={[
            styles.guessNow,
            { width: `${start}%`, backgroundColor: color, transform: [{ scaleX: fill }], transformOrigin: ['0%', '50%', 0] },
          ]}
        />
      </View>
    </View>
  );
}

function Fact({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.fact}>
      <Ionicons name={icon} size={18} color={colors.textSecondary} />
      <Text style={styles.factText}>{text}</Text>
    </View>
  );
}

function TimelineRow({ date, title, meet, last }: { date: string; title: string; meet?: boolean; last?: boolean }) {
  return (
    <View style={styles.tlRow}>
      <View style={styles.tlRail}>
        {meet ? (
          <View style={styles.tlFlag}>
            <Ionicons name="flag" size={12} color={MEET_GOLD} />
          </View>
        ) : (
          <View style={styles.tlDot} />
        )}
        {last ? null : <View style={styles.tlLine} />}
      </View>
      <View style={[styles.tlBody, last ? null : styles.tlBodyGap]}>
        <Text style={styles.tlDate}>{date}</Text>
        <Text style={styles.tlTitle}>{title}</Text>
      </View>
    </View>
  );
}

/** Same layout as the loaded screen, in grey. */
function PlanSkeleton() {
  return (
    <>
      <View style={styles.hero}>
        <Skeleton style={styles.skTitle} />
        <Skeleton style={[styles.skTitle, styles.skTitleShort]} />
        <View style={styles.skScore}>
          <Skeleton style={styles.skRing} />
          <View style={styles.flex}>
            <Skeleton style={styles.skLine} />
            <Skeleton style={[styles.skLine, styles.skLineShort]} />
          </View>
        </View>
      </View>
      <Card style={styles.block}>
        <Skeleton style={styles.skHeading} />
        <Skeleton style={styles.skChart} />
      </Card>
      <Skeleton style={[styles.block, styles.skRoad]} />
    </>
  );
}

function PlanError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <View style={styles.hero}>
        <Text style={styles.title}>{'Your road\nis ready'}</Text>
      </View>
      <Card style={[styles.block, styles.errorCard]}>
        <Ionicons name="cloud-offline-outline" size={30} color={colors.textSecondary} />
        <ErrorNote message={message} />
        <TextLinkButton label="Try again" onPress={onRetry} />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: 176 },
  hero: { paddingTop: spacing.md, paddingBottom: spacing.sm, gap: 26 },
  title: { fontSize: 48, lineHeight: 52, fontWeight: '900', letterSpacing: -1.4, color: colors.white },
  block: { marginTop: 22 },
  section: { marginTop: 36 },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.3, color: colors.white },
  note: { marginTop: 3, fontSize: 14, lineHeight: 19, fontWeight: '500', color: colors.textSecondary },
  sectionLead: { marginTop: 4, fontSize: 15, lineHeight: 21, fontWeight: '500', color: colors.textSecondary },
  sectionNote: { marginTop: 14, fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textSecondary },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  gainPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.accent,
  },
  gainText: { fontSize: 16, fontWeight: '800', color: colors.white, fontVariant: ['tabular-nums'] },
  chartWrap: { marginTop: 8 },
  roadCard: {
    borderRadius: CARD_RADIUS,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  roadBody: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 18 },
  facts: { marginTop: 12, gap: 10 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  factText: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  kicker: { fontSize: 13, lineHeight: 18, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.textSecondary },
  forEvent: { marginTop: 6, fontSize: 36, lineHeight: 40, fontWeight: '800', letterSpacing: -0.8, color: colors.white },
  forFacts: { flexDirection: 'row', gap: 28, marginTop: 16 },
  forFact: { flex: 1 },
  forFactLabel: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: colors.textSecondary },
  forFactValue: { marginTop: 4, fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.white },
  lanes: { marginTop: 20, gap: 14 },
  guessHead: { flexDirection: 'row', justifyContent: 'space-between' },
  guessHeadText: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: colors.textSecondary },
  guess: { gap: 8 },
  guessTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  guessTopic: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.white },
  guessNums: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  guessTrack: { height: 10, borderRadius: 5, backgroundColor: colors.surfaceLight, overflow: 'hidden' },
  guessPred: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 5, opacity: 0.35 },
  guessNow: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 5 },
  weekStrip: { flexDirection: 'row', gap: 3, height: 62, marginTop: 16 },
  weekCell: { flex: 1 },
  weekDay: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 7,
    borderRadius: 14,
  },
  weekDayRest: { backgroundColor: colors.surface },
  weekDayToday: { backgroundColor: colors.accent },
  weekLabel: { fontSize: 11, lineHeight: 14, fontWeight: '500', color: colors.textSecondary },
  weekNum: {
    marginTop: 2,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '700',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  weekOnAccent: { color: colors.white },
  weekMark: { height: 10, marginTop: 2, alignItems: 'center', justifyContent: 'center' },
  weekDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.accentLight },
  weekDotToday: { backgroundColor: colors.white },
  weekNote: { marginTop: 12, fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
  changes: { marginTop: 16, gap: 18 },
  change: { gap: 4 },
  changePhrase: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.textSecondary },
  changeLine: { fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3, color: colors.white },
  coming: { marginTop: 8 },
  comingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, position: 'relative' },
  comingWhen: { width: 52, fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.textSecondary },
  comingTick: { width: 4, height: 28, borderRadius: 2 },
  comingTitle: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.white },
  comingTopic: { marginTop: 2, fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.textSecondary },
  comingRule: { position: 'absolute', left: 68, right: 0, bottom: 0, height: 1, backgroundColor: colors.border },
  timeline: { marginTop: 16 },
  tlRow: { flexDirection: 'row', gap: 14 },
  tlRail: { width: 24, alignItems: 'center' },
  tlDot: { width: 12, height: 12, borderRadius: 6, marginTop: 4, borderWidth: 2.5, borderColor: colors.accentLight, backgroundColor: colors.background },
  tlFlag: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: MEET_GOLD,
    backgroundColor: 'rgba(212, 175, 55, 0.12)',
  },
  tlLine: { flex: 1, width: 2, marginTop: 4, borderRadius: 1, backgroundColor: colors.border },
  tlBody: { flex: 1 },
  tlBodyGap: { paddingBottom: 20 },
  tlDate: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.textSecondary },
  tlTitle: { marginTop: 2, fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.white },
  runner: { paddingVertical: 16 },
  runnerBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  runnerQuote: { fontSize: 16, lineHeight: 23, fontWeight: '500', color: colors.textPrimary },
  runnerFoot: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  runnerAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceLight },
  runnerName: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  runnerDetail: { marginTop: 2, fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 12,
    paddingBottom: spacing.xl,
    paddingHorizontal: 20,
  },
  floatingButton: {
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
  },
  errorCard: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  skTitle: { width: '72%', height: 46, borderRadius: 12 },
  skTitleShort: { width: '52%', marginTop: -16 },
  skScore: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  skRing: { width: 104, height: 104, borderRadius: 52 },
  skLine: { width: '80%', height: 22, borderRadius: 8 },
  skLineShort: { width: '55%', marginTop: 10, height: 16 },
  skHeading: { width: 170, height: 22, marginBottom: 14 },
  skChart: { height: 176, borderRadius: 14 },
  skRoad: { height: 300, borderRadius: CARD_RADIUS },
});
