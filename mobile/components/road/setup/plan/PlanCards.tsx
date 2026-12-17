import { memo, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SvgXml } from 'react-native-svg';
import marathonScene from '../../scenes/marathon';
import trackScene from '../../scenes/track';
import xcScene from '../../scenes/xc';
import type { RoadSceneAsset } from '../../scenes/types';
import { MEET_GOLD, topicColorHex } from '@/lib/road/colors';
import type { Course, TopicColor } from '@/lib/road/types';
import { colors } from '@/lib/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export const CARD_RADIUS = 22;

/** The clean white-card equivalent: one surface, one hairline, generous padding. */
export function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function CardTitle({ children }: { children: string }) {
  return <Text style={styles.cardTitle}>{children}</Text>;
}

/** Title, one big value, one grey explanatory line; optional rows under it. */
export function ValueCard({
  title,
  big,
  bigSuffix,
  note,
  right,
  children,
}: {
  title: string;
  big?: string;
  bigSuffix?: string;
  note?: string;
  right?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <View style={styles.valueRow}>
        <View style={styles.valueMain}>
          {big ? (
            <Text style={styles.big} numberOfLines={1} adjustsFontSizeToFit>
              {big}
              {bigSuffix ? <Text style={styles.bigSuffix}> {bigSuffix}</Text> : null}
            </Text>
          ) : null}
          {note ? <Text style={[styles.note, big ? styles.noteAfterBig : null]}>{note}</Text> : null}
        </View>
        {right}
      </View>
      {children ? <View style={styles.rows}>{children}</View> : null}
    </Card>
  );
}

export function CheckRow({ text }: { text: string }) {
  return (
    <View style={styles.checkRow}>
      <Ionicons name="checkmark-circle" size={22} color={colors.accentLight} />
      <Text style={styles.checkText}>{text}</Text>
    </View>
  );
}

/** Label on the left, value on the right, hairline between rows. */
export function ListRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.listRow, !last && styles.listRowBorder]}>
      <Text style={styles.listLabel} numberOfLines={2}>
        {label}
      </Text>
      <Text style={styles.listValue}>{value}</Text>
    </View>
  );
}

export function DotRow({ label, color }: { label: string; color: TopicColor | null }) {
  return (
    <View style={styles.dotRow}>
      <View style={[styles.dot, { backgroundColor: color ? topicColorHex(color) : colors.textSecondary }]} />
      <Text style={styles.dotText}>{label}</Text>
    </View>
  );
}

export function IconRow({ icon, text, gold }: { icon: IconName; text: string; gold?: boolean }) {
  const tint = gold ? MEET_GOLD : colors.accentLight;
  return (
    <View style={styles.iconRow}>
      <View style={[styles.iconTile, gold ? styles.iconTileGold : null]}>
        <Ionicons name={icon} size={20} color={tint} />
      </View>
      <Text style={styles.iconText}>{text}</Text>
    </View>
  );
}

const SCENES: Record<Course, RoadSceneAsset> = { marathon: marathonScene, track: trackScene, xc: xcScene };
const THUMB = 92;
const THUMB_SCALE = 0.62;

/** A small rounded crop of the course art (not RoadScene): just the middle of the scene, scaled down. */
export const CourseThumb = memo(function CourseThumb({ course }: { course: Course }) {
  const asset = SCENES[course] ?? SCENES.marathon;
  const w = asset.width * THUMB_SCALE;
  const h = asset.height * THUMB_SCALE;
  return (
    <View style={styles.thumb}>
      <View style={{ position: 'absolute', left: -(w - THUMB) / 2, top: -(h - THUMB) * 0.55 }}>
        <SvgXml xml={asset.svg} width={w} height={h} />
      </View>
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
  cardTitle: { fontSize: 19, fontWeight: '800', color: colors.white, letterSpacing: -0.2 },
  valueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginTop: 14 },
  valueMain: { flex: 1 },
  big: { fontSize: 38, fontWeight: '800', color: colors.white, letterSpacing: -0.5 },
  bigSuffix: { fontSize: 20, fontWeight: '700', color: colors.textSecondary, letterSpacing: 0 },
  note: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textSecondary },
  noteAfterBig: { marginTop: 6 },
  rows: { marginTop: 14 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  checkText: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, paddingVertical: 12 },
  listRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  listLabel: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.textPrimary },
  listValue: { fontSize: 15, fontWeight: '700', color: colors.accentLight },
  dotRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotText: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8 },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTileGold: { backgroundColor: 'rgba(212, 175, 55, 0.12)' },
  iconText: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.textPrimary },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
  },
});