import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import type { Course, Meet, RoadDay } from '@/lib/road/types';
import { colors } from '@/lib/theme';
import { RoadSceneView, getSceneGeometry } from '../../RoadScene';

/** Scene rows shown (viewBox units): just above Day 1's pin down to under the meet's label. */
const WINDOW_TOP = 108;
const WINDOW_BOTTOM_MEET = 412;
/** Without a meet the crop ends under the second upcoming lesson. */
const WINDOW_BOTTOM_NO_MEET = 340;

type Props = {
  course: Course;
  /** The preview's days: Day 1 (today) through the first meet. */
  days: RoadDay[];
  meet: Meet | null;
};

/** The athlete's own road, as Road Home will show it: Day 1, the next lessons and the meet on their course. */
export function RoadPreview({ course, days, meet }: Props) {
  const [width, setWidth] = useState(0);
  const scene = getSceneGeometry(course);
  const k = width / scene.width;
  const bottom = meet ? WINDOW_BOTTOM_MEET : WINDOW_BOTTOM_NO_MEET;
  const height = Math.round((bottom - WINDOW_TOP) * (width > 0 ? k : 0.88));
  const today = days[0];

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== width) setWidth(w);
  };

  return (
    <View style={[styles.frame, { height }]} onLayout={onLayout} pointerEvents="none">
      {width > 0 && today ? (
        <View style={{ marginTop: -Math.round(WINDOW_TOP * k) }}>
          <RoadSceneView course={course} days={days} today={today} nextMeet={meet} mode="preview" width={width} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: colors.background },
});
