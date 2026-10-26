import { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';
import type { ReferralCadence } from '@/lib/referral';
import {
  trackReferralPopupInviteTapped,
  trackReferralPopupShown,
} from '@/lib/referral-analytics';

/*
 * Copy approved 2026-10-10. PRD 10.5.9 still applies:
 *   - anchors on the teammate's first PAYMENT, never on trial completion
 *   - names the reader's own period (month or year)
 *   - never implies the sharer's next charge is already discounted
 *   - 20% is allowed while every configured point stays at or below 0.8 x list
 */
const RELENTLESS_MARK = require('../assets/images/relentless-mark.png') as number;

const OFFER = {
  kicker: 'You both get',
  offer: '20% OFF',
  body: 'When their first payment goes through.',
  detail: (cadence: ReferralCadence | null) =>
    `Your next ${cadence === 'annual' ? 'year' : 'month'}. Their first payment.`,
  primary: 'Share your code',
} as const;

const LESSON_HERO = 'Better with a teammate.';
const PACK_HERO = 'Share this lesson pack with a friend.';

export type ReferralPopupVariant = 'lesson' | 'pack';

type Props = {
  visible: boolean;
  cadence: ReferralCadence | null;
  /** Pack finish uses the same offer sheet, with pack-share hero copy. */
  variant?: ReferralPopupVariant;
  /** Name of the pack just finished. Shown under the pack hero. */
  packTitle?: string | null;
  onInvite: () => void;
  onDismiss: () => void;
};

export default function ReferralPopup({
  visible,
  cadence,
  variant = 'lesson',
  packTitle = null,
  onInvite,
  onDismiss,
}: Props) {
  const insets = useSafeAreaInsets();
  const shown = useRef(false);
  const enter = useRef(new Animated.Value(0)).current;
  const line = useRef(new Animated.Value(0)).current;
  const breath = useRef(new Animated.Value(1)).current;
  const orbit = useRef(new Animated.Value(0)).current;
  const heroLine = variant === 'pack' ? PACK_HERO : LESSON_HERO;
  const namedPack = variant === 'pack' && packTitle ? packTitle : null;

  useEffect(() => {
    if (!visible) {
      shown.current = false;
      return;
    }
    if (shown.current) return;
    shown.current = true;
    trackReferralPopupShown({
      cadence,
      variant,
      ...(namedPack ? { pack_title: namedPack } : {}),
    });
  }, [visible, cadence, variant, namedPack]);

  useEffect(() => {
    if (!visible) {
      enter.setValue(0);
      line.setValue(0);
      breath.setValue(1);
      orbit.setValue(0);
      return;
    }

    enter.setValue(0);
    line.setValue(0);
    breath.setValue(1);
    orbit.setValue(0);

    const entrance = Animated.parallel([
      Animated.spring(enter, { toValue: 1, friction: 8, tension: 68, useNativeDriver: true }),
      Animated.timing(line, { toValue: 1, duration: 420, delay: 160, useNativeDriver: true }),
    ]);
    const idle = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: 1.035,
          duration: 2400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(breath, {
          toValue: 1,
          duration: 2400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    const spin = Animated.loop(
      Animated.timing(orbit, {
        toValue: 1,
        duration: 14000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );

    entrance.start(({ finished }) => {
      if (finished) idle.start();
    });
    spin.start();

    return () => {
      entrance.stop();
      idle.stop();
      spin.stop();
    };
  }, [visible, enter, line, breath, orbit]);

  const markScale = Animated.multiply(
    enter.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }),
    breath,
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <View style={styles.screen}>
        <View style={styles.hero}>
          <Animated.View
            style={[
              styles.markWrap,
              {
                opacity: enter,
                transform: [{ scale: markScale }],
              },
            ]}
          >
            <Animated.View
              pointerEvents="none"
              style={[
                styles.orbit,
                {
                  transform: [{
                    rotate: orbit.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0deg', '360deg'],
                    }),
                  }],
                },
              ]}
            >
              <View style={styles.orbitDot} />
            </Animated.View>
            <Image source={RELENTLESS_MARK} style={styles.mark} accessibilityLabel="Relentless" />
          </Animated.View>
          <Animated.Text style={[styles.heroLine, { opacity: line }]}>
            {heroLine}
          </Animated.Text>
          {namedPack ? (
            <Animated.Text style={[styles.packTitle, { opacity: line }]} numberOfLines={2}>
              {namedPack}
            </Animated.Text>
          ) : null}
          <TouchableOpacity
            style={[styles.close, { top: insets.top + 8 }]}
            onPress={onDismiss}
            hitSlop={12}
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <View style={[styles.offer, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <Text style={styles.kicker}>{OFFER.kicker}</Text>
          <Text style={styles.offerAmount}>{OFFER.offer}</Text>
          <Text style={styles.body}>{OFFER.body}</Text>
          <Text style={styles.detail}>{OFFER.detail(cadence)}</Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => {
              trackReferralPopupInviteTapped({
                cadence,
                variant,
                ...(namedPack ? { pack_title: namedPack } : {}),
              });
              onInvite();
            }}
            activeOpacity={0.85}
          >
            <Text style={styles.primaryText}>{OFFER.primary}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  hero: {
    flex: 1.15,
    backgroundColor: '#101012',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  markWrap: {
    width: 190,
    height: 190,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbit: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
  },
  orbitDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.accentLight,
    marginTop: 2,
  },
  mark: {
    width: 150,
    height: 150,
    borderRadius: 34,
  },
  heroLine: {
    marginTop: 24,
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
    paddingHorizontal: 8,
  },
  packTitle: {
    marginTop: 10,
    color: colors.accentLight,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  close: {
    position: 'absolute',
    right: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offer: {
    paddingHorizontal: 24,
    paddingTop: 28,
  },
  kicker: {
    color: colors.accentLight,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  offerAmount: {
    color: colors.white,
    fontSize: 64,
    fontWeight: '900',
    letterSpacing: -1.5,
    marginTop: 2,
  },
  body: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 24,
    marginTop: 8,
  },
  detail: {
    color: colors.textSecondary,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 6,
    marginBottom: 22,
  },
  primaryBtn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
  },
  primaryText: {
    color: colors.white,
    fontSize: 17,
    fontWeight: '800',
  },
});
