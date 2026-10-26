import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, spacing } from '@/lib/theme';
import { calendarDaysUntilYmd } from '@/lib/device-calendar';
import { OTHER_SENTINEL, PRESET_SPORTS } from '@/lib/sport-presets';
import {
  GOAL_TARGET_MAX,
  GOAL_TITLE_MAX,
  type GoalDetails,
  type GoalKind,
  type GoalSheetMode,
} from '@/lib/goal-date-prompt-state';
import {
  trackGoalDateSet,
  trackGoalDebriefSubmitted,
  trackGoalPromptDismissed,
  trackGoalPromptShown,
} from '@/lib/core-analytics';

type Step = 'pick' | 'details' | 'rate' | 'hit' | 'reflect' | 'done';

type Props = {
  visible: boolean;
  mode: GoalSheetMode;
  /** Saved date (YYYY-MM-DD); prefills the picker in edit mode. */
  initialDate: string | null;
  /** Saved details; in debrief these describe the goal that just passed. */
  initialDetails: GoalDetails;
  /** The user's profile sports, preselected for a new goal. */
  defaultSports: string[];
  /** Persists the date (null = remove) and details; resolves to an error message or null. */
  onSave: (ymd: string | null, details: GoalDetails) => Promise<string | null>;
  /** Debrief answers as journal-entry text. */
  onDebriefSubmit?: (entryBody: string) => void;
  onClose: () => void;
};

const RATINGS = [
  { key: 'rough', label: 'Rough' },
  { key: 'okay', label: 'Okay' },
  { key: 'good', label: 'Solid' },
  { key: 'great', label: 'Great' },
  { key: 'crushed', label: 'Crushed it' },
] as const;

/** Meter bar colors, low → high; the top level lands on the gold Commitment ring color. */
const LEVEL_COLORS = ['#5E4F94', '#7059B8', '#8E74D8', '#B39AF2', colors.ringCommitment];

const HIT = [
  { key: 'yes', label: 'Nailed it' },
  { key: 'partly', label: 'Partly' },
  { key: 'no', label: 'Not this time' },
] as const;

type HitKey = (typeof HIT)[number]['key'];

const REFLECT_PROMPTS: Record<HitKey | 'none', { title: string; placeholder: string }> = {
  yes: { title: 'Did your mental training help?', placeholder: 'What clicked for you mentally?' },
  partly: { title: 'What worked, and what would you sharpen?', placeholder: 'What held up? What slipped?' },
  no: { title: 'What will you focus on mentally next time?', placeholder: 'One thing to work on…' },
  none: { title: 'How did your mental game hold up?', placeholder: 'What helped? What would you change?' },
};

