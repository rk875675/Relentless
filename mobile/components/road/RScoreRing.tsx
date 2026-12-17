import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { colors } from '@/lib/theme';

type Props = {
  /** R Score, 0-100. The ring fills value / 100. */
  value: number;
  size?: 'small' | 'large';
};

const SIZES = {
  small: { box: 32, stroke: 3, font: 12 },
  large: { box: 120, stroke: 8, font: 36 },
} as const;

/** One ring for the R Score. Same look as ProgressRing (track + rounded arc starting at 12 o'clock). */
export function RScoreRing({ value, size = 'small' }: Props) {
  const { box, stroke, font } = SIZES[size];
  const pct = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const radius = (box - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <View
      style={{ width: box, height: box }}
      accessibilityRole="text"
      accessibilityLabel={`R Score ${Math.round(pct)}`}
    >
      <Svg width={box} height={box}>
        <Circle
          cx={box / 2}
          cy={box / 2}
          r={radius}
          stroke={colors.ringTrack}
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={box / 2}
          cy={box / 2}
          r={radius}
          stroke={colors.accentLight}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${circumference}`}
          strokeDashoffset={circumference * (1 - pct / 100)}
          strokeLinecap="round"
          transform={`rotate(-90 ${box / 2} ${box / 2})`}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Text style={[styles.value, { fontSize: font }]}>{Math.round(pct)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  value: {
    color: colors.textPrimary,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
