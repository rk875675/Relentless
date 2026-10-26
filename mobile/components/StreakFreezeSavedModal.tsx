import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '@/lib/theme';

const FLAME = '#f59e0b';
const ICE = '#93c5fd';
const BEAT_MS = 600;
const THAW_MS = 900;

type Props = {
  visible: boolean;
  streakCount: number;
  onClose: () => void;
};

export default function StreakFreezeSavedModal({ visible, streakCount, onClose }: Props) {
  const backdrop = useRef(new Animated.Value(0)).current;
  const cardScale = useRef(new Animated.Value(0.96)).current;
  const thaw = useRef(new Animated.Value(0)).current;
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const hapticRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closing = useRef(false);

  const iceOpacity = useMemo(() => thaw.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), [thaw]);
  const flameScale = useMemo(
    () => thaw.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 1.12, 1.08] }),
    [thaw],
  );

  useLayoutEffect(() => {
    if (!visible) return;
    closing.current = false;
    backdrop.setValue(0);
    cardScale.setValue(0.96);
    thaw.setValue(0);
  }, [visible, backdrop, cardScale, thaw]);

  const stop = useCallback(() => {
    animRef.current?.stop();
    animRef.current = null;
    if (hapticRef.current) clearTimeout(hapticRef.current);
    hapticRef.current = null;
  }, []);

  useEffect(() => {
    if (!visible) stop();
    return stop;
  }, [visible, stop]);

  const start = useCallback(() => {
    stop();
    const anim = Animated.sequence([
      Animated.parallel([
        Animated.timing(backdrop, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.spring(cardScale, { toValue: 1, friction: 8, tension: 80, useNativeDriver: true }),
      ]),
      Animated.delay(BEAT_MS),
      Animated.timing(thaw, {
        toValue: 1,
        duration: THAW_MS,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animRef.current = anim;
    anim.start();
    hapticRef.current = setTimeout(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }, 180 + BEAT_MS);
  }, [backdrop, cardScale, thaw, stop]);

  const dismiss = () => {
    if (closing.current) return;
    closing.current = true;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    Animated.timing(backdrop, { toValue: 0, duration: 160, useNativeDriver: true }).start(({ finished }) => {
      if (finished) onClose();
    });
  };

  return (
    <Modal visible={visible} transparent animationType="none" onShow={start} onRequestClose={dismiss}>
      <View style={styles.overlay}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]} />
        <Animated.View style={[styles.card, { transform: [{ scale: cardScale }] }]}>
          <View style={styles.iconWrap}>
            <View style={[styles.circle, styles.circleWarm]} />
            <Animated.View style={[styles.circle, styles.circleIce, { opacity: iceOpacity }]} />
            <Animated.View style={{ transform: [{ scale: flameScale }] }}>
              <Ionicons name="flame" size={48} color={FLAME} />
              <Animated.View style={[styles.iceFlame, { opacity: iceOpacity }]}>
                <Ionicons name="flame" size={48} color={ICE} />
              </Animated.View>
            </Animated.View>
          </View>
          <Text style={styles.title}>Streak freeze</Text>
          <Text style={styles.body}>
            You missed a day. Your freeze covered it, so{' '}
            {streakCount > 0 ? (
              <Text>
                your <Text style={styles.streak}>{streakCount} day streak</Text> is still going.
              </Text>
            ) : (
              'your streak is still going.'
            )}{' '}
            You get another next week.
          </Text>
          <TouchableOpacity style={styles.btn} onPress={dismiss} activeOpacity={0.85}>
            <Text style={styles.btnText}>Let{"'"}s go</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.85)',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    width: '100%',
  },
  iconWrap: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  circle: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 1,
  },
  circleWarm: {
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    borderColor: 'rgba(245, 158, 11, 0.2)',
  },
  circleIce: {
    backgroundColor: '#1f2a36',
    borderColor: 'rgba(147, 197, 253, 0.3)',
  },
  iceFlame: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.white,
    marginBottom: spacing.sm,
  },
  body: {
    fontSize: 16,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: spacing.xl,
  },
  streak: {
    color: FLAME,
    fontWeight: '700',
  },
  btn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 48,
    alignItems: 'center',
  },
  btnText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
});
