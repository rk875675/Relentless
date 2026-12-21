import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '@/lib/theme';

/** iMessage dark-mode bubble colors. */
export const BUBBLE_BLUE = '#0A84FF';
export const BUBBLE_GRAY = '#3A3A3C';

type Props = {
  /** 'right' = sent (blue), 'left' = received (gray). */
  side: 'left' | 'right';
  children: ReactNode;
  /** Color behind the bubble; the tail's curl is cut with it. */
  backdrop?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * A chat bubble with the iMessage tail: a bubble-colored corner piece, then a backdrop-colored piece over it that
 * carves the curl. Only correct on a flat backdrop of `backdrop` color.
 */
export function ChatBubble({ side, children, backdrop = colors.background, style }: Props) {
  const sent = side === 'right';
  const fill = sent ? BUBBLE_BLUE : BUBBLE_GRAY;
  return (
    <View style={[styles.bubble, { backgroundColor: fill }, sent ? styles.sent : styles.received, style]}>
      <View style={[sent ? styles.tailSent : styles.tailReceived, { backgroundColor: fill }]} />
      <View style={[sent ? styles.cutSent : styles.cutReceived, { backgroundColor: backdrop }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    maxWidth: '80%',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
  },
  sent: { alignSelf: 'flex-end', marginRight: 6 },
  received: { alignSelf: 'flex-start', marginLeft: 6 },
  tailSent: { position: 'absolute', bottom: 0, right: -8, width: 20, height: 20, borderBottomLeftRadius: 15 },
  cutSent: { position: 'absolute', bottom: 0, right: -10, width: 10, height: 20, borderBottomLeftRadius: 10 },
  tailReceived: { position: 'absolute', bottom: 0, left: -7, width: 20, height: 20, borderBottomRightRadius: 15 },
  cutReceived: { position: 'absolute', bottom: 0, left: -26, width: 26, height: 20, borderBottomRightRadius: 10 },
});
