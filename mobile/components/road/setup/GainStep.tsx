// "Here's what changes" (onboarding, right after "Which sounds most like you?"): each phrase the athlete picked, as
// their own message, is struck out and replaced by what changes, with two lessons from that phrase's topic on Zoe's v1
// sheet (supabase/functions/_shared/road/catalog.ts ROWS). Picked topics go first in the road's topic order (engine).

import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type TextLayoutEventData, type NativeSyntheticEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { PhraseOption } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { ChatBubble } from './ChatBubble';
import { MAX_PHRASES } from './PhrasesStep';
import { PrimaryButton, StepLayout } from './ui';

/** Keyed by topic (stable) rather than phrase text. Lesson titles must stay the sheet's titles. */
export const GAIN: Record<string, { line: string; lessons: [string, string] }> = {
  Controllables: { line: "You know what's yours to control, and you let the rest go", lessons: ["What's in your Control?", 'Letting go of Uncontrollables'] },
  Nerves: { line: 'You settle your nerves instead of fighting them', lessons: ["Nerves aren't the enemy", 'Reset Breath'] },
  'Pressure + Expectations': { line: 'You race for yourself, and the pressure gets lighter', lessons: ['What is Pressure?', 'Expectations'] },
  Routines: { line: 'The same routine every race, so race day feels familiar', lessons: ['Intro Routine', 'Making Routine Stick'] },
  'Present Moment + Focus': { line: 'One bad stretch stays one bad stretch', lessons: ['Be where your feet are', 'Refocus after Distraction'] },
  'Self-Talk': { line: 'A voice in your head that coaches you', lessons: ['Your Inner Dialogue', 'Cue Words'] },
  Resilience: { line: 'A plan for the last stretch, practiced before race day', lessons: ['Segmenting', 'Practicing for Tough Moments'] },
  Confidence: { line: 'Confidence built on proof, not on how you feel that day', lessons: ['Do you know where confidence comes from?', 'Evidence Bank'] },
  Identity: { line: 'A bad race stops being a bad day for you', lessons: ['Who are you outside of running?', 'Separating Self-Worth + Results'] },
  Visualization: { line: 'You replay the race you want to run instead', lessons: ['What are Mental Reps?', 'Imagery Increases Confidence'] },
  Goals: { line: 'A clear goal and the steps to get there', lessons: ['Intro to Goals', 'Goal Roadmap'] },
  Motivation: { line: 'Every run has a reason again', lessons: ['What is your "Why"?', 'Quality Rep vs. Going through the motions'] },
  'Student-Athlete Balance': { line: 'School, life and running fit in one week', lessons: ['Balance is Key', 'Plan out your week'] },
  Mindfulness: { line: 'A calm you can find in two breaths', lessons: ['Your go to Calm', 'Box Breathing Rep'] },
};

const START_MS = 240;
const ROW_GAP_MS = 1100;

type RowAnim = { enter: Animated.Value; strike: Animated.Value; outcome: Animated.Value; lessons: Animated.Value };

type Props = {
  /** The phrase texts picked on "Which sounds most like you?". */
  picked: string[];
  phrases: PhraseOption[];
  onContinue: () => void;
};

