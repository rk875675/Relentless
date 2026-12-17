import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import type { RoadDraft } from '@/lib/road/onboarding';
import type { AreaOption } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { CheckRow, CourseThumb, DotRow, IconRow, ListRow, ValueCard, Card } from './plan/PlanCards';
import { buildPlanModel, shortDate, type PlanModel } from './plan/planModel';
import { ProjectionChart } from './plan/ProjectionChart';
import { Reveal, Skeleton } from './plan/Reveal';
import type { PreviewState } from './usePreview';
import { ErrorNote, PrimaryButton, TextLinkButton, type FlowMode } from './ui';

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

export function PlanStep({ mode, draft, areas, preview, onRetryPreview, onContinue, busy, error }: Props) {
  const isOnboarding = mode === 'onboarding';
  const ready = preview.status === 'ready' ? preview.data : null;
  const today = getDeviceLocalCalendarYmd();
  const model = useMemo(() => (ready ? buildPlanModel(draft, areas, ready, today) : null), [ready, draft, areas, today]);

  const startLabel = isOnboarding ? '[Start my road]' : '[Start this road]';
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
          <PlanContent model={model} />
        ) : preview.status === 'error' ? (
          <PlanError message={preview.error} onRetry={onRetryPreview} />
        ) : (
          <PlanSkeleton />
        )}
      </ScrollView>

      <View style={styles.footer} pointerEvents="box-none">
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
          <Defs>
            <LinearGradient id="planFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.background} stopOpacity={0} />
              <Stop offset="0.4" stopColor={colors.background} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.background} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#planFade)" />
        </Svg>
        {error ? <ErrorNote message={error} /> : null}
        <PrimaryButton label={startLabel} onPress={onContinue} disabled={continueDisabled} loading={busy} />
      </View>
    </View>
  );
}

function PlanContent({ model }: { model: PlanModel }) {
  const endLabel = model.endDate ? shortDate(model.endDate) : null;
  const meetPhrase = model.meetPhrase ?? 'your meet';
  const hasChart = model.chart !== null;

  return (
    <>
      <Reveal index={0} style={styles.hero}>
        <View style={styles.eyebrowRow}>
          <Ionicons name="sparkles" size={15} color={colors.textSecondary} />
          <Text style={styles.eyebrow}>[Your road is ready]</Text>
        </View>
        <Text style={styles.headline}>
          {hasChart ? `R Score ${model.scoreStart} \u2192 ` : 'R Score '}
          <Text style={styles.headlineAccent}>{model.scoreEnd}</Text>
          {endLabel ? ` by ${endLabel}` : ''}
        </Text>
      </Reveal>

      <Reveal index={1}>
        <Card>
          <Text style={styles.chartTitle}>[Projected R Score]</Text>
          {model.chart ? (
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
          ) : null}
          <View style={styles.checks}>
            {model.raceWeekStart ? <CheckRow text={`[Your race week starts ${shortDate(model.raceWeekStart)}]`} /> : null}
            {model.minutes !== null ? <CheckRow text={`[One lesson a day, about ${model.minutes} min]`} /> : null}
            <CheckRow text={model.hasMeet ? `[Built around ${meetPhrase}]` : '[Built for your next 7 days]'} />
          </View>
        </Card>
      </Reveal>

      <Reveal index={2}>
        <ValueCard
          title="[Your road]"
          big={`${model.totalDays}`}
          bigSuffix={model.totalDays === 1 ? 'day' : 'days'}
          note={model.hasMeet ? `[to ${meetPhrase}]` : '[One lesson a day, starting today]'}
          right={<CourseThumb course={model.course} />}
        />
      </Reveal>

      {model.areaLabel || model.focus.length > 0 ? (
        <Reveal index={3}>
          <ValueCard
            title="[Your focus]"
            big={model.areaLabel ?? undefined}
            note={model.areaLabel ? '[Your hardest area]' : undefined}
          >
            {model.focus.map((f) => (
              <DotRow key={f.topic} label={f.topic} color={f.color} />
            ))}
          </ValueCard>
        </Reveal>
      ) : null}

      {model.hasMeet && model.raceWeek.length > 0 ? (
        <Reveal index={4}>
          <ValueCard
            title="[Race week]"
            big={`${model.raceWeek.length}`}
            bigSuffix={model.raceWeek.length === 1 ? 'lesson' : 'lessons'}
            note={`[Written for the days around ${meetPhrase}]`}
          >
            {model.raceWeek.map((r, i) => (
              <ListRow key={r.key} label={r.title} value={r.dateLabel} last={i === model.raceWeek.length - 1} />
            ))}
          </ValueCard>
        </Reveal>
      ) : null}

      <Reveal index={5}>
        <ValueCard
          title="[Every week]"
          note="[Key Workout Plan is on Tuesday until you pick your hard days]"
        >
          {model.weekly.map((w, i) => (
            <ListRow key={w.key} label={w.title} value={w.day} last={i === model.weekly.length - 1} />
          ))}
        </ValueCard>
      </Reveal>

      <Reveal index={6}>
        <Card>
          <Text style={styles.chartTitle}>[A plan that suits your needs]</Text>
          <View style={styles.iconRows}>
            {model.event ? <IconRow icon="walk" text={`[Built for ${model.event}]`} /> : null}
            {model.levelPhrase ? <IconRow icon="school" text={`[For ${model.levelPhrase} runners]`} /> : null}
            {model.firstTopic ? <IconRow icon="bulb" text={`[Starts with ${model.firstTopic}, your pick]`} /> : null}
            {model.hasMeet ? <IconRow icon="flag" gold text={`[Around ${meetPhrase}]`} /> : null}
          </View>
        </Card>
      </Reveal>
    </>
  );
}

