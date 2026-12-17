import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/lib/theme';
import type { PreviewState } from './usePreview';
import { RoadPath } from '../RoadPath';
import { ErrorNote, PrimaryButton, TextLinkButton } from './ui';

type Phase = 'idle' | 'zooming' | 'first_meet' | 'calibrating' | 'returning' | 'done';

const START_DELAY_MS = 450;
const FIRST_MEET_MS = 1300;
const CALIBRATING_MS = 1400;
const RETURN_MS = 1200;

type Props = {
  preview: PreviewState;
  onRetry: () => void;
  onContinue: () => void;
};

/** The road zooms down to the first meet, calibrates, then scrolls back to Day 1. */
export function ZoomStep({ preview, onRetry, onContinue }: Props) {
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [viewH, setViewH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const sizeRef = useRef({ viewH: 0, contentH: 0, dayCount: 0 });

  const ready = preview.status === 'ready';
  const measured = viewH > 0 && contentH > 0;

  useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      scrollRef.current?.scrollTo({ y: value, animated: false });
    });
    return () => scrollY.removeListener(id);
  }, [scrollY]);

  sizeRef.current = { viewH, contentH, dayCount: ready ? preview.data.days.length : 0 };

  useEffect(() => {
    if (!ready || !measured) return;

    const { viewH: vh, contentH: ch, dayCount } = sizeRef.current;
    const maxScroll = Math.max(0, ch - vh);
    const zoomMs = Math.min(3000, Math.max(1500, 900 + dayCount * 30));
    const timers: ReturnType<typeof setTimeout>[] = [];
    let cancelled = false;

    const later = (ms: number, fn: () => void) => {
      timers.push(
        setTimeout(() => {
          if (!cancelled) fn();
        }, ms),
      );
    };

    scrollY.setValue(0);
    later(START_DELAY_MS, () => {
      setPhase('zooming');
      Animated.timing(scrollY, {
        toValue: maxScroll,
        duration: zoomMs,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (!finished || cancelled) return;
        setPhase('first_meet');
        later(FIRST_MEET_MS, () => {
          setPhase('calibrating');
          later(CALIBRATING_MS, () => {
            setPhase('returning');
            Animated.timing(scrollY, {
              toValue: 0,
              duration: RETURN_MS,
              easing: Easing.inOut(Easing.cubic),
              useNativeDriver: false,
            }).start(({ finished: backDone }) => {
              if (backDone && !cancelled) setPhase('done');
            });
          });
        });
      });
    });

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      scrollY.stopAnimation();
    };
  }, [ready, measured, scrollY]);

  const onLayout = useCallback((h: number) => setViewH(h), []);

  const overlayText =
    phase === 'first_meet' ? '[This is your first meet]' : phase === 'calibrating' ? '[Calibrating your road…]' : null;

  return (
    <View style={styles.root}>
      <View style={styles.card} onLayout={(e) => onLayout(e.nativeEvent.layout.height)}>
        {preview.status === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accentLight} />
          </View>
        ) : preview.status === 'error' ? (
          <View style={styles.center}>
            <ErrorNote message={preview.error} />
            <TextLinkButton label="Try again" onPress={onRetry} />
          </View>
        ) : (
          <>
            <ScrollView
              ref={scrollRef}
              scrollEnabled={phase === 'done'}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.pathPad}
              onContentSizeChange={(_w, h) => setContentH(h)}
            >
              <RoadPath days={preview.data.days} compact />
            </ScrollView>
            {overlayText ? (
              <View style={styles.overlay} pointerEvents="none">
                <View style={styles.pill}>
                  {phase === 'calibrating' ? <ActivityIndicator size="small" color={colors.accentLight} /> : null}
                  <Text style={styles.pillText}>{overlayText}</Text>
                </View>
              </View>
            ) : null}
          </>
        )}
      </View>
      <View style={styles.footer}>
        <PrimaryButton
          label="Continue"
          onPress={onContinue}
          disabled={preview.status === 'loading' || (preview.status === 'ready' && phase !== 'done')}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: spacing.xl },
  card: {
    flex: 1,
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    overflow: 'hidden',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  pathPad: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(26,26,27,0.55)',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  pillText: { fontSize: 17, fontWeight: '800', color: colors.white, textAlign: 'center' },
  footer: { paddingBottom: spacing.xl, paddingTop: spacing.md },
});
