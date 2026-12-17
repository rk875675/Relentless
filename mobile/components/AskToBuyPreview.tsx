import { useEffect, useState } from 'react';
import { Linking, Modal, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { subscribeAskToBuy } from '@/lib/ask-to-buy';
import { LEGAL_PRIVACY_POLICY_URL, LEGAL_TERMS_OF_USE_URL } from '@/lib/legal-urls';
import { colors, spacing } from '@/lib/theme';

/** iMessage will not bold a share-sheet message, so these letters are the bold ones. */
function bold(input: string): string {
  return [...input]
    .map((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      if (c >= 65 && c <= 90) return String.fromCodePoint(0x1d5d4 + (c - 65));
      if (c >= 97 && c <= 122) return String.fromCodePoint(0x1d5ee + (c - 97));
      if (c >= 48 && c <= 57) return String.fromCodePoint(0x1d7ec + (c - 48));
      return ch;
    })
    .join('');
}

const SHARE_MESSAGE = [
  `Your athlete asked to get ${bold('RELENTLESS')}.`,
  '',
  `This is mental training for sports from real mental performance coaches, including ${bold('Grant Chiasson')} (M.S., CMPC, former D1 quarterback).`,
  '',
  bold("WE'VE HELPED HUNDREDS OF ATHLETES."),
  bold('4.7 on the App Store.'),
  '',
  'D1 athletes at Penn State, Oregon, LSU, and South Carolina already train with it.',
  '',
  "It's how they'd train their mind for competition. Short sessions, built on sports psychology.",
  '',
  'https://relentlesstough.com',
  '',
  "Apple sent you a request to approve this. It's a normal Apple subscription.",
].join('\n');

export function AskToBuyScreen() {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);

  useEffect(() => subscribeAskToBuy((state) => setVisible(state === 'pending')), []);

  const dismiss = () => setVisible(false);

  if (!visible) return null;

  const sendToParent = () => {
    void Share.share({ message: SHARE_MESSAGE }).catch(() => {});
  };

  return (
    <Modal
      visible
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={dismiss}
    >
      <SafeAreaView style={styles.safe} edges={['bottom', 'left', 'right']}>
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 59) + 28 }]}>
          <TouchableOpacity
            style={styles.close}
            onPress={dismiss}
            hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={32} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>

        <View style={styles.body}>
          <Text style={styles.title}>Your parent has to say yes.</Text>
          <Text style={styles.copy}>
            Apple sent them a request. You get in when they say yes.
          </Text>
          <TouchableOpacity style={styles.send} onPress={sendToParent} accessibilityRole="button">
            <Text style={styles.sendText}>Send what Relentless is to your parent</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.legal}>
          <Text style={styles.legalText} onPress={() => Linking.openURL(LEGAL_TERMS_OF_USE_URL)}>
            Terms
          </Text>
          <Text style={styles.legalDot}> · </Text>
          <Text style={styles.legalText} onPress={() => Linking.openURL(LEGAL_PRIVACY_POLICY_URL)}>
            Privacy
          </Text>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    alignItems: 'flex-end',
    paddingHorizontal: spacing.lg,
  },
  close: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 28,
    fontWeight: '600',
    letterSpacing: -0.4,
  },
  copy: {
    marginTop: spacing.md,
    color: colors.textSecondary,
    fontSize: 17,
    lineHeight: 24,
  },
  send: {
    marginTop: spacing.xl,
    backgroundColor: colors.accent,
    borderRadius: 16,
    paddingVertical: 22,
    paddingHorizontal: spacing.lg,
  },
  sendText: {
    color: colors.white,
    fontSize: 26,
    fontWeight: '700',
    lineHeight: 32,
    textAlign: 'center',
  },
  legal: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingBottom: spacing.lg,
  },
  legalText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  legalDot: {
    color: colors.textMuted,
    fontSize: 13,
  },
});