function RatingMeter({ value, onChange }: { value: number | null; onChange: (i: number) => void }) {
  const width = useRef(1);
  const last = useRef<number | null>(value);
  const labelScale = useRef(new Animated.Value(1)).current;

  const select = (x: number) => {
    const i = Math.min(RATINGS.length - 1, Math.max(0, Math.floor((x / width.current) * RATINGS.length)));
    if (i === last.current) return;
    last.current = i;
    onChange(i);
    void Haptics.selectionAsync().catch(() => {});
    labelScale.setValue(0.82);
    Animated.spring(labelScale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  };

  return (
    <View style={styles.meterWrap}>
      <Animated.Text
        style={[
          styles.meterLabel,
          { color: value != null ? LEVEL_COLORS[value] : colors.textMuted, transform: [{ scale: labelScale }] },
        ]}
      >
        {value != null ? RATINGS[value].label : 'Tap or slide'}
      </Animated.Text>
      <View
        style={styles.meterRow}
        onLayout={(e) => { width.current = Math.max(1, e.nativeEvent.layout.width); }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => select(e.nativeEvent.locationX)}
        onResponderMove={(e) => select(e.nativeEvent.locationX)}
        accessibilityRole="adjustable"
        accessibilityLabel="How it went"
        accessibilityValue={{ text: value != null ? RATINGS[value].label : 'Not rated' }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          const cur = value ?? -1;
          const next = e.nativeEvent.actionName === 'increment' ? cur + 1 : cur - 1;
          if (next >= 0 && next < RATINGS.length) select(((next + 0.5) / RATINGS.length) * width.current);
        }}
      >
        {RATINGS.map((r, i) => (
          <View key={r.key} style={styles.meterCol} pointerEvents="none">
            <View
              style={[
                styles.meterBar,
                { height: 26 + i * 18 },
                value != null && i <= value && { backgroundColor: LEVEL_COLORS[i], borderColor: LEVEL_COLORS[i] },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={styles.meterEnds} pointerEvents="none">
        <Text style={styles.meterEndText}>Rough</Text>
        <Text style={styles.meterEndText}>Crushed it</Text>
      </View>
    </View>
  );
}

function startOfToday(): Date {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fromYmd(ymd: string | null): Date | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function daysOut(d: Date): number {
  return Math.max(0, calendarDaysUntilYmd(toYmd(d)) ?? 0);
}

function daysLabel(n: number): string {
  if (n === 0) return 'Today';
  return n === 1 ? '1 day out' : `${n} days out`;
}

function sportOptions(extra: string[]): string[] {
  const presets = PRESET_SPORTS.filter((s) => s !== OTHER_SENTINEL) as string[];
  const custom = extra.filter((s) => !presets.includes(s));
  return [...presets, ...Array.from(new Set(custom))];
}

export default function GoalDatePrompt({
  visible,
  mode,
  initialDate,
  initialDetails,
  defaultSports,
  onSave,
  onDebriefSubmit,
  onClose,
}: Props) {
  const savedDate = fromYmd(initialDate);
  const hadUpcomingDate = mode === 'edit' && savedDate != null && savedDate >= startOfToday();
  const pastTitle = initialDetails.title.trim();
  const pastTarget = initialDetails.target.trim();

  const freshDetails = (): GoalDetails =>
    mode === 'debrief'
      ? {
          kind: initialDetails.kind,
          title: '',
          target: '',
          sports: initialDetails.sports.length ? initialDetails.sports : defaultSports,
        }
      : {
          ...initialDetails,
          sports: mode === 'edit' || initialDetails.sports.length ? initialDetails.sports : defaultSports,
        };

  const [step, setStep] = useState<Step>(mode === 'debrief' ? 'rate' : 'pick');
  const [details, setDetails] = useState<GoalDetails>(freshDetails);
  const [date, setDate] = useState<Date>(() => (hadUpcomingDate ? savedDate! : startOfToday()));
  const [picked, setPicked] = useState(hadUpcomingDate);
  const [showAndroidPicker, setShowAndroidPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [hit, setHit] = useState<HitKey | null>(null);
  const [reflection, setReflection] = useState('');
  const [savedDays, setSavedDays] = useState(0);

  const cardScale = useRef(new Animated.Value(0.9)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const stepAnim = useRef(new Animated.Value(1)).current;
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) return;
    trackGoalPromptShown({ mode });
    cardScale.setValue(0.9);
    cardOpacity.setValue(0);
    Animated.parallel([
      Animated.timing(cardOpacity, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.spring(cardScale, { toValue: 1, friction: 6, tension: 90, useNativeDriver: true }),
    ]).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.08, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => () => {
    if (doneTimer.current) clearTimeout(doneTimer.current);
  }, []);

  const goTo = (next: Step) => {
    stepAnim.setValue(0);
    setStep(next);
    Animated.spring(stepAnim, { toValue: 1, friction: 7, tension: 80, useNativeDriver: true }).start();
  };

  const tap = () => void Haptics.selectionAsync().catch(() => {});

  const dismiss = () => {
    if (step !== 'done') trackGoalPromptDismissed({ mode, step });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onClose();
  };

  const onDateChange = (_e: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setShowAndroidPicker(false);
    if (!selected) return;
    setDate(selected);
    setPicked(true);
    setSaveError('');
    tap();
  };

  const cleanDetails = (): GoalDetails => ({
    kind: details.kind,
    title: details.title.trim().slice(0, GOAL_TITLE_MAX),
    target: details.target.trim().slice(0, GOAL_TARGET_MAX),
    sports: details.sports,
  });

  const save = async () => {
    if (!picked || saving) return;
    setSaving(true);
    setSaveError('');
    const clean = cleanDetails();
    const ymd = toYmd(date);
    const err = await onSave(ymd, clean);
    setSaving(false);
    if (err) {
      setSaveError(err);
      return;
    }
    setSavedDays(Math.max(0, calendarDaysUntilYmd(ymd) ?? 0));
    trackGoalDateSet({
      source: mode === 'debrief' ? 'home_debrief' : mode === 'edit' ? 'home_edit' : 'home_prompt',
      goal_kind: clean.kind,
      days_out: daysOut(date),
      has_title: clean.title.length > 0,
      has_target: clean.target.length > 0,
      sport_count: clean.sports.length,
    });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    goTo('done');
    doneTimer.current = setTimeout(onClose, 2000);
  };

  const removeDate = async () => {
    if (saving) return;
    setSaving(true);
    const err = await onSave(null, cleanDetails());
    setSaving(false);
    if (err) {
      setSaveError(err);
      return;
    }
    onClose();
  };

  const reflectPrompt = REFLECT_PROMPTS[hit ?? 'none'];

  const finishDebrief = () => {
    const r = rating != null ? RATINGS[rating] : null;
    const h = HIT.find((x) => x.key === hit);
    const text = reflection.trim();
    trackGoalDebriefSubmitted({
      goal_kind: initialDetails.kind,
      result: r?.key ?? null,
      result_score: rating != null ? rating + 1 : null,
      hit_target: hit,
      reflection_length: text.length,
    });
    if (r) {
      const header = [
        pastTitle ? `Goal: ${pastTitle}` : '',
        initialDetails.sports.length ? `Sport: ${initialDetails.sports.join(', ')}` : '',
        pastTarget ? `Trying to achieve: ${pastTarget}` : '',
      ].filter(Boolean);
      const qa = [
        `How'd it go?\n${r.label} (${rating! + 1}/5)`,
        h ? `Did you get there?\n${h.label}` : '',
        text ? `${reflectPrompt.title}\n${text}` : '',
      ].filter(Boolean).join('\n\n');
      onDebriefSubmit?.(header.length ? `${header.join('\n')}\n\n---\n\n${qa}` : qa);
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    goTo('pick');
  };

  const confirmRating = () => {
    if (rating == null) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    goTo(pastTarget ? 'hit' : 'reflect');
  };

  const pickHit = (key: HitKey) => {
    setHit(key);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setTimeout(() => goTo('reflect'), 220);
  };

  const toggleSport = (s: string) => {
    tap();
    setDetails((d) => ({
      ...d,
      sports: d.sports.includes(s) ? d.sports.filter((x) => x !== s) : [...d.sports, s],
    }));
  };

  const kindWord = details.kind === 'goal' ? 'goal' : 'competition';
  const doneName = details.title.trim() || `your ${kindWord}`;
  const stepStyle = {
    opacity: stepAnim,
    transform: [{ translateY: stepAnim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  };
  const debriefSteps: Step[] = pastTarget ? ['rate', 'hit', 'reflect', 'pick'] : ['rate', 'reflect', 'pick'];
  const debriefIndex = Math.max(0, debriefSteps.indexOf(step === 'details' ? 'pick' : step));
  const sports = sportOptions([...defaultSports, ...details.sports]);

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={dismiss}>
      <Animated.View style={[styles.overlay, { opacity: cardOpacity }]}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.kav}
        >
          <Animated.View style={[styles.card, { transform: [{ scale: cardScale }] }]}>
            {step !== 'done' && (
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={dismiss}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            )}

            {mode === 'debrief' && step !== 'done' && (
              <View style={styles.dots}>
                {debriefSteps.map((s, i) => (
                  <View key={s} style={[styles.dot, i <= debriefIndex && styles.dotOn]} />
                ))}
              </View>
            )}

            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
            >
              <Animated.View style={[styles.stepWrap, stepStyle]}>
                {step === 'rate' && (
                  <>
                    <Animated.View style={[styles.iconWrap, { transform: [{ scale: pulse }] }]}>
                      <MaterialCommunityIcons name="flag-checkered" size={36} color={colors.accentLight} />
                    </Animated.View>
                    <Text style={styles.eyebrow}>
                      {(pastTitle || (initialDetails.kind === 'goal' ? 'Goal day' : 'Competition')).toUpperCase()} RECAP
                    </Text>
                    <Text style={styles.title}>{pastTitle ? `How'd ${pastTitle} go?` : "How'd it go?"}</Text>
                    <RatingMeter value={rating} onChange={setRating} />
                    <TouchableOpacity
                      style={[styles.primaryBtn, rating == null && { opacity: 0.5 }]}
                      disabled={rating == null}
                      onPress={confirmRating}
                    >
                      <Text style={styles.primaryText}>Next</Text>
                    </TouchableOpacity>
                  </>
                )}

                {step === 'hit' && (
                  <>
                    <Animated.Text style={[styles.bigEmoji, { transform: [{ scale: pulse }] }]}>🎯</Animated.Text>
                    <Text style={styles.eyebrow}>YOU SET OUT TO</Text>
                    <Text style={styles.quote}>{`\u201C${pastTarget}\u201D`}</Text>
                    <Text style={styles.title}>Did you get there?</Text>
                    <View style={styles.optionCol}>
                      {HIT.map((h) => (
                        <TouchableOpacity
                          key={h.key}
                          style={[styles.optionBtn, hit === h.key && styles.optionOn]}
                          activeOpacity={0.8}
                          onPress={() => pickHit(h.key)}
                        >
                          <Text style={styles.optionText}>{h.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}

                {step === 'reflect' && (
                  <>
                    <Animated.View style={[styles.iconWrap, { transform: [{ scale: pulse }] }]}>
                      <MaterialCommunityIcons name="head-lightbulb-outline" size={36} color={colors.accentLight} />
                    </Animated.View>
                    {hit === 'yes' ? <Text style={styles.eyebrow}>NAILED IT</Text> : null}
                    <Text style={styles.title}>{reflectPrompt.title}</Text>
                    <Text style={styles.body}>Optional. A sentence is plenty.</Text>
                    <TextInput
                      style={[styles.input, styles.inputReflect]}
                      value={reflection}
                      onChangeText={setReflection}
                      placeholder={reflectPrompt.placeholder}
                      placeholderTextColor={colors.textMuted}
                      maxLength={GOAL_TARGET_MAX * 3}
                      multiline
                    />
                    <TouchableOpacity style={styles.primaryBtn} onPress={finishDebrief}>
                      <Text style={styles.primaryText}>{reflection.trim() ? 'Save' : 'Skip'}</Text>
                    </TouchableOpacity>
                  </>
                )}

                {step === 'pick' && (
                  <>
                    <Animated.View style={[styles.iconWrap, { transform: [{ scale: pulse }] }]}>
                      <MaterialCommunityIcons name="bullseye-arrow" size={40} color={colors.accentLight} />
                    </Animated.View>
                    <Text style={styles.title}>
                      {mode === 'debrief'
                        ? 'What\u2019s next?'
                        : mode === 'edit'
                          ? 'Your goal'
                          : 'What are you training for?'}
                    </Text>
                    <Text style={styles.body}>Game, meet, race, tryout, or personal goal. Pick the day.</Text>

                    <View style={styles.kindRow}>
                      {([
                        { key: 'competition', label: 'Competition', icon: 'trophy-outline' },
                        { key: 'goal', label: 'Personal goal', icon: 'flag-outline' },
                      ] as const).map((k) => {
                        const on = details.kind === k.key;
                        return (
                          <TouchableOpacity
                            key={k.key}
                            style={[styles.chip, styles.kindChip, on && styles.optionOn]}
                            activeOpacity={0.85}
                            onPress={() => {
                              tap();
                              setDetails((d) => ({ ...d, kind: k.key as GoalKind }));
                            }}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                          >
                            <Ionicons name={k.icon} size={16} color={on ? colors.white : colors.textSecondary} />
                            <Text style={[styles.chipText, on && { color: colors.white }]}>{k.label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {Platform.OS === 'ios' ? (
                      <DateTimePicker
                        value={date}
                        mode="date"
                        display="spinner"
                        minimumDate={startOfToday()}
                        onChange={onDateChange}
                        themeVariant="dark"
                        textColor={colors.white}
                        style={styles.picker}
                      />
                    ) : (
                      <>
                        <TouchableOpacity style={styles.androidDateBtn} onPress={() => setShowAndroidPicker(true)}>
                          <Text style={styles.androidDateText}>
                            {picked ? date.toLocaleDateString() : `Pick your ${kindWord} date`}
                          </Text>
                        </TouchableOpacity>
                        {showAndroidPicker && (
                          <DateTimePicker value={date} mode="date" minimumDate={startOfToday()} onChange={onDateChange} />
                        )}
                      </>
                    )}

                    <Text style={[styles.daysOut, !picked && { opacity: 0 }]}>{daysLabel(daysOut(date))}</Text>
                    {saveError ? <Text style={styles.error}>{saveError}</Text> : null}

                    <TouchableOpacity
                      style={[styles.primaryBtn, !picked && { opacity: 0.5 }]}
                      disabled={!picked}
                      onPress={() => {
                        tap();
                        goTo('details');
                      }}
                    >
                      <Text style={styles.primaryText}>Next</Text>
                    </TouchableOpacity>
                    {hadUpcomingDate ? (
                      <TouchableOpacity style={styles.secondaryBtn} onPress={() => void removeDate()} disabled={saving}>
                        <Text style={styles.secondaryText}>{saving ? 'Removing…' : 'Remove date'}</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity style={styles.secondaryBtn} onPress={dismiss}>
                        <Text style={styles.secondaryText}>{mode === 'debrief' ? 'Not yet' : 'Maybe later'}</Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}

                {step === 'details' && (
                  <>
                    <Text style={styles.title}>Make it yours</Text>
                    <Text style={styles.body}>All optional. Skip anything.</Text>

                    <Text style={styles.fieldLabel}>{details.kind === 'goal' ? 'THE GOAL' : 'THE EVENT'}</Text>
                    <TextInput
                      style={styles.input}
                      value={details.title}
                      onChangeText={(t) => setDetails((d) => ({ ...d, title: t }))}
                      placeholder={details.kind === 'goal' ? 'e.g. Sub-5 mile' : 'e.g. State championship'}
                      placeholderTextColor={colors.textMuted}
                      maxLength={GOAL_TITLE_MAX}
                      returnKeyType="next"
                    />

                    <Text style={styles.fieldLabel}>WHAT ARE YOU TRYING TO ACHIEVE?</Text>
                    <TextInput
                      style={[styles.input, styles.inputMulti]}
                      value={details.target}
                      onChangeText={(t) => setDetails((d) => ({ ...d, target: t }))}
                      placeholder="e.g. Stay locked in after a bad rep"
                      placeholderTextColor={colors.textMuted}
                      maxLength={GOAL_TARGET_MAX}
                      multiline
                    />

                    <Text style={styles.fieldLabel}>SPORT</Text>
                    <View style={styles.sportWrap}>
                      {sports.map((s) => {
                        const on = details.sports.includes(s);
                        return (
                          <TouchableOpacity
                            key={s}
                            style={[styles.chip, on && styles.optionOn]}
                            activeOpacity={0.85}
                            onPress={() => toggleSport(s)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: on }}
                          >
                            <Text style={[styles.chipText, on && { color: colors.white }]}>{s}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {saveError ? <Text style={styles.error}>{saveError}</Text> : null}
                    <TouchableOpacity
                      style={[styles.primaryBtn, saving && { opacity: 0.5 }]}
                      disabled={saving}
                      onPress={() => void save()}
                    >
                      <Text style={styles.primaryText}>{saving ? 'Saving…' : 'Lock it in'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.secondaryBtn} onPress={() => goTo('pick')}>
                      <Text style={styles.secondaryText}>Back</Text>
                    </TouchableOpacity>
                  </>
                )}

                {step === 'done' && (
                  <TouchableOpacity activeOpacity={1} onPress={onClose} style={styles.doneWrap}>
                    <Animated.View style={[styles.doneIcon, { transform: [{ scale: pulse }] }]}>
                      <Ionicons name="checkmark" size={44} color={colors.white} />
                    </Animated.View>
                    <Text style={styles.doneDays}>
                      {savedDays === 0 ? 'It\u2019s today' : `${savedDays} ${savedDays === 1 ? 'day' : 'days'}`}
                    </Text>
                    <Text style={styles.body}>
                      {savedDays === 0 ? 'Go get it.' : `until ${doneName}. Let\u2019s get to work.`}
                    </Text>
                    {details.target.trim() ? (
                      <Text style={styles.quote}>{`\u201C${details.target.trim()}\u201D`}</Text>
                    ) : null}
                  </TouchableOpacity>
                )}
              </Animated.View>
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  kav: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 48,
  },
  card: {
    maxHeight: '100%',
    backgroundColor: colors.surface,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
    paddingTop: 30,
    paddingBottom: 18,
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 12,
  },
  scrollContent: { paddingHorizontal: 22 },
  closeBtn: { position: 'absolute', top: 14, right: 14, zIndex: 2, padding: 4 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: 14 },
  dot: { width: 22, height: 4, borderRadius: 2, backgroundColor: colors.border },
  dotOn: { backgroundColor: colors.accentLight },
  stepWrap: { alignItems: 'center' },
  bigEmoji: { fontSize: 52, marginBottom: 10 },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.accentLight,
    letterSpacing: 1.6,
    marginBottom: 6,
    textAlign: 'center',
  },
  quote: {
    fontSize: 16,
    fontStyle: 'italic',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 14,
    paddingHorizontal: 6,
  },
  iconWrap: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.accentSubtle,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 23,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 29,
    marginBottom: 8,
  },
  body: {
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: spacing.md,
  },
  meterWrap: { width: '100%', alignItems: 'center', marginTop: 6, marginBottom: 20 },
  meterLabel: { fontSize: 28, fontWeight: '900', letterSpacing: 0.3, marginBottom: 16 },
  meterRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    width: '100%',
    height: 104,
    paddingHorizontal: 4,
  },
  meterCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
  meterBar: {
    width: '72%',
    borderRadius: 10,
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
  },
  meterEnds: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', marginTop: 10 },
  meterEndText: { fontSize: 11, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.4 },
  inputReflect: { minHeight: 96, textAlignVertical: 'top' },
  optionCol: { width: '100%', gap: 10, marginTop: 14 },
  optionBtn: {
    paddingVertical: 16,
    borderRadius: 16,
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  optionOn: { backgroundColor: colors.accent, borderColor: colors.accentLight },
  optionText: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  kindRow: { flexDirection: 'row', gap: 8, width: '100%' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kindChip: { flex: 1, paddingVertical: 11 },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.textSecondary },
  picker: { width: '100%', height: 170 },
  androidDateBtn: {
    width: '100%',
    marginTop: spacing.md,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceLight,
    alignItems: 'center',
  },
  androidDateText: { fontSize: 16, color: colors.textPrimary, fontWeight: '600' },
  daysOut: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.accentLight,
    letterSpacing: 0.4,
    marginTop: 6,
    marginBottom: 12,
  },
  fieldLabel: {
    alignSelf: 'flex-start',
    fontSize: 10,
    fontWeight: '800',
    color: 'rgba(167, 139, 250, 0.8)',
    letterSpacing: 1.3,
    marginBottom: 6,
    marginTop: 4,
  },
  input: {
    width: '100%',
    backgroundColor: colors.surfaceLight,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.textPrimary,
    fontSize: 15,
    marginBottom: 12,
  },
  inputMulti: { minHeight: 64, textAlignVertical: 'top' },
  sportWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, width: '100%', marginBottom: 18 },
  error: { fontSize: 13, color: colors.error, marginBottom: 8, textAlign: 'center' },
  primaryBtn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    width: '100%',
    marginBottom: 6,
  },
  primaryText: { color: colors.white, fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },
  secondaryBtn: { paddingVertical: 10, alignItems: 'center', width: '100%' },
  secondaryText: { color: colors.textMuted, fontSize: 15, fontWeight: '500' },
  doneWrap: { alignItems: 'center', paddingVertical: 10, width: '100%' },
  doneIcon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  doneDays: { fontSize: 34, fontWeight: '900', color: colors.textPrimary, marginBottom: 4 },
});
