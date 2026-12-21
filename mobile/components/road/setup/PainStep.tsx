// "Sound familiar?" (onboarding, after "When your mind drifts mid-race…"): Zoe's phrases as an iMessage thread, one
// message per race moment (the moment is the thread's timestamp). Each phrase is looked up in the server catalog by
// topic, so it always matches "Which sounds most like you?".

import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { PhraseOption } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { ChatBubble } from './ChatBubble';
import { PrimaryButton, StepLayout } from './ui';

const MOMENTS: { label: string; topic: string }[] = [
  { label: 'The night before', topic: 'Nerves' },
  { label: 'On the line', topic: 'Controllables' },
  { label: 'Mid-race', topic: 'Present Moment + Focus' },
  { label: 'The last stretch', topic: 'Resilience' },
  { label: 'After', topic: 'Visualization' },
];

const START_MS = 480;
const MESSAGE_GAP_MS = 860;

type Props = {
  phrases: PhraseOption[];
  onContinue: () => void;
};

export function PainStep({ phrases, onContinue }: Props) {
  const lines = MOMENTS.flatMap((m) => {
    const phrase = phrases.find((p) => p.topic === m.topic);
    return phrase ? [{ label: m.label, text: phrase.text }] : [];
  });
  const anim = useRef({
    stamps: MOMENTS.map(() => new Animated.Value(0)),
    bubbles: MOMENTS.map(() => new Animated.Value(0)),
    close: new Animated.Value(0),
  }).current;

  // Messages arrive one by one, once the step itself has faded in: the timestamp, then the bubble pops from its tail.
  useEffect(() => {
    const heard = anim.bubbles.map(() => false);
    const ids = anim.bubbles.map((bubble, i) =>
      bubble.addListener(({ value }) => {
        if (heard[i] || value < 0.08) return;
        heard[i] = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }),
    );
    const message = (i: number) =>
      Animated.sequence([
        Animated.timing(anim.stamps[i], { toValue: 1, duration: 240, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.delay(90),
        Animated.spring(anim.bubbles[i], { toValue: 1, friction: 7, tension: 120, useNativeDriver: true }),
      ]);
    const run = Animated.sequence([
      Animated.delay(START_MS),
      Animated.stagger(MESSAGE_GAP_MS, anim.stamps.map((_, i) => message(i))),
      Animated.delay(180),
      Animated.timing(anim.close, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    run.start();
    return () => {
      run.stop();
      ids.forEach((id, i) => anim.bubbles[i].removeListener(id));
    };
  }, [anim]);

  return (
    <StepLayout title="Sound familiar?" footer={<PrimaryButton label="Continue" onPress={onContinue} />}>
      <View style={styles.thread}>
        {lines.map((line, i) => {
          const sent = i % 2 === 1;
          const b = anim.bubbles[i];
          return (
            <View key={line.label}>
              <Animated.Text style={[styles.stamp, sent ? styles.stampRight : styles.stampLeft, { opacity: anim.stamps[i] }]}>
                {line.label}
              </Animated.Text>
              <Animated.View
                style={{
                  opacity: b.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
                  transformOrigin: sent ? ['100%', '100%', 0] : ['0%', '100%', 0],
                  transform: [
                    { translateY: b.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
                    { scale: b.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
                  ],
                }}
              >
                <ChatBubble side={sent ? 'right' : 'left'}>
                  <Text style={styles.message}>{line.text}</Text>
                </ChatBubble>
              </Animated.View>
            </View>
          );
        })}
      </View>
      <Animated.Text
        style={[
          styles.close,
          { opacity: anim.close, transform: [{ translateY: anim.close.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] },
        ]}
      >
        {"More miles won't fix these. Every one of them can be trained."}
      </Animated.Text>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  thread: { gap: 10 },
  stamp: {
    marginBottom: 6,
    paddingHorizontal: 8,
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  stampLeft: { textAlign: 'left' },
  stampRight: { textAlign: 'right' },
  message: { fontSize: 16, lineHeight: 21, fontWeight: '400', color: colors.white },
  close: {
    marginTop: spacing.lg,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
