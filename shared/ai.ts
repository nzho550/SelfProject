// Shared contract between the PWA and the AI server.
// The server validates model output against these schemas, and the client
// re-validates before it ever offers something as an action.
import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

// ---------- Request ----------

/** A fact the app sends to the AI. `id` lets answers cite their evidence. */
export const EvidenceItem = z.object({
  id: z.string().max(80),
  kind: z.enum(["measurement", "trend", "meal_log", "workout", "drink", "preference", "pantry"]),
  label: z.string().max(200),
  date: z.string().max(20).optional(),
});
export type EvidenceItem = z.infer<typeof EvidenceItem>;

export const AiContext = z.object({
  today: isoDate,
  profile: z.object({
    displayName: z.string().max(60),
    sex: z.string().max(20).optional(),
    heightCm: z.number().optional(),
    usualWeightRangeKg: z.tuple([z.number(), z.number()]).optional(),
    goals: z.array(z.string().max(200)).max(10),
    mealPatternToday: z.enum(["one_main", "earlier_plus_dinner"]),
    healthContext: z.array(z.string().max(300)).max(10),
    units: z.object({ length: z.enum(["cm", "in"]), weight: z.enum(["kg", "lb"]) }),
  }),
  preferences: z.array(z.object({ key: z.string().max(60), label: z.string().max(120), value: z.string().max(300) })).max(60),
  /** App-computed facts (trends, changes). The AI explains them; it does not recompute them. */
  computed: z.array(z.string().max(300)).max(30),
  evidence: z.array(EvidenceItem).max(120),
  pantry: z.array(z.string().max(80)).max(80),
  leftovers: z.array(z.string().max(80)).max(40),
  savedMeals: z.array(z.string().max(120)).max(40),
  /** For shared meal planning later: only preferences other people explicitly shared. */
  householdShared: z
    .array(z.object({ displayName: z.string().max(60), preferences: z.array(z.string().max(200)).max(20) }))
    .max(6)
    .optional(),
});
export type AiContext = z.infer<typeof AiContext>;

export const ChatTurn = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(6000),
});
export type ChatTurn = z.infer<typeof ChatTurn>;

export const AiRequest = z.object({
  mode: z.enum(["chat", "meals"]),
  messages: z.array(ChatTurn).min(1).max(30),
  context: AiContext,
  constraints: z.string().max(500).optional(),
  peopleCount: z.number().int().min(1).max(8).optional(),
});
export type AiRequest = z.infer<typeof AiRequest>;

// ---------- Response ----------

export const MealOption = z.object({
  title: z.string().min(1).max(120),
  summary: z.string().max(300),
  prepMinutes: z.number().int().min(0).max(240),
  ingredientsUsed: z.array(z.string().max(80)).max(20),
  extraIngredients: z.array(z.string().max(80)).max(12),
  portions: z.array(z.object({ who: z.string().max(40), amount: z.string().max(200) })).min(1).max(6),
  steps: z.array(z.string().max(400)).min(1).max(12),
  swaps: z.array(z.string().max(200)).max(8),
  estimate: z
    .object({
      kcal: z.number().nullable(),
      proteinG: z.number().nullable(),
      carbsG: z.number().nullable(),
      fatG: z.number().nullable(),
      fibreG: z.number().nullable(),
    })
    .nullable(),
});
export type MealOption = z.infer<typeof MealOption>;

/** Raw proposal as the model emits it. payloadJson is parsed + validated per type. */
export const RawProposal = z.object({
  type: z.enum([
    "set_preference",
    "correct_measurement",
    "add_measurement",
    "delete_measurement",
    "set_goal",
    "plan_meal",
    "add_pantry",
  ]),
  summary: z.string().max(300),
  payloadJson: z.string().max(4000),
});

export const ProposalPayloads = {
  set_preference: z.object({
    key: z.string().regex(/^[a-z0-9_]{2,60}$/),
    label: z.string().min(1).max(120),
    value: z.string().min(1).max(300),
  }),
  correct_measurement: z.object({
    measurementId: z.string().min(1).max(80),
    kind: z.enum(["waist", "weight"]),
    date: isoDate,
    oldValue: z.number().positive(),
    newValue: z.number().positive(),
    unit: z.enum(["cm", "kg"]),
  }),
  add_measurement: z.object({
    kind: z.enum(["waist", "weight"]),
    date: isoDate,
    value: z.number().positive(),
    unit: z.enum(["cm", "kg"]),
  }),
  delete_measurement: z.object({
    measurementId: z.string().min(1).max(80),
    kind: z.enum(["waist", "weight"]),
    date: isoDate,
    value: z.number().positive(),
  }),
  set_goal: z.object({
    goal: z.enum(["strength_sessions_per_week", "ride_sessions_per_week", "default_meal_pattern"]),
    value: z.union([z.number().int().min(0).max(14), z.enum(["one_main", "earlier_plus_dinner"])]),
  }),
  plan_meal: z.object({
    date: isoDate,
    slot: z.enum(["earlier", "main", "dinner"]),
    title: z.string().min(1).max(120),
    notes: z.string().max(300).optional(),
  }),
  add_pantry: z.object({
    items: z.array(z.string().min(1).max(80)).min(1).max(20),
    leftovers: z.boolean().optional(),
  }),
} as const;

export type ProposalType = keyof typeof ProposalPayloads;
export type ProposalPayload<T extends ProposalType> = z.infer<(typeof ProposalPayloads)[T]>;

export type Proposal = {
  [T in ProposalType]: { type: T; summary: string; payload: ProposalPayload<T> };
}[ProposalType];

/** What the model must return (as JSON). */
export const ModelOutput = z.object({
  reply: z.string().max(4000),
  followUpQuestion: z.string().max(300).nullable(),
  assumptions: z.array(z.string().max(300)).max(8),
  evidenceIds: z.array(z.string().max(80)).max(40),
  proposals: z.array(RawProposal).max(6),
  mealOptions: z.array(MealOption).max(3),
});
export type ModelOutput = z.infer<typeof ModelOutput>;

/** What the server returns to the app after validation. */
export interface AiResponse {
  reply: string;
  followUpQuestion: string | null;
  assumptions: string[];
  evidenceIds: string[];
  proposals: Proposal[];
  mealOptions: MealOption[];
  droppedProposals: number;
  source: "claude" | "mock";
}

/** Parse + validate one raw proposal. Returns null if anything is off. */
export function validateProposal(raw: unknown): Proposal | null {
  const r = RawProposal.safeParse(raw);
  if (!r.success) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(r.data.payloadJson);
  } catch {
    return null;
  }
  return validateTypedProposal({ type: r.data.type, summary: r.data.summary, payload });
}

export function validateTypedProposal(p: { type: string; summary: string; payload: unknown }): Proposal | null {
  if (!(p.type in ProposalPayloads)) return null;
  const type = p.type as ProposalType;
  const parsed = ProposalPayloads[type].safeParse(p.payload);
  if (!parsed.success) return null;
  if (typeof p.summary !== "string" || p.summary.length > 300) return null;
  return { type, summary: p.summary, payload: parsed.data } as Proposal;
}
