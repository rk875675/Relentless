// One component for every road setup path (docs/PRD_zoe_road.md sections 2 and 3):
//   onboarding: meet_zoe -> event -> rscore -> level -> health -> eval:refocus_mid_run -> pain -> eval:do_the_work -> study -> area -> phrases -> gain? -> weak_areas -> weakest -> meets -> personalizing (2 R Score pop-ups, rows 2 and 4) -> zoom? -> plan
//   migrated:   intro -> meet_zoe -> event -> level -> health -> area -> phrases -> weak_areas -> weakest -> meets -> personalizing -> zoom? -> plan
//               (Track & Field prompt: event -> intro -> meet_zoe -> level -> ...)
//   switched:   meet_zoe -> event -> level -> health -> area -> phrases -> weak_areas -> weakest -> meets -> personalizing -> zoom? -> plan
// Look, progress bar, animations and back handling follow app/(onboarding)/onboarding-intake.tsx.

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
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
  normalizeDraftEvent,
  saveRoadOnboarding,
  type RoadDraft,
} from '@/lib/road/onboarding';
import { setRoadResponse } from '@/lib/road/state';
import type { EvalQuestion, EventGroup, Health, Level, MeetInput, PhraseOption, RoadCatalog, SetupRequest, StruggleArea } from '@/lib/road/types';
import { colors, spacing } from '@/lib/theme';
import { useWizardSwipeBackRight } from '@/lib/use-wizard-swipe-back';
import { AreaStep } from './AreaStep';
import { EvalQuestionStep } from './EvalQuestionStep';
import { EventStep, type EventStepHandle } from './EventStep';
import { GainStep } from './GainStep';
import { HealthStep } from './HealthStep';
import { IntroStep } from './IntroStep';
import { LevelStep } from './LevelStep';
import { MeetsStep } from './MeetsStep';
import { MeetZoeStep } from './MeetZoeStep';
import { PainStep } from './PainStep';
import { PersonalizingStep } from './PersonalizingStep';
import { PhrasesStep, MAX_PHRASES } from './PhrasesStep';
import { courseOf } from './plan/planModel';
import { PlanStep } from './PlanStep';
import { ScoreIntroStep } from './ScoreIntroStep';
import { ScoreMystery } from './ScoreMystery';
import { StudyStep } from './StudyStep';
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

/** R Score questions asked as normal pages (onboarding only), after "Are you healthy right now?" ("Sound familiar?" between them). */
const EVAL_PAGE_KEYS = ['refocus_mid_run', 'do_the_work'] as const;
/** R Score questions asked as pop-ups on the personalizing screen, by row (1-based): row 2 and row 4. */
const POPUP_ROW_KEYS: Record<number, string> = { 2: 'hard_feelings_stay', 4: 'after_bad_race' };
const POPUP_ROW_COUNT = 4;

function buildSequence(opts: {
  mode: FlowMode;
  startWithEventPrompt: boolean;
  hasMeets: boolean;
  hasPhrases: boolean;
  evalPages: string[];
}): string[] {
  // Onboarding only: a screen to look at between the questions ("Sound familiar?" between the R Score pages, the
  // study after them, what changes once they have picked a phrase).
  const onboarding = opts.mode === 'onboarding';
  const evalPage = (key: string) => (opts.evalPages.includes(key) ? [`eval:${key}`] : []);
  const tail = [
    'level',
    'health',
    ...(onboarding ? [...evalPage('refocus_mid_run'), 'pain', ...evalPage('do_the_work'), 'study'] : []),
    'area',
    'phrases',
    ...(onboarding && opts.hasPhrases ? ['gain'] : []),
    'weak_areas',
    'weakest',
    'meets',
    'personalizing',
    ...(opts.hasMeets ? ['zoom'] : []),
    'plan',
  ];
  if (opts.mode === 'onboarding') return ['meet_zoe', 'event', 'rscore', ...tail];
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
  // The zoom screen only exists with a meet; "what changes" only with a picked phrase.
  if (screen === 'zoom') return Math.max(0, sequence.indexOf('plan'));
  if (screen === 'gain') return Math.max(0, sequence.indexOf('weak_areas'));
  return 0;
}

