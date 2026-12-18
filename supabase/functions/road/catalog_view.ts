// The server-driven catalog for GET /road/status: what onboarding and setup show.
// Pure: built from the engine catalog and the draft-1 R Score questions.

import { AREAS, STRUGGLES, SUBJECTS } from "../_shared/road/catalog.ts";
import { EVAL_QUESTIONS, EVAL_VERSION } from "./rscore.ts";
import type { EventGroup, EventGroupOption, RoadCatalog, StruggleArea } from "./types.ts";

export const EVENT_GROUPS: readonly EventGroupOption[] = [
  { key: "cross_country", label: "Cross country", events: ["5K", "6K", "8K", "10K"] },
  {
    key: "track_distance",
    label: "Track distance",
    events: ["800 m", "1500 m", "1600 m", "Steeplechase", "3000 m", "3200 m", "5000 m", "10,000 m"],
  },
  { key: "marathon_beyond", label: "Marathon and beyond", events: ["Half marathon", "Marathon", "Ultra", "Trail"] },
  { key: "for_the_love", label: "For the love of it", events: ["Run club", "Fitness", "A first 5K", "Coming back"] },
];

export const EVENT_GROUP_KEYS: readonly EventGroup[] = EVENT_GROUPS.map((g) => g.key);

/** True when `event` is one of the sub-events of `group`. */
export function isEventOfGroup(group: EventGroup, event: string): boolean {
  const g = EVENT_GROUPS.find((x) => x.key === group);
  return g !== undefined && g.events.includes(event);
}

const AREA_KEY_BY_LABEL: Readonly<Record<string, StruggleArea>> = {
  "Before races": "before_races",
  "During races": "during_races",
  "Believing in myself": "believing",
  "Training and everyday life": "training_life",
};

/** What the app shows for each area (the engine's own AREAS labels are unchanged). */
const AREA_DISPLAY_LABEL: Readonly<Record<StruggleArea, string>> = {
  before_races: "Before races",
  during_races: "During races",
  believing: "Confidence",
  training_life: "Training",
};

export const ADULT_HIDDEN_TOPICS: readonly string[] = ["Student-Athlete Balance"];

/** The area (key + display label) a topic belongs to; null for Core or an unknown subject. */
export function areaOfSubject(subject: string): { key: StruggleArea; label: string } | null {
  for (const [label, topics] of AREAS) {
    if (topics.includes(subject)) {
      const key = AREA_KEY_BY_LABEL[label];
      return { key, label: AREA_DISPLAY_LABEL[key] };
    }
  }
  return null;
}

export function buildCatalog(): RoadCatalog {
  return {
    event_groups: EVENT_GROUPS.map((g) => ({ key: g.key, label: g.label, events: [...g.events] })),
    areas: AREAS.map(([label, topics]) => {
      const key = AREA_KEY_BY_LABEL[label];
      return { key, label: AREA_DISPLAY_LABEL[key], topics: [...topics] };
    }),
    phrases: STRUGGLES.map(([text, topic]) => ({ text, topic })),
    topics: [...SUBJECTS],
    adult_hidden_topics: [...ADULT_HIDDEN_TOPICS],
    eval_version: EVAL_VERSION,
    eval_questions: EVAL_QUESTIONS.map((q) => ({
      key: q.key,
      text: q.text,
      options: q.options.map((o) => ({ value: o.value, label: o.label })),
    })),
  };
}
