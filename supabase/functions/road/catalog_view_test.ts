import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AREAS, STRUGGLES, SUBJECTS } from "../_shared/road/catalog.ts";
import { areaOfSubject, buildCatalog, isEventOfGroup } from "./catalog_view.ts";
import { EVAL_VERSION } from "./rscore.ts";

Deno.test("catalog: event groups are exactly the PRD lists", () => {
  const c = buildCatalog();
  assertEquals(c.event_groups, [
    { key: "cross_country", label: "Cross country", events: ["5K", "6K", "8K", "10K"] },
    {
      key: "track_distance",
      label: "Track distance",
      events: ["800 m", "1500 m", "1600 m", "Steeplechase", "3000 m", "3200+"],
    },
    { key: "marathon_beyond", label: "Marathon and beyond", events: ["Half marathon", "Marathon", "Ultra", "Trail"] },
    { key: "for_the_love", label: "For the love of it", events: ["Run club", "Fitness", "A first 5K", "Coming back"] },
  ]);
});

Deno.test("catalog: areas, phrases, topics, hidden topics, eval", () => {
  const c = buildCatalog();
  assertEquals(c.areas.map((a) => [a.key, a.label]), [
    ["before_races", "Before races"],
    ["during_races", "During races"],
    ["believing", "Confidence"],
    ["training_life", "Training"],
  ]);
  assertEquals(c.areas.map((a) => a.topics), AREAS.map((a) => [...a[1]]));
  assertEquals(c.phrases.length, STRUGGLES.length);
  assertEquals(c.phrases[0], { text: "I don't know what I am working toward", topic: "Goals" });
  assertEquals(c.topics, [...SUBJECTS]);
  assertEquals(c.topics.length, 14);
  assertEquals(c.adult_hidden_topics, ["Student-Athlete Balance"]);
  assertEquals(c.eval_version, EVAL_VERSION);
  assertEquals(c.eval_questions.length, 4);
  assertEquals(Object.keys(c.eval_questions[0]).sort(), ["key", "options", "text"]); // no feeds/reverse leak
  assertEquals(c.eval_questions[0].options.length, 5);
});

Deno.test("catalog: every topic is in exactly one area", () => {
  for (const t of SUBJECTS) assertEquals(areaOfSubject(t) !== null, true, t);
  assertEquals(areaOfSubject("Core"), null);
  assertEquals(areaOfSubject("Nerves"), { key: "before_races", label: "Before races" });
  assertEquals(areaOfSubject("Mindfulness"), { key: "training_life", label: "Training" });
  assertEquals(areaOfSubject("Confidence"), { key: "believing", label: "Confidence" });
});

Deno.test("catalog: isEventOfGroup", () => {
  assertEquals(isEventOfGroup("cross_country", "5K"), true);
  assertEquals(isEventOfGroup("cross_country", "800 m"), false);
  assertEquals(isEventOfGroup("track_distance", "3200+"), true);
  assertEquals(isEventOfGroup("track_distance", "5000 m"), false);
  assertEquals(isEventOfGroup("for_the_love", "Fitness"), true);
});
