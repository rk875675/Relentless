import { colors } from '../theme';
import type { TopicColor } from './types';

/** Topic dot colors (docs/PRD_zoe_road.md section 5). Small dots only. */
export const TOPIC_COLORS: Record<TopicColor, string> = {
  blue: '#60A5FA',
  coral: '#E8836B',
  cream: '#F0E8D0',
  green: '#4ADE80',
  gold: '#D4AF37',
  grey: colors.textSecondary,
};

/** Gold is reserved for meets (and race-day Core topic dots). */
export const MEET_GOLD = TOPIC_COLORS.gold;

export function topicColorHex(color: TopicColor): string {
  return TOPIC_COLORS[color] ?? colors.textSecondary;
}

/** Streak flame, same value Home uses. */
export const STREAK_FLAME = '#f59e0b';

/** Today card border; same value as Home's workout card. */
export const ROAD_HERO_BORDER = 'rgba(167, 139, 250, 0.4)';

