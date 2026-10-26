import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing } from '@/lib/theme';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';

const ICE = '#7dd3fc';

const FLAME = '#f59e0b';
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;

type Props = {
  visible: boolean;
  onClose: () => void;
  currentStreak: number;
  longestStreak: number;
  /** Lifetime lessons completed; hidden when unknown. */
  totalLessons: number | null;
  /** Local YYYY-MM-DD days with a completion in the last 7 days (from /streak). */
  recentActiveDates: string[];
  /** This week's freeze has not been used. */
  freezeAvailable: boolean;
  /** Next Monday (YYYY-MM-DD) once this week's freeze is used. */
  freezeResetsOn?: string | null;
};

function ymdOf(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function daysUntil(ymd: string): number | null {
  const today = getDeviceLocalCalendarYmd();
  const [ty, tm, td] = today.split('-').map(Number);
  const [y, m, d] = ymd.split('-').map(Number);
  if (![ty, tm, td, y, m, d].every((n) => Number.isFinite(n))) return null;
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
}

function freezeLabel(available: boolean, resetsOn: string | null | undefined): string {
  if (available) return 'Freeze ready';
  const days = resetsOn ? daysUntil(resetsOn) : null;
  if (days == null || days < 1) return 'Freeze used';
  if (days === 1) return 'Resets tomorrow';
  return `Resets in ${days} days`;
}

function lastSevenDays(): { ymd: string; letter: string; today: boolean }[] {
  const now = new Date();
  const todayYmd = getDeviceLocalCalendarYmd();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
    const ymd = ymdOf(d);
    return { ymd, letter: WEEKDAY_LETTERS[d.getDay()], today: ymd === todayYmd };
  });
}

export default function StreakSheet({
  visible,
  onClose,
  currentStreak,
  longestStreak,
  totalLessons,
  recentActiveDates,
  freezeAvailable,
  freezeResetsOn,
}: Props) {
  if (!visible) return null;
  const active = new Set(recentActiveDates);
  const days = lastSevenDays();
  const activeCount = days.filter((d) => active.has(d.ymd)).length;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close streak" />
        <View style={styles.sheet}>
          <View style={styles.hero}>
            <Ionicons name="flame" size={36} color={currentStreak > 0 ? FLAME : colors.textMuted} />
            <Text style={styles.count}>{currentStreak}</Text>
            <Text style={styles.countLabel}>day streak</Text>
          </View>

          <Text style={styles.sectionLabel}>LAST 7 DAYS</Text>
          <View style={styles.weekRow}>
            {days.map((d) => {
              const on = active.has(d.ymd);
              return (
                <View key={d.ymd} style={styles.day}>
                  <View style={[styles.dot, on && styles.dotOn, d.today && styles.dotToday]}>
                    {on ? <Ionicons name="checkmark" size={14} color="#1A1A1B" /> : null}
                  </View>
                  <Text style={[styles.letter, d.today && styles.letterToday]}>{d.letter}</Text>
                </View>
              );
            })}
          </View>
          {activeCount > 0 ? (
            <Text style={styles.weekSummary}>
              You trained {activeCount} of the last 7 days.
            </Text>
          ) : null}

          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{longestStreak}</Text>
              <Text style={styles.statLabel}>Best streak</Text>
            </View>
            {totalLessons != null ? (
              <View style={styles.stat}>
                <Text style={styles.statValue}>{totalLessons}</Text>
                <Text style={styles.statLabel}>Lessons done</Text>
              </View>
            ) : null}
            <View style={styles.stat}>
              <Ionicons
                name={freezeAvailable ? 'snow' : 'snow-outline'}
                size={22}
                color={freezeAvailable ? ICE : colors.textMuted}
                style={{ marginBottom: 2 }}
              />
              <Text style={styles.statLabel}>{freezeLabel(freezeAvailable, freezeResetsOn)}</Text>
            </View>
          </View>

          <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.85}>
            <Text style={styles.closeBtnText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 40,
  },
  hero: {
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  count: {
    fontSize: 44,
    fontWeight: '900',
    color: colors.textPrimary,
    marginTop: 4,
  },
  countLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 1.4,
    textAlign: 'center',
    marginBottom: 12,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  day: {
    alignItems: 'center',
  },
  dot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotOn: {
    backgroundColor: FLAME,
    borderColor: FLAME,
  },
  dotToday: {
    borderWidth: 2,
    borderColor: '#fbbf24',
  },
  letter: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 6,
  },
  letterToday: {
    color: colors.textPrimary,
  },
  weekSummary: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.md,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  stat: {
    alignItems: 'center',
    minWidth: 90,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  statLabel: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  closeBtn: {
    marginTop: spacing.xl,
    alignSelf: 'center',
    paddingVertical: 12,
    paddingHorizontal: 40,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  closeBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
