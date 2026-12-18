// One component for every road setup path (docs/PRD_zoe_road.md sections 2 and 3):
//   onboarding: meet_zoe -> event -> level -> health -> eval:refocus_mid_run -> eval:do_the_work -> area -> phrases -> weak_areas -> weakest -> meets -> personalizing (2 R Score pop-ups, rows 2 and 4) -> zoom? -> plan
//   migrated:   intro -> meet_zoe -> event -> level -> health -> area -> phrases -> weak_areas -> weakest -> meets -> personalizing -> zoom? -> plan
//               (Track & Field prompt: event -> intro -> meet_zoe -> level -> ...)
//   switched:   meet_zoe -> event -> level -> health -> area -> phrases -> weak_areas -> weakest -> meets -> personalizing -> zoom? -> plan
// Look, progress bar, animations and back handling follow app/(onboarding)/onboarding-intake.tsx.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Dimensions, Easing, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRouter } from 'expo-router';
import { ProgressBar } from '@/components/onboarding/ProgressBar';
import { getDeviceLocalCalendarYmd } from '@/lib/device-calendar';
import { getRoadOnboardingProgress } from '@/lib/onboarding-progress';
import { answerRoadEvent, setupRoad } from '@/lib/road/api';
import {
  EMPTY_ROAD_DRAFT,
  buildSetupAnswers,
  clearRoadOnboarding,
  getRoadCatalog,
  loadRoadOnboarding,
  saveRoadOnboarding,
  type RoadDraft,
} from '@/lib/road/onboarding';
import { setRoadResponse } from '@/lib/road/state';
import type { EvalQuestion, EventGroup, Level, MeetInput, PhraseOption, RoadCatalog, SetupRequest, StruggleArea } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { useWizardSwipeBackRight } from '@/lib/use-wizard-swipe-back';
import { AreaStep } from './AreaStep';
import { EvalQuestionStep } from './EvalQuestionStep';
import { EventStep } from './EventStep';
import { HealthStep } from './HealthStep';
import { IntroStep } from './IntroStep';
import { LevelStep } from './LevelStep';
import { MeetsStep } from './MeetsStep';
import { MeetZoeStep } from './MeetZoeStep';
import { PersonalizingStep } from './PersonalizingStep';
import { PhrasesStep, MAX_PHRASES } from './PhrasesStep';
import { PlanStep } from './PlanStep';
import { WeakAreasStep, MAX_WEAK_AREAS } from './WeakAreasStep';
import { WeakestStep, MAX_WEAK_TOPICS } from './WeakestStep';
import { ZoomStep } from './ZoomStep';
import { usePreview } from './usePreview';
import { PrimaryButton, TextLinkButton, type FlowMode } from './ui';

export type { FlowMode } from './ui';

type Props = {
  mode: FlowMode;
  /** Track & Field one-time prompt: "What do you run?" comes first and has the "Sprints, jumps, or throws" row. */
  startWithEventPrompt?: boolean;
  /**
   * Onboarding only: the plan step's Continue. The route saves the pending setup and opens the paywall.
   * Migrated/switched modes finish by themselves (POST /road/setup, then the Road).
   */
  onOnboardingContinue?: (args: { request: SetupRequest; event: string }) => void | Promise<void>;
  /** Leaving from the first step. Defaults to going back, or the tabs when there is nothing to go back to. */
  onExit?: () => void;
};

/** R Score questions asked as normal pages (onboarding only), right after "Are you healthy right now?". */
const EVAL_PAGE_KEYS = ['refocus_mid_run', 'do_the_work'] as const;
/** R Score questions asked as pop-ups on the personalizing screen, by row (1-based): row 2 and row 4. */
const POPUP_ROW_KEYS: Record<number, string> = { 2: 'hard_feelings_stay', 4: 'after_bad_race' };
const POPUP_ROW_COUNT = 4;

function buildSequence(opts: {
  mode: FlowMode;
  startWithEventPrompt: boolean;
  hasMeets: boolean;
  evalPages: string[];
}): string[] {
  const tail = [
    'level',
    'health',
    ...opts.evalPages.map((key) => `eval:${key}`),
    'area',
    'phrases',
    'weak_areas',
    'weakest',
    'meets',
    'personalizing',
    ...(opts.hasMeets ? ['zoom'] : []),
    'plan',
  ];
  if (opts.mode === 'onboarding') return ['meet_zoe', 'event', ...tail];
  if (opts.mode === 'migrated') {
    return opts.startWithEventPrompt ? ['event', 'intro', 'meet_zoe', ...tail] : ['intro', 'meet_zoe', 'event', ...tail];
  }
  return ['meet_zoe', 'event', ...tail];
}

