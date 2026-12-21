import { memo, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { SvgXml } from 'react-native-svg';
import marathonScene from '../../scenes/marathon';
import trackScene from '../../scenes/track';
import xcScene from '../../scenes/xc';
import type { RoadSceneAsset } from '../../scenes/types';
import type { Course } from '@/lib/road/types';
import { colors } from '@/lib/theme';

export const CARD_RADIUS = 22;

/** The clean white-card equivalent: one surface, one hairline, generous padding. */
export function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const SCENES: Record<Course, RoadSceneAsset> = { marathon: marathonScene, track: trackScene, xc: xcScene };
const THUMB = 92;
const THUMB_SCALE = 0.62;

/** A small rounded crop of the course art (not RoadScene): just the middle of the scene, scaled down. */
export const CourseThumb = memo(function CourseThumb({ course, size = THUMB }: { course: Course; size?: number }) {
  const asset = SCENES[course] ?? SCENES.marathon;
  const scale = THUMB_SCALE * (size / THUMB);
  const w = asset.width * scale;
  const h = asset.height * scale;
  return (
    <View style={[styles.thumb, { width: size, height: size, borderRadius: Math.round(size * 0.2) }]}>
      <View style={{ position: 'absolute', left: -(w - size) / 2, top: -(h - size) * 0.55 }}>
        <SvgXml xml={asset.svg} width={w} height={h} />
      </View>
    </View>
  );
});

/** Full-width crop of the course art, showing the start of the road. */
export const CourseBanner = memo(function CourseBanner({ course }: { course: Course }) {
  const [width, setWidth] = useState(0);
  const asset = SCENES[course] ?? SCENES.marathon;
  const scale = width > 0 ? width / asset.width : 1;
  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== width) setWidth(w);
  };
  return (
    <View style={styles.banner} onLayout={onLayout}>
      {width > 0 ? (
        <View style={{ marginTop: -Math.round(28 * scale) }}>
          <SvgXml xml={asset.svg} width={width} height={Math.round(asset.height * scale)} />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_RADIUS,
    padding: 20,
  },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
  },
  banner: {
    height: 128,
    overflow: 'hidden',
    backgroundColor: colors.background,
  },
});