/** How long the current step takes to leave on Continue (ms) and how far it drifts left (pt). */
const LEAVE_MS = 170;
const LEAVE_DX = 28;
/** Going back, the current step slides off to the right (same as onboarding-intake). */
const BACK_MS = 300;
/** How long a new step takes to enter (ms) and how far it travels in from the right (pt). */
const ENTER_MS = 380;
const ENTER_DX = 40;
/** Continue is ignored this soon after a step appears (ms). */
const MIN_STEP_MS = 300;

type StepHandle = {
  /** Animates the step out; `done` runs once it is fully out (never if it is interrupted by unmounting). */
  leave: (dir: 'fwd' | 'back', done: () => void) => void;
};

/**
 * One step with its own animated values (the parent keys it per transition). It mounts invisible and fades in,
 * sliding in from the right going forward; `leave` animates it out before the parent swaps in the next step.
 * The values are never reused or reset with setValue: on Fabric a value that finished a native animation is
 * committed at its end value, so a reset written straight to the native view can be overwritten and stay hidden.
 */
function StepTransition({ back, handleRef, children }: { back: boolean; handleRef: Ref<StepHandle>; children: ReactNode }) {
  const fade = useRef(new Animated.Value(0)).current;
  const x = useRef(new Animated.Value(back ? 0 : ENTER_DX)).current;
  const running = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    const enter = Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: ENTER_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(x, { toValue: 0, duration: ENTER_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    running.current = enter;
    enter.start();
    return () => enter.stop();
  }, [fade, x]);

  useImperativeHandle(
    handleRef,
    () => ({
      leave: (dir, done) => {
        running.current?.stop();
        const out =
          dir === 'fwd'
            ? Animated.parallel([
                Animated.timing(fade, { toValue: 0, duration: LEAVE_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }),
                Animated.timing(x, { toValue: -LEAVE_DX, duration: LEAVE_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }),
              ])
            : Animated.timing(x, {
                toValue: Dimensions.get('window').width,
                duration: BACK_MS,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
              });
        running.current = out;
        out.start(({ finished }) => {
          if (finished) done();
        });
      },
    }),
    [fade, x],
  );

  return <Animated.View style={[styles.inner, { opacity: fade, transform: [{ translateX: x }] }]}>{children}</Animated.View>;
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

  /** The step on screen (StepTransition). `transition.n` re-keys it on every move, `back` picks how it enters. */
  const stepRef = useRef<StepHandle>(null);
  const eventStepRef = useRef<EventStepHandle>(null);
  const [transition, setTransition] = useState({ n: 0, back: false });
  const backingRef = useRef(false);
  const leavingRef = useRef(false);
  const stepShownAtRef = useRef(0);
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
        const areas = saved.weak_areas ?? [];
        setWeakAreas(areas);
        // Older saves had no weak areas: a restarted "weakest" step then starts at the areas page.
        setScreen(saved.screen === 'weakest' && areas.length === 0 ? 'weak_areas' : saved.screen);
      }
      setRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    if (!catalog) return;
    if (mode === 'onboarding' && !restored) return;
    setDraft((d) => normalizeDraftEvent(d, catalog));
  }, [catalog, restored, mode]);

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
  const hasPhrases = draft.phrase_texts.length > 0;
  const sequence = useMemo(
    () => buildSequence({ mode, startWithEventPrompt, hasMeets, hasPhrases, evalPages }),
    [mode, startWithEventPrompt, hasMeets, hasPhrases, evalPages],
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
    void saveRoadOnboarding({ screen: current, draft, weak_areas: weakAreas });
  }, [mode, restored, catalog, current, draft, weakAreas]);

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

  // Forward: the current step fades and drifts left, then the next one mounts and enters.
  const goNext = useCallback(() => {
    const next = sequenceRef.current[indexRef.current + 1];
    if (!next || leavingRef.current || backingRef.current) return;
    // A second tap of a double tap lands on the new page's Continue (same spot); it must not skip that page.
    if (Date.now() - stepShownAtRef.current < MIN_STEP_MS) return;
    leavingRef.current = true;
    const show = () => {
      setScreen(next);
      setTransition((t) => ({ n: t.n + 1, back: false }));
    };
    if (stepRef.current) stepRef.current.leave('fwd', show);
    else show();
  }, []);

  // Back: the current step slides off to the right, then `then` runs.
  const slideOut = useCallback((then: () => void) => {
    if (stepRef.current) stepRef.current.leave('back', then);
    else then();
  }, []);

  const runBack = useCallback(() => {
    if (eventStepRef.current?.consumeBack()) return;
    if (indexRef.current <= 0 || backingRef.current || leavingRef.current) return;
    backingRef.current = true;
    slideOut(() => {
      const seq = sequenceRef.current;
      let target = indexRef.current - 1;
      // Going back never replays the zoom animation or the personalizing screen.
      while (isTransient(seq[target]) && target > 0) target -= 1;
      // Picked areas are not saved across a restart; without them the topics page has nothing to show.
      if (seq[target] === 'weakest' && weakAreasRef.current.length === 0) target = Math.max(0, target - 1);
      setScreen(seq[target] ?? seq[0]);
      setTransition((t) => ({ n: t.n + 1, back: true }));
    });
  }, [slideOut]);

  const handleBack = useCallback(() => {
    if (eventStepRef.current?.consumeBack()) return;
    if (indexRef.current > 0) {
      runBack();
    } else if (!leavingRef.current) {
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

  const canSwipeForward = () => {
    const key = (sequenceRef.current[indexRef.current] ?? '').split(':')[0];
    const evalKey = sequenceRef.current[indexRef.current] ?? '';
    if (key === 'event') return !!draft.event_group && !!draft.event;
    if (key === 'level') return draft.level !== null;
    if (key === 'health') return draft.health !== null;
    if (key === 'eval') return draft.eval[evalKey.split(':')[1] ?? ''] !== undefined;
    if (key === 'area') return draft.struggle_area !== null;
    if (key === 'phrases') return draft.phrase_texts.length > 0;
    if (key === 'weak_areas') return weakAreasRef.current.length === MAX_WEAK_AREAS;
    if (key === 'meets') return draft.meets.length > 0;
    if (key === 'personalizing' || key === 'zoom') return false;
    return key !== 'plan' || preview.state.status !== 'loading';
  };

  const swipeBackPan = useWizardSwipeBackRight(
    () => true,
    () => {
      if (eventStepRef.current?.consumeBack()) return;
      if (indexRef.current <= 0) exit();
      else runBack();
    },
    {
      canSwipeForward,
      onSwipeForward: () => {
        if (stepKey === 'plan') handlePlanContinue();
        else goNext();
      },
    },
  );

  // The next step is mounted (entering on its own), so Continue and Back work again.
  const stepViewKey = `${current}#${transition.n}`;
  useLayoutEffect(() => {
    backingRef.current = false;
    leavingRef.current = false;
    stepShownAtRef.current = Date.now();
  }, [stepViewKey]);

  // ---- answers -----------------------------------------------------------------------------------------------

  const hiddenTopics = useMemo(
    () => new Set(draft.level === 'adult' && catalog ? catalog.adult_hidden_topics : []),
    [draft.level, catalog],
  );

  // Single-choice pages: tapping the selected answer again unselects it (Continue goes back to disabled).
  const setLevel = (level: Level) => {
    setDraft((d) => {
      if (d.level === level) return { ...d, level: null };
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
      // Phrases belong to one area; a different (or unselected) area starts clean.
      return { ...d, struggle_area: d.struggle_area === area ? null : area, phrase_texts: [], struggles: [] };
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
    // A tap always selects: past the limit the oldest pick drops (same as the phrases and topics pages).
    const next = weakAreas.includes(area) ? weakAreas.filter((a) => a !== area) : [...weakAreas, area].slice(-MAX_WEAK_AREAS);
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

  const selectEvent = (group: EventGroup | null, event: string | null) => {
    setEventError(null);
    setDraft((d) => ({ ...d, event_group: group, event }));
  };

  const setHealth = (health: Health) => setDraft((d) => ({ ...d, health: d.health === health ? null : health }));

  const setMeets = (meets: MeetInput[]) => setDraft((d) => ({ ...d, meets }));

  /** A personalizing pop-up answer (the screen resumes by itself). */
  const answerEval = (key: string, value: number) => {
    setDraft((d) => ({ ...d, eval: { ...d.eval, [key]: value } }));
  };

  /** An R Score question page: tapping the selected answer again unselects it. */
  const toggleEval = (key: string, value: number) => {
    setDraft((d) => {
      if (d.eval[key] !== value) return { ...d, eval: { ...d.eval, [key]: value } };
      const rest = { ...d.eval };
      delete rest[key];
      return { ...d, eval: rest };
    });
  };

  // ---- preview / finish ----------------------------------------------------------------------------------------

  const today = getDeviceLocalCalendarYmd();
  const setupMode: SetupRequest['mode'] = mode;
  const previewAnswers = useMemo(
    () => buildSetupAnswers({ ...draft, meets: draft.meets.filter((m) => m.date >= today) }, setupMode),
    [draft, setupMode, today],
  );
  // Starts while the personalizing screen plays so the zoom and plan steps are usually ready.
  const preview = usePreview(
    previewAnswers,
    stepKey === 'meets' || stepKey === 'personalizing' || stepKey === 'zoom' || stepKey === 'plan',
  );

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

  // Onboarding: after "Meet your R Score" the score stays a "?" in the progress row until the plan reveals it. The first
  // meet shows the same "?" in Road Home's badge spot instead.
  const scoreIntroAt = sequence.indexOf('rscore');
  const showScoreMystery = !!catalog && scoreIntroAt >= 0 && index > scoreIntroAt && stepKey !== 'zoom' && stepKey !== 'plan';
  const evalAnswered = Array.from(evalByKey.keys()).filter((key) => draft.eval[key] !== undefined).length;

  const renderStep = () => {
    if (!catalog) return null;
    switch (stepKey) {
      case 'intro':
        return <IntroStep onContinue={goNext} />;
      case 'meet_zoe':
        return <MeetZoeStep onContinue={goNext} />;
      case 'rscore':
        return <ScoreIntroStep onContinue={goNext} />;
      case 'event':
        return (
          <EventStep
            ref={eventStepRef}
            catalog={catalog}
            eventGroup={draft.event_group}
            event={draft.event}
            onChange={selectEvent}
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
          <HealthStep health={draft.health} onHealth={setHealth} onContinue={goNext} />
        );
      case 'eval': {
        const question = evalByKey.get(current.split(':')[1] ?? '');
        if (!question) return null;
        return (
          <EvalQuestionStep
            question={question}
            value={draft.eval[question.key]}
            onAnswer={toggleEval}
            onContinue={goNext}
          />
        );
      }
      case 'pain':
        return <PainStep phrases={catalog.phrases} onContinue={goNext} />;
      case 'study':
        return <StudyStep onContinue={goNext} />;
      case 'area':
        return (
          <AreaStep
            areas={catalog.areas}
            phrases={catalog.phrases.filter((p) => !hiddenTopics.has(p.topic))}
            selected={draft.struggle_area}
            onSelect={setArea}
            onContinue={goNext}
          />
        );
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
      case 'gain':
        return <GainStep picked={draft.phrase_texts} phrases={catalog.phrases} onContinue={goNext} />;
      case 'weak_areas':
        return (
          <WeakAreasStep areas={catalog.areas} selected={weakAreas} onToggle={toggleWeakArea} onContinue={goNext} />
        );
      case 'weakest': {
        const areas = catalog.areas.filter((a) => weakAreas.includes(a.key)).map((a) => ({ ...a, topics: a.topics.filter((t) => !hiddenTopics.has(t)) }));
        return <WeakestStep areas={areas} selected={draft.weak_topics} onToggle={toggleWeak} onContinue={goNext} />;
      }
      case 'meets':
        return (
          <MeetsStep
            meets={draft.meets}
            course={draft.event_group ? courseOf(draft.event_group) : undefined}
            preview={preview.state}
            onChange={setMeets}
            onContinue={goNext}
            onSkip={goNext}
          />
        );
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
            hideScore={mode === 'onboarding'}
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
      <StepTransition key={stepViewKey} back={transition.back} handleRef={stepRef}>
        {renderStep()}
      </StepTransition>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ProgressBar step={progress.step} total={progress.total} onBack={handleBack} />
      <View style={styles.swipeArea} {...swipeBackPan}>
        {showScoreMystery ? (
          <View style={styles.mystery}>
            <ScoreMystery answered={evalAnswered} />
          </View>
        ) : null}
        {body}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  swipeArea: { flex: 1 },
  mystery: { position: 'absolute', top: 6, right: 16, zIndex: 2 },
  inner: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl },
  errorTitle: { fontSize: 20, fontWeight: '800', color: colors.white, textAlign: 'center' },
  errorBody: { marginTop: spacing.sm, fontSize: 15, color: colors.textSecondary, textAlign: 'center' },
  retry: { alignSelf: 'stretch', marginTop: spacing.lg },
});