/** Screens that animate themselves out and are never revisited by going back. */
function isTransient(screen: string | undefined): boolean {
  return screen === 'zoom' || screen === 'personalizing';
}

function resolveIndex(sequence: string[], screen: string): number {
  const exact = sequence.indexOf(screen);
  if (exact >= 0) return exact;
  // Saved progress from older builds: the single intake page became level + health, and the old numbered
  // R Score pages ("eval:N") are gone (two question pages now follow health; two pop-ups live in personalizing).
  if (screen === 'intake') return Math.max(0, sequence.indexOf('level'));
  if (screen.startsWith('eval')) return Math.max(0, sequence.indexOf('area'));
  // The zoom screen only exists with a meet.
  if (screen === 'zoom') return Math.max(0, sequence.indexOf('plan'));
  return 0;
}

function uniq(list: string[]): string[] {
  return Array.from(new Set(list));
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}

export function RoadSetupFlow({ mode, startWithEventPrompt = false, onOnboardingContinue, onExit }: Props) {
  const router = useRouter();
  const navigation = useNavigation();

  const initialScreen = mode === 'migrated' ? (startWithEventPrompt ? 'event' : 'intro') : 'meet_zoe';

  const [catalog, setCatalog] = useState<RoadCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [draft, setDraft] = useState<RoadDraft>(EMPTY_ROAD_DRAFT);
  /** The two areas picked on "Which are you weakest at?". UI-only: never sent to the server, so Back restores them. */
  const [weakAreas, setWeakAreas] = useState<StruggleArea[]>([]);
  const [screen, setScreen] = useState<string>(initialScreen);
  const [restored, setRestored] = useState(mode !== 'onboarding');
  const [eventBusy, setEventBusy] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);
  const [startBusy, setStartBusy] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const fade = useRef(new Animated.Value(1)).current;
  const sheetTranslateX = useRef(new Animated.Value(0)).current;
  /** Forward steps slide in from the right while they fade in (the rest of onboarding slides forward too). */
  const enterX = useRef(new Animated.Value(0)).current;
  const stageX = useRef(Animated.add(sheetTranslateX, enterX)).current;
  const dirRef = useRef<'fwd' | 'back'>('fwd');
  const backingRef = useRef(false);
  /** Set right before a programmatic leave so the beforeRemove guard lets it through. */
  const allowLeaveRef = useRef(false);

  // The wizard owns back/swipe; the native stack gesture would pop the whole route instead of one step.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: false });
  }, [navigation]);

  // ---- catalog + resume --------------------------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    setCatalogError(null);
    getRoadCatalog()
      .then((c) => {
        if (!cancelled) setCatalog(c);
      })
      .catch((err: unknown) => {
        if (!cancelled) setCatalogError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [catalogAttempt]);

  useEffect(() => {
    if (mode !== 'onboarding') return;
    let cancelled = false;
    void loadRoadOnboarding().then((saved) => {
      if (cancelled) return;
      if (saved) {
        setDraft(saved.draft);
        // Picked areas are not saved: an older (or restarted) "weakest" step has none, so it starts at the areas page.
        setScreen(saved.screen === 'weakest' ? 'weak_areas' : saved.screen);
      }
      setRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  // ---- sequence ----------------------------------------------------------------------------------------------

  /** R Score questions from the server catalog by key (onboarding only; migrated / switched ask none). */
  const evalByKey = useMemo(() => {
    const map = new Map<string, EvalQuestion>();
    if (mode === 'onboarding' && catalog) for (const q of catalog.eval_questions) map.set(q.key, q);
    return map;
  }, [mode, catalog]);
  /** The two pop-ups on the personalizing screen, indexed by row (0-based); null = no pop-up on that row. */
  const popupQuestions = useMemo(
    () => Array.from({ length: POPUP_ROW_COUNT }, (_, i) => evalByKey.get(POPUP_ROW_KEYS[i + 1] ?? '') ?? null),
    [evalByKey],
  );
  /** The two normal question pages after "Are you healthy right now?". */
  const evalPages = useMemo(() => EVAL_PAGE_KEYS.filter((key) => evalByKey.has(key)), [evalByKey]);
  const hasMeets = draft.meets.length > 0;
  const sequence = useMemo(
    () => buildSequence({ mode, startWithEventPrompt, hasMeets, evalPages }),
    [mode, startWithEventPrompt, hasMeets, evalPages],
  );
  const index = resolveIndex(sequence, screen);
  const current = sequence[index] ?? initialScreen;
  const stepKey = current.split(':')[0];

  const indexRef = useRef(index);
  indexRef.current = index;
  const sequenceRef = useRef(sequence);
  sequenceRef.current = sequence;
  const weakAreasRef = useRef(weakAreas);
  weakAreasRef.current = weakAreas;

  // Resume: remember where the athlete is (onboarding only, it is the one pre-signup flow).
  useEffect(() => {
    if (mode !== 'onboarding' || !restored || !catalog) return;
    void saveRoadOnboarding({ screen: current, draft });
  }, [mode, restored, catalog, current, draft]);

  // ---- navigation --------------------------------------------------------------------------------------------

  const exit = useCallback(() => {
    allowLeaveRef.current = true;
    if (onExit) {
      onExit();
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)' as any);
    }
  }, [onExit, router]);

  const goNext = useCallback(() => {
    const next = sequenceRef.current[indexRef.current + 1];
    if (!next) return;
    dirRef.current = 'fwd';
    setScreen(next);
  }, []);

  const slideOut = useCallback(
    (then: () => void) => {
      sheetTranslateX.setValue(0);
      Animated.timing(sheetTranslateX, {
        toValue: Dimensions.get('window').width,
        duration: 300,
        useNativeDriver: true,
        easing: Easing.out(Easing.cubic),
      }).start(({ finished }) => {
        if (!finished) {
          backingRef.current = false;
          return;
        }
        then();
      });
    },
    [sheetTranslateX],
  );

  const runBack = useCallback(() => {
    if (indexRef.current <= 0 || backingRef.current) return;
    backingRef.current = true;
    dirRef.current = 'back';
    slideOut(() => {
      const seq = sequenceRef.current;
      let target = indexRef.current - 1;
      // Going back never replays the zoom animation or the personalizing screen.
      while (isTransient(seq[target]) && target > 0) target -= 1;
      // Picked areas are not saved across a restart; without them the topics page has nothing to show.
      if (seq[target] === 'weakest' && weakAreasRef.current.length === 0) target = Math.max(0, target - 1);
      setScreen(seq[target] ?? seq[0]);
    });
  }, [slideOut]);

  const handleBack = useCallback(() => {
    if (indexRef.current > 0) {
      runBack();
    } else {
      slideOut(exit);
    }
  }, [runBack, slideOut, exit]);

  useEffect(() => {
    return navigation.addListener('beforeRemove', (e) => {
      // Only guard while this screen is the one in front; when it is buried under the paywall or signup,
      // a parent navigation (e.g. finishing onboarding) must be free to remove it.
      if (allowLeaveRef.current || indexRef.current <= 0 || !navigation.isFocused()) return;
      e.preventDefault();
      runBack();
    });
  }, [navigation, runBack]);

  const swipeBackPan = useWizardSwipeBackRight(
    () => true,
    () => {
      if (indexRef.current <= 0) exit();
      else runBack();
    },
  );

  // Same 380 ms fade as onboarding-intake. Layout effect so the new step never shows for a frame at full opacity.
  useLayoutEffect(() => {
    backingRef.current = false;
    fade.setValue(0);
    const forward = dirRef.current !== 'back';
    if (!forward) sheetTranslateX.setValue(0);
    enterX.setValue(forward ? 40 : 0);
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 380, useNativeDriver: true }),
      Animated.timing(enterX, { toValue: 0, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    dirRef.current = 'fwd';
  }, [current, fade, sheetTranslateX, enterX]);

  // ---- answers -----------------------------------------------------------------------------------------------

  const hiddenTopics = useMemo(
    () => new Set(draft.level === 'adult' && catalog ? catalog.adult_hidden_topics : []),
    [draft.level, catalog],
  );

  const setLevel = (level: Level) => {
    setDraft((d) => {
      if (level !== 'adult' || !catalog) return { ...d, level };
      // Adults never see the hidden topics, so drop any picked before the level changed.
      const hidden = new Set(catalog.adult_hidden_topics);
      const keptPhrases = d.phrase_texts.filter((text) => {
        const phrase = catalog.phrases.find((p) => p.text === text);
        return !phrase || !hidden.has(phrase.topic);
      });
      return {
        ...d,
        level,
        phrase_texts: keptPhrases,
        struggles: d.struggles.filter((t) => !hidden.has(t)),
        weak_topics: d.weak_topics.filter((t) => !hidden.has(t)),
      };
    });
  };

  const setArea = (area: StruggleArea) => {
    setDraft((d) => {
      if (d.struggle_area === area) return d;
      // Phrases belong to one area; a different area starts clean.
      return { ...d, struggle_area: area, phrase_texts: [], struggles: [] };
    });
  };

  const togglePhrase = (phrase: PhraseOption) => {
    if (!catalog) return;
    setDraft((d) => {
      let texts = d.phrase_texts.includes(phrase.text)
        ? d.phrase_texts.filter((t) => t !== phrase.text)
        : [...d.phrase_texts, phrase.text];
      if (texts.length > MAX_PHRASES) texts = texts.slice(texts.length - MAX_PHRASES);
      const topics = texts
        .map((text) => catalog.phrases.find((p) => p.text === text)?.topic)
        .filter((t): t is string => typeof t === 'string');
      return { ...d, phrase_texts: texts, struggles: uniq(topics) };
    });
  };

  const toggleWeakArea = (area: StruggleArea) => {
    if (!catalog) return;
    const next = weakAreas.includes(area)
      ? weakAreas.filter((a) => a !== area)
      : weakAreas.length >= MAX_WEAK_AREAS
        ? weakAreas
        : [...weakAreas, area];
    if (next === weakAreas) return;
    setWeakAreas(next);
    // Weak topics that no longer belong to a picked area are dropped.
    const allowed = new Set(catalog.areas.filter((a) => next.includes(a.key)).flatMap((a) => a.topics));
    setDraft((d) => ({ ...d, weak_topics: d.weak_topics.filter((t) => allowed.has(t)) }));
  };

  const toggleWeak = (topic: string) => {
    setDraft((d) => {
      let topics = d.weak_topics.includes(topic) ? d.weak_topics.filter((t) => t !== topic) : [...d.weak_topics, topic];
      if (topics.length > MAX_WEAK_TOPICS) topics = topics.slice(topics.length - MAX_WEAK_TOPICS);
      return { ...d, weak_topics: topics };
    });
  };

  const selectEvent = (group: EventGroup, event: string) => {
    setEventError(null);
    setDraft((d) => ({ ...d, event_group: group, event }));
  };

  const setMeets = (meets: MeetInput[]) => setDraft((d) => ({ ...d, meets }));

  /** An R Score answer: a question page (Continue advances) or a personalizing pop-up (the screen resumes by itself). */
  const answerEval = (key: string, value: number) => {
    setDraft((d) => ({ ...d, eval: { ...d.eval, [key]: value } }));
  };

  // ---- preview / finish ----------------------------------------------------------------------------------------

  const today = getDeviceLocalCalendarYmd();
  const setupMode: SetupRequest['mode'] = mode;
  const previewAnswers = useMemo(
    () => buildSetupAnswers({ ...draft, meets: draft.meets.filter((m) => m.date >= today) }, setupMode),
    [draft, setupMode, today],
  );
  // Starts while the personalizing screen plays so the zoom and plan steps are usually ready.
  const preview = usePreview(previewAnswers, stepKey === 'personalizing' || stepKey === 'zoom' || stepKey === 'plan');

  const handleNotDistance = async () => {
    if (eventBusy) return;
    setEventBusy(true);
    setEventError(null);
    try {
      const res = await answerRoadEvent({ runs_distance: false });
      setRoadResponse(res.road);
      allowLeaveRef.current = true;
      router.replace('/(tabs)' as any);
    } catch (err) {
      setEventError(errorMessage(err));
      setEventBusy(false);
    }
  };

  const handlePlanContinue = async () => {
    if (startBusy) return;
    const answers = buildSetupAnswers({ ...draft, meets: draft.meets.filter((m) => m.date >= today) }, setupMode);
    if (!answers || !draft.event) return;
    const request: SetupRequest = { mode: setupMode, answers };
    setStartError(null);
    setStartBusy(true);
    try {
      if (mode === 'onboarding') {
        await onOnboardingContinue?.({ request, event: draft.event });
        setStartBusy(false);
        return;
      }
      const res = await setupRoad(request);
      setRoadResponse(res.road);
      await clearRoadOnboarding();
      allowLeaveRef.current = true;
      router.replace('/(tabs)' as any);
    } catch (err) {
      setStartError(errorMessage(err));
      setStartBusy(false);
    }
  };

  // ---- render ------------------------------------------------------------------------------------------------

  const progress =
    mode === 'onboarding'
      ? getRoadOnboardingProgress(index, sequence.length)
      : { step: index + 1, total: sequence.length };

  const renderStep = () => {
    if (!catalog) return null;
    switch (stepKey) {
      case 'intro':
        return <IntroStep onContinue={goNext} />;
      case 'meet_zoe':
        return <MeetZoeStep onContinue={goNext} />;
      case 'event':
        return (
          <EventStep
            catalog={catalog}
            eventGroup={draft.event_group}
            event={draft.event}
            onSelect={selectEvent}
            onContinue={goNext}
            showNotDistanceRow={mode === 'migrated' && startWithEventPrompt}
            onNotDistance={handleNotDistance}
            notDistanceBusy={eventBusy}
            error={eventError}
          />
        );
      case 'level':
        return <LevelStep level={draft.level} onLevel={setLevel} onContinue={goNext} />;
      case 'health':
        return (
          <HealthStep
            health={draft.health}
            onHealth={(health) => setDraft((d) => ({ ...d, health }))}
            onContinue={goNext}
          />
        );
      case 'eval': {
        const question = evalByKey.get(current.split(':')[1] ?? '');
        if (!question) return null;
        return <EvalQuestionStep question={question} value={draft.eval[question.key]} onAnswer={answerEval} onContinue={goNext} />;
      }
      case 'area':
        return <AreaStep areas={catalog.areas} selected={draft.struggle_area} onSelect={setArea} onContinue={goNext} />;
      case 'phrases': {
        const area = catalog.areas.find((a) => a.key === draft.struggle_area);
        const phrases = catalog.phrases.filter((p) => area?.topics.includes(p.topic) && !hiddenTopics.has(p.topic));
        return (
          <PhrasesStep
            phrases={phrases}
            selected={draft.phrase_texts}
            onToggle={togglePhrase}
            onContinue={goNext}
            required={phrases.length > 0}
          />
        );
      }
      case 'weak_areas':
        return (
          <WeakAreasStep areas={catalog.areas} selected={weakAreas} onToggle={toggleWeakArea} onContinue={goNext} />
        );
      case 'weakest': {
        const areas = catalog.areas.filter((a) => weakAreas.includes(a.key)).map((a) => ({ ...a, topics: a.topics.filter((t) => !hiddenTopics.has(t)) }));
        return <WeakestStep areas={areas} selected={draft.weak_topics} onToggle={toggleWeak} onContinue={goNext} />;
      }
      case 'meets':
        return <MeetsStep meets={draft.meets} onChange={setMeets} onContinue={goNext} onSkip={goNext} />;
      case 'personalizing':
        return (
          <PersonalizingStep
            draft={draft}
            questions={popupQuestions}
            showTrust={mode === 'onboarding'}
            onAnswer={answerEval}
            onDone={goNext}
          />
        );
      case 'zoom':
        return (
          <ZoomStep
            preview={preview.state}
            eventGroup={draft.event_group}
            onRetry={preview.retry}
            onContinue={goNext}
          />
        );
      case 'plan':
        return (
          <PlanStep
            mode={mode}
            draft={draft}
            areas={catalog.areas}
            preview={preview.state}
            onRetryPreview={preview.retry}
            onContinue={handlePlanContinue}
            busy={startBusy}
            error={startError}
          />
        );
      default:
        return null;
    }
  };

  let body: ReactNode;
  if (catalogError && !catalog) {
    body = (
      <View style={styles.center}>
        <Text style={styles.errorTitle}>Could not load your road setup</Text>
        <Text style={styles.errorBody}>{catalogError}</Text>
        <View style={styles.retry}>
          <PrimaryButton label="Try again" onPress={() => setCatalogAttempt((n) => n + 1)} />
          <TextLinkButton label="Back" onPress={handleBack} />
        </View>
      </View>
    );
  } else if (!catalog || !restored) {
    body = (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accentLight} />
      </View>
    );
  } else {
    body = (
      <Animated.View style={[styles.inner, { opacity: fade, transform: [{ translateX: stageX }] }]}>
        <View key={current} style={styles.inner}>
          {renderStep()}
        </View>
      </Animated.View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ProgressBar step={progress.step} total={progress.total} onBack={handleBack} />
      <View style={styles.swipeArea} {...swipeBackPan}>
        {body}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  swipeArea: { flex: 1 },
  inner: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl },
  errorTitle: { fontSize: 20, fontWeight: '800', color: colors.white, textAlign: 'center' },
  errorBody: { marginTop: spacing.sm, fontSize: 15, color: colors.textSecondary, textAlign: 'center' },
  retry: { alignSelf: 'stretch', marginTop: spacing.lg },
});