/** Same layout as the loaded screen, in grey. */
function PlanSkeleton() {
  return (
    <>
      <View style={styles.hero}>
        <Skeleton style={styles.skEyebrow} />
        <Skeleton style={styles.skHeadline} />
        <Skeleton style={[styles.skHeadline, styles.skHeadlineShort]} />
      </View>
      <Card>
        <Skeleton style={styles.skTitle} />
        <Skeleton style={styles.skChart} />
        <View style={styles.checks}>
          <Skeleton style={styles.skLine} />
          <Skeleton style={styles.skLine} />
        </View>
      </Card>
      <Card>
        <Skeleton style={styles.skTitle} />
        <Skeleton style={styles.skBig} />
        <Skeleton style={styles.skLine} />
      </Card>
      <Card>
        <Skeleton style={styles.skTitle} />
        <Skeleton style={styles.skBig} />
        <Skeleton style={styles.skLine} />
      </Card>
    </>
  );
}

function PlanError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <View style={styles.hero}>
        <View style={styles.eyebrowRow}>
          <Ionicons name="sparkles" size={15} color={colors.textSecondary} />
          <Text style={styles.eyebrow}>[Your road is ready]</Text>
        </View>
      </View>
      <Card style={styles.errorCard}>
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
  scroll: { paddingHorizontal: 20, paddingTop: spacing.sm, paddingBottom: 168, gap: 14 },
  hero: { alignItems: 'center', paddingTop: spacing.md, paddingBottom: spacing.sm, gap: 10 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  eyebrow: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
  headline: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: colors.white,
    textAlign: 'center',
  },
  headlineAccent: { color: colors.accentLight },
  chartTitle: { fontSize: 19, fontWeight: '800', color: colors.white, letterSpacing: -0.2 },
  chartWrap: { marginTop: 6 },
  checks: { marginTop: 14, gap: 4 },
  iconRows: { marginTop: 10 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 44,
    paddingBottom: spacing.xl,
    paddingHorizontal: 20,
  },
  errorCard: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  skEyebrow: { width: 150, height: 16 },
  skHeadline: { width: '88%', height: 34, borderRadius: 10 },
  skHeadlineShort: { width: '60%' },
  skTitle: { width: 150, height: 20, marginBottom: 14 },
  skChart: { height: 150, borderRadius: 14 },
  skBig: { width: 120, height: 40, marginBottom: 10 },
  skLine: { width: '70%', height: 14 },
});

