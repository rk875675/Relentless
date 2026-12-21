import { useCallback, useRef } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';

const SURFACE_SOFT = '#232325';
const HAIRLINE = 'rgba(255, 255, 255, 0.08)';

type IconName = keyof typeof Ionicons.glyphMap;

export type ProfileSettingsSheetProps = {
  visible: boolean;
  onClose: () => void;
  hasRoad: boolean;
  nameValue: string;
  onEditName: () => void;
  sportValue: string;
  onEditSport: () => void;
  competitionValue: string;
  onEditCompetition: () => void;
  onOpenMeets: () => void;
  pushRemindersEnabled: boolean;
  pushRemindersBusy: boolean;
  onPushToggle: (value: boolean) => void;
  superwallEnabled: boolean;
  restoreBusy: boolean;
  onRestore: () => void;
  onManageSubscription: () => void;
  onPromo: () => void;
  onRateApp: () => void;
  canSwitchRoad: boolean;
  onSwitchRoad: () => void;
  onTerms: () => void;
  onPrivacy: () => void;
  isDevAccount: boolean;
  devToolsVisible: boolean;
  devDay: number | null;
  devDayBusy: boolean;
  onDevSetDay: (day: number) => void;
  onJumpPaywall: () => void;
  onSignOut: () => void;
  deleteBusy: boolean;
  onDeleteAccount: () => void;
};

function lightHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function ProfileSettingsSheet(props: ProfileSettingsSheetProps) {
  const insets = useSafeAreaInsets();
  const pendingActionRef = useRef<(() => void) | null>(null);

  const flushPendingAction = useCallback(() => {
    const fn = pendingActionRef.current;
    pendingActionRef.current = null;
    if (fn) fn();
  }, []);

  /**
   * For actions that present another RN Modal or navigate away: close Settings first and wait for
   * UIKit dismissal (`onDismiss` on iOS; short fallback on Android) so iOS never drops the next Modal.
   */
  const closeThen = useCallback(
    (action: () => void) => {
      lightHaptic();
      pendingActionRef.current = action;
      props.onClose();
      if (Platform.OS !== 'ios') {
        setTimeout(flushPendingAction, 120);
      }
    },
    [flushPendingAction, props],
  );

  const handleClose = useCallback(() => {
    pendingActionRef.current = null;
    lightHaptic();
    props.onClose();
  }, [props]);

  return (
    <Modal
      visible={props.visible}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
      onRequestClose={handleClose}
      onDismiss={flushPendingAction}
    >
      <View style={[styles.container, Platform.OS !== 'ios' && { paddingTop: insets.top }]}>
        {Platform.OS === 'ios' ? <View style={styles.grabber} /> : null}
        <View style={styles.header}>
          <Text style={styles.title}>Settings</Text>
          <TouchableOpacity
            style={styles.closeBtn}
            activeOpacity={0.7}
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="Close settings"
          >
            <Ionicons name="close" size={18} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 24) + 20 }]}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.sectionLabel}>ACCOUNT</Text>
          <View style={styles.group}>
            <SettingsRow
              icon="person-outline"
              label="Name"
              value={props.nameValue}
              onPress={() => closeThen(props.onEditName)}
            />
            <SettingsRow
              icon="walk-outline"
              label="Sport"
              value={props.sportValue}
              onPress={() => closeThen(props.onEditSport)}
            />
            {props.hasRoad ? (
              <SettingsRow
                icon="flag-outline"
                label="Meets & Races"
                chevron
                onPress={() => closeThen(props.onOpenMeets)}
              />
            ) : null}
            <SettingsRow
              icon="calendar-outline"
              label="Competition Date"
              value={props.competitionValue}
              onPress={() => closeThen(props.onEditCompetition)}
            />
            <SettingsToggleRow
              icon="notifications-outline"
              label="Workout Reminders"
              value={props.pushRemindersEnabled}
              disabled={props.pushRemindersBusy}
              onValueChange={props.onPushToggle}
              last
            />
          </View>

          <Text style={styles.sectionLabel}>SUBSCRIPTION</Text>
          <View style={styles.group}>
            {props.superwallEnabled ? (
              <SettingsRow
                icon="arrow-down-circle-outline"
                label="Restore Purchases"
                value={props.restoreBusy ? 'Restoring…' : undefined}
                onPress={props.restoreBusy ? undefined : () => {
                  lightHaptic();
                  props.onRestore();
                }}
              />
            ) : null}
            <SettingsRow
              icon="card-outline"
              label="Manage Subscription"
              chevron
              onPress={() => {
                lightHaptic();
                props.onManageSubscription();
              }}
            />
            <SettingsRow
              icon="pricetag-outline"
              label="Have a code?"
              chevron
              onPress={() => closeThen(props.onPromo)}
              last
            />
          </View>

          <Text style={styles.sectionLabel}>APP & LEGAL</Text>
          <View style={styles.group}>
            {Platform.OS === 'ios' ? (
              <SettingsRow
                icon="star-outline"
                label="Rate Relentless"
                chevron
                onPress={props.onRateApp}
              />
            ) : null}
            {props.canSwitchRoad ? (
              <SettingsRow
                icon="trail-sign-outline"
                label="Switch to Zoe's road"
                chevron
                onPress={() => closeThen(props.onSwitchRoad)}
              />
            ) : null}
            <SettingsRow
              icon="document-text-outline"
              label="Terms of Use"
              chevron
              onPress={props.onTerms}
            />
            <SettingsRow
              icon="shield-checkmark-outline"
              label="Privacy Policy"
              chevron
              onPress={props.onPrivacy}
              last
            />
          </View>

          {props.isDevAccount && props.devToolsVisible ? (
            <>
              <Text style={styles.sectionLabel}>DEV TOOLS</Text>
              <Text style={styles.devHint}>
                Internal test accounts only — meant for QA, not everyday use.
              </Text>
              <View style={styles.group}>
                <View style={[styles.row, styles.rowDivider]}>
                  <View style={styles.rowLeft}>
                    <Ionicons name="calendar-outline" size={18} color={colors.textSecondary} />
                    <Text style={styles.rowLabel}>Program Day</Text>
                  </View>
                  <View style={styles.devStepper}>
                    <TouchableOpacity
                      onPress={() => props.onDevSetDay((props.devDay ?? 1) - 1)}
                      disabled={props.devDayBusy || (props.devDay ?? 1) <= 1}
                      style={{ opacity: (props.devDay ?? 1) <= 1 ? 0.3 : 1 }}
                      hitSlop={8}
                    >
                      <Ionicons name="remove-circle-outline" size={24} color={colors.accentLight} />
                    </TouchableOpacity>
                    <Text style={styles.devDayValue}>
                      {props.devDayBusy ? '…' : props.devDay ?? '—'}
                    </Text>
                    <TouchableOpacity
                      onPress={() => props.onDevSetDay((props.devDay ?? 1) + 1)}
                      disabled={props.devDayBusy || (props.devDay ?? 1) >= 30}
                      style={{ opacity: (props.devDay ?? 1) >= 30 ? 0.3 : 1 }}
                      hitSlop={8}
                    >
                      <Ionicons name="add-circle-outline" size={24} color={colors.accentLight} />
                    </TouchableOpacity>
                  </View>
                </View>
                <SettingsRow
                  icon="card-outline"
                  label="Jump to Paywall"
                  chevron
                  onPress={() => closeThen(props.onJumpPaywall)}
                  last
                />
              </View>
            </>
          ) : null}

          <View style={styles.dangerSection}>
            <TouchableOpacity
              style={styles.signOutBtn}
              activeOpacity={0.75}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                props.onClose();
                props.onSignOut();
              }}
              accessibilityRole="button"
            >
              <Text style={styles.signOutText}>Sign Out</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.deleteBtn, props.deleteBusy && styles.btnDisabled]}
              activeOpacity={0.75}
              disabled={props.deleteBusy}
              onPress={() => closeThen(props.onDeleteAccount)}
              accessibilityRole="button"
              accessibilityLabel="Delete account"
            >
              <Text style={styles.deleteText}>
                {props.deleteBusy ? 'Deleting…' : 'Delete Account'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function SettingsRow({
  icon,
  label,
  value,
  chevron,
  onPress,
  last,
}: {
  icon: IconName;
  label: string;
  value?: string;
  chevron?: boolean;
  onPress?: () => void;
  last?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.row, !last && styles.rowDivider]}
      activeOpacity={onPress ? 0.7 : 1}
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
    >
      <View style={styles.rowLeft}>
        <Ionicons name={icon} size={18} color={colors.textSecondary} />
        <Text style={styles.rowLabel}>{label}</Text>
      </View>
      <View style={styles.rowRight}>
        {value != null ? (
          <Text style={styles.rowValue} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {chevron ? (
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

function SettingsToggleRow({
  icon,
  label,
  value,
  disabled,
  onValueChange,
  last,
}: {
  icon: IconName;
  label: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (v: boolean) => void;
  last?: boolean;
}) {
  return (
    <View style={[styles.row, !last && styles.rowDivider]}>
      <View style={styles.rowLeft}>
        <Ionicons name={icon} size={18} color={colors.textSecondary} />
        <Text style={styles.rowLabel}>{label}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.border, true: colors.accent }}
        thumbColor={colors.white}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.20)',
    marginTop: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HAIRLINE,
  },
  title: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: colors.textPrimary,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: SURFACE_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 1.3,
    marginBottom: 8,
    marginLeft: 4,
  },
  group: {
    backgroundColor: SURFACE_SOFT,
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 12,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HAIRLINE,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexShrink: 0,
  },
  rowLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  rowRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  rowValue: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
    textAlign: 'right',
    flexShrink: 1,
  },
  devHint: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
    marginBottom: 8,
    marginLeft: 4,
  },
  devStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  devDayValue: {
    minWidth: 32,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  dangerSection: {
    marginTop: 4,
    gap: 10,
  },
  signOutBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: SURFACE_SOFT,
  },
  signOutText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  deleteBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(239, 68, 68, 0.10)',
  },
  deleteText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.error,
  },
  btnDisabled: {
    opacity: 0.55,
  },
});
