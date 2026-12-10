// Data model. Personal records carry profileId; shared household records carry householdId.
// Canonical units: cm and kg. Dates: local "YYYY-MM-DD".

export type ISODate = string;
export type MealPattern = "one_main" | "earlier_plus_dinner";
export type MeasurementKind = "waist" | "weight";
export type WorkoutType = "indoor_ride" | "outdoor_ride" | "treadmill_walk" | "strength";
export type MealSlot = "earlier" | "main" | "dinner" | "snack" | "drink";

export interface PlanDay {
  type: WorkoutType | "rest";
  minutes: number;
  title: string;
  /** Short how-to lines, e.g. strength exercises with sets × reps. */
  details: string[];
}

export type Cuisine = "Chinese" | "Japanese" | "Thai" | "Korean" | "Vietnamese" | "Other";

interface Stamped {
  createdAt: number;
  updatedAt: number;
}

export interface Profile extends Stamped {
  profileId: string;
  householdId: string;
  displayName: string;
  sex?: "male" | "female" | "other";
  heightCm?: number;
  /** Background only; never treated as a measurement. */
  usualWeightRangeKg?: [number, number];
  goals: {
    primary: string;
    strengthPerWeek: number;
    ridesPerWeek?: number;
    notes?: string;
  };
  mealPatternDefault: MealPattern;
  /** Editable weekly exercise plan, index 0 = Monday. Missing = use DEFAULT_EXERCISE_PLAN. */
  exercisePlan?: PlanDay[];
  /** Self-reported context, not a diagnosis. Personal. */
  healthContext: string[];
  foodNotes: string[];
  units: { length: "cm" | "in"; weight: "kg" | "lb" };
}

export interface Measurement extends Stamped {
  id: string;
  profileId: string;
  kind: MeasurementKind;
  value: number; // cm or kg
  date: ISODate;
  note?: string;
}

export interface Workout extends Stamped {
  id: string;
  profileId: string;
  type: WorkoutType;
  date: ISODate;
  minutes: number;
  distanceKm?: number;
  note?: string;
}

export interface Estimate {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fibreG?: number | null;
}

export interface MealLog extends Stamped {
  id: string;
  profileId: string;
  date: ISODate;
  slot: MealSlot;
  title: string;
  recipeId?: string;
  portion?: string;
  liked?: boolean | null;
  hungryLater?: boolean | null;
  /** Always an estimate when present. */
  estimate?: Estimate | null;
  note?: string;
}

export interface DayPlan extends Stamped {
  id: string; // `${profileId}:${date}`
  profileId: string;
  date: ISODate;
  pattern: MealPattern;
  planned: { slot: "earlier" | "main" | "dinner"; title: string; recipeId?: string; notes?: string }[];
}

export interface PantryItem extends Stamped {
  id: string;
  householdId: string;
  scope: "shared" | "personal";
  ownerProfileId?: string;
  name: string;
  isLeftover: boolean;
}

export interface RecipeIngredient {
  name: string;
  amount: string;
  optional?: boolean;
}

export interface Recipe extends Stamped {
  id: string;
  householdId: string;
  scope: "shared";
  source: "starter" | "ai" | "user";
  title: string;
  summary: string;
  cuisine?: Cuisine;
  mealType: "main" | "smaller";
  /** Normalised ingredient keys used for pantry matching. */
  keyIngredients: string[];
  ingredients: RecipeIngredient[];
  prepMinutes: number;
  steps: string[];
  swaps: string[];
  /** Per-person portions so one dinner can serve a household. */
  portions: { who: string; amount: string }[];
  estimate?: Estimate | null;
  tags: string[];
}

export interface Favourite extends Stamped {
  id: string;
  profileId: string;
  recipeId: string;
}

export interface Preference extends Stamped {
  id: string;
  profileId: string;
  key: string;
  label: string;
  value: string;
  /** Only preferences marked shared may be used in another household member's meal planning. */
  shareWithHousehold: boolean;
  source: "you" | "ai_confirmed";
}

export interface ChatMessage extends Stamped {
  id: string;
  profileId: string;
  role: "user" | "assistant";
  content: string;
  followUpQuestion?: string | null;
  assumptions?: string[];
  evidence?: { id: string; kind: string; label: string; date?: string }[];
  proposalIds?: string[];
  mealOptions?: import("../../shared/ai").MealOption[];
  source?: "claude" | "mock" | "local";
  error?: boolean;
}

export interface ProposalRecord extends Stamped {
  id: string;
  profileId: string;
  chatMessageId: string;
  type: string;
  summary: string;
  payload: unknown;
  status: "pending" | "accepted" | "rejected" | "failed";
  resolvedAt?: number;
  failureReason?: string;
}

export interface MetaRow {
  key: string;
  value: unknown;
}
