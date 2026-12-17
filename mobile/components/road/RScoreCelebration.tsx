import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/lib/theme';
import { RScoreRing } from './RScoreRing';

type Props = {
  /** R Score before this lesson, 0-100. The ring starts here. */
  before: number;
  /** R Score after this lesson, 0-100. The ring sweeps to here. */
  after: number;
  /** Hold before the sweep starts so the starting ring is seen first. */
  delayMs?: number;
};

const SWEEP_MS = 900;

/** Large R Score ring for the lesson-complete screen: sweeps from `before` to `after`, with a "+N" delta. */
export function RScoreCelebration({ before, after, delayMs = 0 }: Props) {
  const [shown, setShown] = useState(before);
  const shownRef = useRef(before);
  shownRef.current = shown;

  useEffect(() => {
    const from = shownRef.current;
    if (from === after) return undefined;
    let frame: ReturnType<typeof requestAnimationFrame> | null = null;
    let startMs = Date.now();
    const tick = () => {
      const t = Math.min((Date.now() - startMs) / SWEEP_MS, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(from + (after - from) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
      else frame = null;
    };
    const timer = setTimeout(() => {
      startMs = Date.now();
      frame = requestAnimationFrame(tick);
    }, delayMs);
    return () => {
      clearTimeout(timer);
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, [after, delayMs]);

  const delta = Math.round(after) - Math.round(before);
  const progress = after === before ? 1 : Math.min(1, Math.max(0, (shown - before) / (after - before)));

  return (
    <View style={styles.wrap}>
      <RScoreRing value={shown} size="large" />
      <Text style={[styles.delta, { opacity: delta > 0 ? Math.min(1, progress * 3) : 0 }]}>
        {delta > 0 ? `+${delta}` : ' '}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  delta: {
    color: colors.success,
    fontSize: 16,
    fontWeight: '700',
    marginTop: 6,
    height: 20,
  },
});
