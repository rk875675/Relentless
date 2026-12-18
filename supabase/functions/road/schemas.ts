// Strict request schemas for every `road` body (docs/PRD_zoe_road.md section 9).
// Every object is .strict(): unknown keys are rejected, never silently dropped.

import { z } from "https://esm.sh/zod@3";
import { SUBJECTS } from "../_shared/road/catalog.ts";
import { isYmd } from "../_shared/road/dates.ts";
import { isEventOfGroup } from "./catalog_view.ts";
import { EVAL_KEYS } from "./rscore.ts";

const YmdSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date")
  .refine(isYmd, "Invalid date");

const MeetKindSchema = z.enum(["meet", "time_trial"]);
const MeetResultSchema = z.enum(["great", "not_my_best", "bad"]);
const LevelSchema = z.enum(["high_school", "college", "adult"]);
const HealthSchema = z.enum(["healthy", "injured"]);
const StruggleAreaSchema = z.enum(["before_races", "during_races", "believing", "training_life"]);
const EventGroupSchema = z.enum(["cross_country", "track_distance", "marathon_beyond", "for_the_love"]);
const SourceSchema = z.enum(["onboarding", "migrated", "switched"]);

/** 1-80 chars after trimming, or null. */
const NameSchema = z.string().trim().min(1).max(80).nullable();

/** Up to 2000 chars or null; blank text is stored as null. */
const FreeTextSchema = z
  .string()
  .max(2000)
  .nullable()
  .transform((s) => (s === null || s.trim().length === 0 ? null : s.trim()));

const TopicSchema = z.string().refine((t) => SUBJECTS.includes(t), "Unknown topic");
const TopicListSchema = z.array(TopicSchema).max(2);
/** "Which of these are you weakest at?" allows up to 3. */
const WeakTopicListSchema = z.array(TopicSchema).max(3);

const HardDaysSchema = z
  .array(z.number().int().min(0).max(6))
  .max(7)
  .refine((a) => new Set(a).size === a.length, "Duplicate days");

// R Score answers: integers 1-5, keyed by the draft-1 question keys. Missing keys are allowed
// (scored as 3). Unknown keys are rejected.
const EvalSchema = z
  .object(
    Object.fromEntries(EVAL_KEYS.map((k) => [k, z.number().int().min(1).max(5).optional()])),
  )
  .strict()
  .nullable();

export const MeetInputSchema = z
  .object({ kind: MeetKindSchema, name: NameSchema, date: YmdSchema })
  .strict();

export const MeetPatchSchema = z
  .object({ kind: MeetKindSchema.optional(), name: NameSchema.optional(), date: YmdSchema.optional() })
  .strict()
  .refine((p) => p.kind !== undefined || p.name !== undefined || p.date !== undefined, "Nothing to update");

export const SetupAnswersSchema = z
  .object({
    event_group: EventGroupSchema,
    event: z.string().min(1).max(40),
    level: LevelSchema.nullable(),
    health: HealthSchema.nullable(),
    struggle_area: StruggleAreaSchema.nullable(),
    struggles: TopicListSchema,
    weak_topics: WeakTopicListSchema,
    eval: EvalSchema,
    meets: z.array(MeetInputSchema).max(20),
  })
  .strict()
  .refine((a) => isEventOfGroup(a.event_group, a.event), {
    message: "Event does not belong to the group",
    path: ["event"],
  });

export const SetupRequestSchema = z.object({ mode: SourceSchema, answers: SetupAnswersSchema }).strict();
/** Current M/A/C of an existing athlete: each 0-100, rounded to an integer. */
const StartScoresSchema = z
  .object({
    mindfulness: z.number().min(0).max(100).transform(Math.round),
    acceptance: z.number().min(0).max(100).transform(Math.round),
    commitment: z.number().min(0).max(100).transform(Math.round),
  })
  .strict();

export const PreviewRequestSchema = z
  .object({ answers: SetupAnswersSchema, start: StartScoresSchema.nullable().optional() })
  .strict();
export const EventRequestSchema = z.object({ runs_distance: z.boolean() }).strict();

export const FinishSetupRequestSchema = z
  .object({
    hard_days: HardDaysSchema,
    transition: z.boolean(),
    big_meet_id: z.string().uuid().nullable(),
  })
  .strict();

export const ReflectionInputSchema = z
  .object({ result: MeetResultSchema, went_well: FreeTextSchema, was_hard: FreeTextSchema })
  .strict();

export const AnswersRequestSchema = z
  .object({
    lesson_id: z.string().uuid(),
    answers: z
      .array(
        z
          .object({
            block_index: z.number().int().min(0).max(99),
            block_type: z.string().min(1).max(40),
            answer: z.string().min(1).max(4000),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();

export const MeetIdSchema = z.string().uuid();

export type SetupRequestBody = z.infer<typeof SetupRequestSchema>;
export type PreviewRequestBody = z.infer<typeof PreviewRequestSchema>;
export type SetupAnswersBody = z.infer<typeof SetupAnswersSchema>;
export type MeetInputBody = z.infer<typeof MeetInputSchema>;
export type MeetPatchBody = z.infer<typeof MeetPatchSchema>;
export type EventRequestBody = z.infer<typeof EventRequestSchema>;
export type FinishSetupRequestBody = z.infer<typeof FinishSetupRequestSchema>;
export type ReflectionInputBody = z.infer<typeof ReflectionInputSchema>;
export type AnswersRequestBody = z.infer<typeof AnswersRequestSchema>;
