import Dexie, { type EntityTable } from "dexie";
import type {
  ChatMessage,
  DayPlan,
  Favourite,
  MealLog,
  Measurement,
  MetaRow,
  PantryItem,
  Preference,
  Profile,
  ProposalRecord,
  Recipe,
  Workout,
} from "./types";
import { RETIRED_STARTER_SLUGS, STARTER_RECIPES } from "../data/starterRecipes";
import { DEFAULT_EXERCISE_PLAN } from "../data/exercisePlan";
import { DIET_PREFS } from "../lib/food";

/** Bump when the schema changes, and add a new db.version(n) block below (never edit old ones). */
export const SCHEMA_VERSION = 1;

export class WaistlineDB extends Dexie {
  meta!: EntityTable<MetaRow, "key">;
  profiles!: EntityTable<Profile, "profileId">;
  measurements!: EntityTable<Measurement, "id">;
  workouts!: EntityTable<Workout, "id">;
  mealLogs!: EntityTable<MealLog, "id">;
  dayPlans!: EntityTable<DayPlan, "id">;
  pantry!: EntityTable<PantryItem, "id">;
  recipes!: EntityTable<Recipe, "id">;
  favourites!: EntityTable<Favourite, "id">;
  preferences!: EntityTable<Preference, "id">;
  chats!: EntityTable<ChatMessage, "id">;
  proposals!: EntityTable<ProposalRecord, "id">;

  constructor(name = "waistline") {
    super(name);
    this.version(1).stores({
      meta: "key",
      profiles: "profileId, householdId",
      measurements: "id, profileId, [profileId+kind+date], [profileId+date]",
      workouts: "id, profileId, [profileId+date]",
      mealLogs: "id, profileId, [profileId+date]",
      dayPlans: "id, profileId, [profileId+date]",
      pantry: "id, householdId, scope, ownerProfileId",
      recipes: "id, householdId, source",
      favourites: "id, profileId, [profileId+recipeId]",
      preferences: "id, profileId, [profileId+key]",
      chats: "id, profileId, [profileId+createdAt]",
      proposals: "id, profileId, chatMessageId, status",
    });
  }
}

export const db = new WaistlineDB();

export const uid = () => crypto.randomUUID();
export const now = () => Date.now();

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}

/**
 * Default profile for the first person on this device. Measurements start empty.
 * The site and repo are public, so this must stay generic: no body stats or health details.
 * Each person adds their own in Settings, and those stay on their device.
 */
export function defaultProfile(profileId: string, householdId: string): Profile {
  const t = now();
  return {
    profileId,
    householdId,
    displayName: "Me",
    goals: {
      primary: "Lose weight with the focus on a smaller waist, while keeping strength and energy. The waist trend matters more than the scale.",
      strengthPerWeek: 2,
      ridesPerWeek: 4,
    },
    mealPatternDefault: "one_main",
    exercisePlan: DEFAULT_EXERCISE_PLAN,
    healthContext: [],
    foodNotes: ["No fish and no shellfish, including fish sauce, oyster sauce and bonito dashi."],
    units: { length: "cm", weight: "kg" },
    createdAt: t,
    updatedAt: t,
  };
}

/** A blank profile for another person (e.g. a partner). Starts fresh. */
export function blankProfile(profileId: string, householdId: string, displayName: string): Profile {
  const t = now();
  return {
    profileId,
    householdId,
    displayName,
    goals: { primary: "", strengthPerWeek: 2 },
    mealPatternDefault: "earlier_plus_dinner",
    healthContext: [],
    foodNotes: [],
    units: { length: "cm", weight: "kg" },
    createdAt: t,
    updatedAt: t,
  };
}

export async function seedStarterRecipes(householdId: string) {
  const t = now();
  const rows: Recipe[] = STARTER_RECIPES.map(({ slug, ...r }) => ({
    ...r,
    id: `starter:${slug}`,
    householdId,
    scope: "shared",
    source: "starter",
    createdAt: t,
    updatedAt: t,
  }));
  // Overwrite starter rows so library updates reach existing installs (ids stay stable, so favourites survive),
  // and remove retired dishes (e.g. ones that contained fish).
  await db.recipes.bulkPut(rows);
  await db.recipes.bulkDelete(RETIRED_STARTER_SLUGS.map((s) => `starter:${s}`));
}

/** Confirmed diet preferences for the first person: no fish, no shellfish. Runs once per profile. */
async function seedDietPreferences(profileId: string) {
  const flag = `dietPrefsSeeded:${profileId}`;
  if (await getMeta(flag)) return;
  const t = now();
  for (const [key, p] of Object.entries(DIET_PREFS)) {
    const exists = await db.preferences.where("[profileId+key]").equals([profileId, key]).first();
    if (!exists) {
      await db.preferences.add({ id: uid(), profileId, key, label: p.label, value: p.value, shareWithHousehold: true, source: "you", createdAt: t, updatedAt: t });
    }
  }
  await setMeta(flag, true);
}

/** Idempotent first-run setup. Returns the active profile id. */
export async function initDatabase(): Promise<string> {
  return db.transaction("rw", [db.meta, db.profiles, db.recipes, db.preferences], async () => {
    let householdId = await getMeta<string>("householdId");
    if (!householdId) {
      householdId = uid();
      await setMeta("householdId", householdId);
      await setMeta("schemaVersion", SCHEMA_VERSION);
      await setMeta("createdAt", now());
    }
    let active = await getMeta<string>("activeProfileId");
    if (!active || !(await db.profiles.get(active))) {
      const first = await db.profiles.toCollection().first();
      if (first) active = first.profileId;
      else {
        active = uid();
        await db.profiles.add(defaultProfile(active, householdId));
      }
      await setMeta("activeProfileId", active);
    }
    // The first profile on the device is this app's original owner: apply their confirmed diet.
    const owner = await db.profiles.orderBy("profileId").toArray().then((ps) => ps.sort((a, b) => a.createdAt - b.createdAt)[0]);
    if (owner) await seedDietPreferences(owner.profileId);
    await seedStarterRecipes(householdId);
    return active;
  });
}
