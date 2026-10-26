import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path } from 'react-native-svg';
import { colors } from '@/lib/theme';

/**
 * Vector rebuild of `assets/images/icon.png` on a 1024 grid with the eye
 * centred at (512, 512), split into layers so the intro can assemble it.
 */

const VB = '0 0 1024 1024';
const WHITE = '#FFFFFF';
const BLACK = '#000000';
const IRIS = '#7339E0';
const IRIS_DARK = '#4A1E9E';

/** Everything of the eye that sits under the brow is clipped to this. */
const LID_CLIP = 'M0 1024 L0 108 L97 149 L592 369 L862 297 L1024 297 L1024 1024 Z';
const BAND_CLIP = 'M0 0 L1024 0 L1024 398 L552 487 L0 351 Z';
const LID_SHADOW = 'M97 149 L592 369 L862 297 L780 340 L600 395 L330 300 Z';
const BROW = 'M97 149 L587 295 L850 300 L592 369 Z';

export const HIGHLIGHT = { cx: 630, cy: 439, r: 42 };

export type MarkLayer = 'ringLeft' | 'ringRight' | 'iris' | 'band' | 'brow' | 'pupil';

function LayerShapes({ layer }: { layer: MarkLayer }) {
  switch (layer) {
    case 'ringLeft':
    case 'ringRight':
      return (
        <>
          <Defs>
            <ClipPath id="lid">
              <Path d={LID_CLIP} />
            </ClipPath>
            <ClipPath id="half">
              <Path d={layer === 'ringLeft' ? 'M0 0 H512 V1024 H0 Z' : 'M512 0 H1024 V1024 H512 Z'} />
            </ClipPath>
          </Defs>
          <G clipPath="url(#lid)">
            <G clipPath="url(#half)">
              <Circle cx={512} cy={512} r={336} fill="none" stroke={WHITE} strokeWidth={28} />
              <Circle cx={512} cy={512} r={301} fill="none" stroke={BLACK} strokeWidth={42} />
            </G>
          </G>
        </>
      );
    case 'iris':
      return (
        <>
          <Defs>
            <ClipPath id="lid">
              <Path d={LID_CLIP} />
            </ClipPath>
          </Defs>
          <Circle cx={512} cy={512} r={281} fill={IRIS} clipPath="url(#lid)" />
        </>
      );
    case 'band':
      return (
        <>
          <Defs>
            <ClipPath id="lid">
              <Path d={LID_CLIP} />
            </ClipPath>
            <ClipPath id="band">
              <Path d={BAND_CLIP} />
            </ClipPath>
          </Defs>
          <G clipPath="url(#lid)">
            <Circle cx={512} cy={512} r={281} fill={IRIS_DARK} clipPath="url(#band)" />
          </G>
        </>
      );
    case 'brow':
      return (
        <>
          <Path d={LID_SHADOW} fill={BLACK} />
          <Path d={BROW} fill={WHITE} />
        </>
      );
    case 'pupil':
      return <Circle cx={552} cy={462} r={105} fill={BLACK} />;
  }
}

/** One layer, full-size, so stacking layers at the same frame rebuilds the mark. */
export function MarkLayerSvg({ layer, size }: { layer: MarkLayer; size: number }) {
  return (
    <Svg width={size} height={size} viewBox={VB} style={StyleSheet.absoluteFill}>
      <LayerShapes layer={layer} />
    </Svg>
  );
}

/** Pupil highlight as a plain circle so it can scale around its own centre. */
export function highlightFrame(size: number) {
  const k = size / 1024;
  const d = HIGHLIGHT.r * 2 * k;
  return {
    position: 'absolute' as const,
    left: (HIGHLIGHT.cx - HIGHLIGHT.r) * k,
    top: (HIGHLIGHT.cy - HIGHLIGHT.r) * k,
    width: d,
    height: d,
    borderRadius: d / 2,
    backgroundColor: WHITE,
  };
}

export const MARK_LAYERS: MarkLayer[] = ['ringLeft', 'ringRight', 'iris', 'band', 'pupil', 'brow'];

/** Static, fully assembled mark. */
export function RelentlessMark({ size }: { size: number }) {
  return (
    <View style={{ width: size, height: size }}>
      {MARK_LAYERS.map((l) => (
        <MarkLayerSvg key={l} layer={l} size={size} />
      ))}
      <View style={highlightFrame(size)} />
    </View>
  );
}

/** Shared lockup metrics: the intro lands on the welcome lockup, so both must lay out identically. */
export const LOCKUP_MARK_SIZE = 116;
export const LOCKUP_GAP = 22;
export const WORDMARK = 'RELENTLESS';

const styles = StyleSheet.create({
  wordRow: { flexDirection: 'row', justifyContent: 'center', paddingLeft: 6 },
  letter: {
    fontSize: 38,
    fontWeight: '900',
    color: colors.white,
    letterSpacing: 6,
  },
});

/** Wordmark rendered letter by letter; pass per-letter styles to animate it. */
export function Wordmark({ letterStyles }: { letterStyles?: object[] }) {
  return (
    <View style={styles.wordRow} accessible accessibilityRole="header" accessibilityLabel="Relentless">
      {WORDMARK.split('').map((ch, i) =>
        letterStyles ? (
          <Animated.Text key={i} style={[styles.letter, letterStyles[i]]} importantForAccessibility="no">
            {ch}
          </Animated.Text>
        ) : (
          <Text key={i} style={styles.letter} importantForAccessibility="no">
            {ch}
          </Text>
        ),
      )}
    </View>
  );
}
