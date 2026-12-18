// Zoe Road API contract (docs/PRD_zoe_road.md section 9).
// Mirrored server-side in supabase/functions/road/types.ts; keep the two identical.

export type Ymd = string; // YYYY-MM-DD, the athlete's local date

export type RoadState = 'off' | 'not_eligible' | 'declined' | 'needs_event' | 'needs_setup' | 'active';
export type RoadSource = 'onboarding' | 'migrated' | 'switched';
export type EventGroup = 'cross_country' | 'track_distance' | 'marathon_beyond' | 'for_the_love';
export type Course = 'marathon' | 'track' | 'xc';
export type Level = 'high_school' | 'college' | 'adult';
export type Health = 'healthy' | 'injured';
export type StruggleArea = 'before_races' | 'during_races' | 'believing' | 'training_life';
export type TopicColor = 'blue' | 'coral' | 'cream' | 'green' | 'gold' | 'grey';
export type MeetKind = 'meet' | 'time_trial';
export type MeetResult = 'great' | 'not_my_best' | 'bad';
export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
export type DayStatus = 'done' | 'missed' | 'free' | 'today_todo' | 'today_done' | 'upcoming';
export type DayKind = 'first' | 'race' | 'weekly' | 'rating' | 'personal' | 'subject' | 'swap' | 'free';

export interface RScore {
  value: number; // round((mindfulness + acceptance + commitment) / 3), 0-100
  mindfulness: number;
  acceptance: number;
  commitment: number;
}

export interface LessonCard {
  id: string | null; // lessons.id; null only if the lesson row is missing
  number: number; // 1-100, the v1 sheet number
  title: string;
  topic: string; // sheet subject, e.g. "Nerves"; "Core" for lessons 1-10
  area: string | null; // e.g. "Before races"; null for Core
  color: TopicColor;
  minutes: number;
  topic_progress: { done: number; total: number } | null; // null for Core
}

export interface Meet {
  id: string;
  kind: MeetKind;
  name: string | null;
  date: Ymd;
  days_until: number; // negative once it has passed
  result: MeetResult | null;
  reflected: boolean;
}

export interface RoadDay {
  date: Ymd;
  day_number: number; // 1 = the road's first day
  weekday: Weekday;
  status: DayStatus;
  kind: DayKind;
  lesson: LessonCard | null;
  meet: Meet | null; // a meet or time trial on this date
}

export interface WeekDay {
  date: Ymd;
  weekday: Weekday;
  status: DayStatus | 'before_start';
}

export interface ToolkitGroup {
  topic: string;
  area: string | null;
  color: TopicColor;
  lessons: { id: string; number: number; title: string; last_done: Ymd }[];
}

export interface OldPack {
  program_id: string;
  title: string;
  day: number;
  total: number;
}

export interface RoadProfileAnswers {
  level: Level | null;
  health: Health | null;
  transition: boolean | null;
  hard_days: number[] | null; // 0 = Mon ... 6 = Sun
  struggle_area: StruggleArea | null;
  struggles: string[]; // topic names
  weak_topics: string[]; // topic names
  big_meet_id: string | null;
}

export interface ActiveRoad {
  source: RoadSource;
  started_on: Ymd;
  day_number: number;
  event_group: EventGroup | null;
  event: string | null;
  course: Course;
  r_score: RScore | null;
  next_meet: Meet | null; // first meet with date >= today
  week: WeekDay[]; // Mon-Sun of the current week
  days: RoadDay[]; // up to 7 past days (not before the start), today, then every day through next_meet (or today + 7 with none)
  today: RoadDay;
  quote: string | null; // today's journal-prompt answer, once today is done
  needs_finish_setup: boolean; // lesson 1 done and Finish your road not answered yet
  pending_reflection: Meet | null; // most recent passed meet (within 7 days) without a reflection
  season_complete: boolean;
  meets: Meet[]; // all, by date
  toolkit: ToolkitGroup[]; // finished road lessons by topic, Zoe's order, Core last
  old_pack: OldPack | null; // migrated/switched users with an unfinished pack
  profile: RoadProfileAnswers;
}

export interface RoadResponse {
  state: RoadState;
  can_switch: boolean; // Profile "Switch to Zoe's road" row
  is_tester: boolean;
  engine_version: string;
  today: Ymd;
  road: ActiveRoad | null; // only when state === 'active'
}

export interface RecalibrationDay {
  date: Ymd;
  weekday: Weekday;
  before: LessonCard | null;
  after: LessonCard | null;
  changed: boolean;
}

export interface Recalibration {
  changed: boolean;
  days: RecalibrationDay[]; // today through the later of the two horizons
}

export interface MutationResponse {
  road: RoadResponse;
  recalibration: Recalibration | null;
  meet?: Meet;
}

// ---- Catalog (GET /road/status), server-driven so wording can change without an app release

export interface EventGroupOption {
  key: EventGroup;
  label: string;
  events: string[];
}

export interface AreaOption {
  key: StruggleArea;
  label: string;
  topics: string[];
}

export interface PhraseOption {
  text: string; // Zoe's phrase
  topic: string;
}

export interface EvalQuestion {
  key: string;
  text: string;
  options: { value: number; label: string }[];
}

export interface RoadCatalog {
  event_groups: EventGroupOption[];
  areas: AreaOption[];
  phrases: PhraseOption[];
  topics: string[]; // the 14 topics in Zoe's order
  adult_hidden_topics: string[]; // hidden from adults ("Student-Athlete Balance")
  eval_version: string;
  eval_questions: EvalQuestion[];
}

export interface RoadStatusResponse {
  enabled: boolean; // global switch only
  engine_version: string;
  catalog: RoadCatalog;
}

// ---- Requests

export interface MeetInput {
  kind: MeetKind;
  name: string | null;
  date: Ymd;
}

export interface SetupAnswers {
  event_group: EventGroup;
  event: string;
  level: Level | null;
  health: Health | null;
  struggle_area: StruggleArea | null;
  struggles: string[]; // up to 2 topic names
  weak_topics: string[]; // up to 3 topic names
  eval: Record<string, number> | null; // R Score answers; ignored for migrated/switched
  meets: MeetInput[]; // up to 20
}

export interface SetupRequest {
  mode: RoadSource;
  answers: SetupAnswers;
}

export interface PreviewRequest {
  answers: SetupAnswers;
  // Existing athletes' current M/A/C (0-100); when absent or null the start comes from the R Score answers.
  start?: { mindfulness: number; acceptance: number; commitment: number } | null;
}

export interface PreviewResponse {
  engine_version: string;
  today: Ymd;
  r_score: RScore;
  first_meet: Meet | null;
  days: RoadDay[]; // Day 1 = today, through the first meet (or today + 7 with none)
  // The R Score if the athlete does every day's lesson. points[0] = Day 1 before any lesson,
  // then one point per preview day (the value after that day's lesson).
  projection: { start: RScore; end: RScore; points: { date: Ymd; value: number }[] };
}

export interface EventRequest {
  runs_distance: boolean;
}

export interface FinishSetupRequest {
  hard_days: number[];
  transition: boolean;
  big_meet_id: string | null;
}

export interface ReflectionInput {
  result: MeetResult;
  went_well: string | null;
  was_hard: string | null;
}

export interface AnswersRequest {
  lesson_id: string;
  answers: { block_index: number; block_type: string; answer: string }[];
}