export function GainStep({ picked, phrases, onContinue }: Props) {
  const rows = picked.flatMap((text) => {
    const topic = phrases.find((p) => p.text === text)?.topic;
    const gain = topic ? GAIN[topic] : undefined;
    return gain ? [{ said: text, ...gain }] : [];
  });
  const rowCount = rows.length;
  const anim = useRef({
    rows: Array.from({ length: MAX_PHRASES }, (): RowAnim => ({
      enter: new Animated.Value(0),
      strike: new Animated.Value(0),
      outcome: new Animated.Value(0),
      lessons: new Animated.Value(0),
    })),
    close: new Animated.Value(0),
  }).current;

  // Per row: their message lands, gets struck out, then what changes and the lessons rise in.
  useEffect(() => {
    const ease = (v: Animated.Value, ms: number) =>
      Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    const row = (r: RowAnim) =>
      Animated.sequence([
        Animated.spring(r.enter, { toValue: 1, friction: 7, tension: 150, useNativeDriver: true }),
        Animated.delay(220),
        Animated.timing(r.strike, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ease(r.outcome, 380),
        ease(r.lessons, 300),
      ]);
    const run = Animated.sequence([
      Animated.delay(START_MS),
      Animated.stagger(ROW_GAP_MS, anim.rows.slice(0, Math.max(1, rowCount)).map(row)),
      ease(anim.close, 360),
    ]);
    run.start();
    return () => run.stop();
  }, [anim, rowCount]);

  return (
    <StepLayout title="Here's what changes" footer={<PrimaryButton label="Continue" onPress={onContinue} />}>
      <View style={styles.list}>
        {rows.map((row, i) => {
          const a = anim.rows[Math.min(i, anim.rows.length - 1)];
          return (
            <View key={row.said} style={styles.card}>
              <Animated.View
                style={{
                  opacity: a.enter.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
                  transformOrigin: ['0%', '100%', 0],
                  transform: [{ scale: a.enter.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
                }}
              >
                <Animated.View style={{ opacity: a.strike.interpolate({ inputRange: [0, 1], outputRange: [1, 0.5] }) }}>
                  <ChatBubble side="left" backdrop={colors.surface}>
                    <StruckText text={row.said} progress={a.strike} />
                  </ChatBubble>
                </Animated.View>
              </Animated.View>

              <Animated.View
                style={[
                  styles.after,
                  { opacity: a.outcome, transform: [{ translateY: a.outcome.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] },
                ]}
              >
                <Ionicons name="arrow-down" size={16} color={colors.textMuted} />
                <Text style={styles.outcome}>{row.line}</Text>
              </Animated.View>

              <Animated.View
                style={[
                  styles.lessons,
                  { opacity: a.lessons, transform: [{ translateY: a.lessons.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] },
                ]}
              >
                {row.lessons.map((title) => (
                  <View key={title} style={styles.lesson}>
                    <Ionicons name="play" size={10} color={colors.textSecondary} />
                    <Text style={styles.lessonText} numberOfLines={1}>
                      {title}
                    </Text>
                  </View>
                ))}
              </Animated.View>
            </View>
          );
        })}
      </View>
    </StepLayout>
  );
}

type LineBox = { x: number; y: number; width: number; height: number };

/** The phrase with a strike line drawn across each of its lines in turn as `progress` goes 0 → 1. */
function StruckText({ text, progress }: { text: string; progress: Animated.Value }) {
  const [lines, setLines] = useState<LineBox[]>([]);
  const onTextLayout = (e: NativeSyntheticEvent<TextLayoutEventData>) => {
    const next = e.nativeEvent.lines.map((l) => ({ x: l.x, y: l.y, width: l.width, height: l.height }));
    setLines((prev) =>
      prev.length === next.length && prev.every((p, i) => p.width === next[i].width && p.y === next[i].y) ? prev : next,
    );
  };
  const n = Math.max(1, lines.length);
  return (
    <View>
      <Text style={styles.said} onTextLayout={onTextLayout}>
        {text}
      </Text>
      {lines.map((l, i) => (
        <Animated.View
          key={i}
          pointerEvents="none"
          style={[
            styles.strike,
            {
              left: l.x,
              top: l.y + l.height / 2,
              width: l.width,
              transform: [{ scaleX: progress.interpolate({ inputRange: [i / n, (i + 1) / n], outputRange: [0, 1], extrapolate: 'clamp' }) }],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
  },
  said: { fontSize: 16, lineHeight: 21, fontWeight: '400', color: colors.white },
  strike: {
    position: 'absolute',
    height: 2,
    marginTop: -1,
    borderRadius: 1,
    backgroundColor: colors.white,
    transformOrigin: ['0%', '50%', 0],
  },
  after: { marginTop: 12, gap: 8 },
  outcome: { fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3, color: colors.white },
  lessons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  lesson: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.border,
  },
  lessonText: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  close: {
    marginTop: spacing.lg,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
