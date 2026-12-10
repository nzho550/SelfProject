// All writes go through here. Everything is scoped to a profileId (personal) or householdId (shared).
import { db, now, uid } from "./db";
import type { DayPlan, MealLog, MealPattern, MeasurementKind, Profile, ProposalRecord, Recipe, Workout } from "./types";
import { validateTypedProposal, type MealOption, type Proposal } from "../../shared/ai";
import { RANGES } from "../lib/units";
import { normaliseIngredient } from "../lib/food";

function assertRange(kind: MeasurementKind, value: number) {
  const [lo, hi] = RANGES[kind];
  if (!Number.isFinite(value) || value < lo || value > hi) {
    throw new Error(kind === "waist" ? `Waist should be between ${lo} and ${hi} cm.` : `Weight should be between ${lo} and ${hi} kg.`);
  }
}

export async function addMeasurement(profileId: string, kind: MeasurementKind, value: number, date: string, note?: string) {
  assertRange(kind, value);
  const t = now();
  const id = uid();
  await db.measurements.add({ id, profileId, kind, value, date, note: note || undefined, createdAt: t, updatedAt: t });
  return id;
}

export async function updateMeasurement(id: string, changes: { value?: number; date?: string; note?: string }) {
  const m = await db.measurements.get(id);
  if (!m) throw new Error("That entry no longer exists.");
  if (changes.value !== undefined) assertRange(m.kind, changes.value);
  await db.measurements.update(id, { ...changes, updatedAt: now() });
}

export async function deleteMeasurement(id: string) {
  await db.measurements.delete(id);
}

export async function addWorkout(w: Omit<Workout, "id" | "createdAt" | "updatedAt">) {
  const t = now();
  await db.workouts.add({ ...w, id: uid(), createdAt: t, updatedAt: t });
}

export async function addMealLog(m: Omit<MealLog, "id" | "createdAt" | "updatedAt">) {
  const t = now();
  const id = uid();
  await db.mealLogs.add({ ...m, id, createdAt: t, updatedAt: t });
  return id;
}

export async function updateMealLog(id: string, changes: Partial<MealLog>) {
  await db.mealLogs.update(id, { ...changes, updatedAt: now() });
}

export async function getOrCreateDayPlan(profile: Profile, date: string): Promise<DayPlan> {
  const id = `${profile.profileId}:${date}`;
  const existing = await db.dayPlans.get(id);
  if (existing) return existing;
  const t = now();
  const plan: DayPlan = { id, profileId: profile.profileId, date, pattern: profile.mealPatternDefault, planned: [], createdAt: t, updatedAt: t };
  await db.dayPlans.put(plan);
  return plan;
}

export async function setDayPattern(profile: Profile, date: string, pattern: MealPattern) {
  const plan = await getOrCreateDayPlan(profile, date);
  await db.dayPlans.update(plan.id, { pattern, updatedAt: now() });
}

export async function planMeal(profile: Profile, date: string, slot: "earlier" | "main" | "dinner", title: string, recipeId?: string, notes?: string) {
  const plan = await getOrCreateDayPlan(profile, date);
  const planned = plan.planned.filter((p) => p.slot !== slot);
  planned.push({ slot, title, recipeId, notes });
  await db.dayPlans.update(plan.id, { planned, updatedAt: now() });
}

export async function unplanMeal(profile: Profile, date: string, slot: string) {
  const plan = await getOrCreateDayPlan(profile, date);
  await db.dayPlans.update(plan.id, { planned: plan.planned.filter((p) => p.slot !== slot), updatedAt: now() });
}

export async function addPantryItems(householdId: string, items: { name: string; isLeftover: boolean }[]) {
  const existing = await db.pantry.where("householdId").equals(householdId).toArray();
  const have = new Set(existing.map((e) => normaliseIngredient(e.name)));
  const t = now();
  const rows = items
    .filter((i) => i.name && !have.has(normaliseIngredient(i.name)))
    .map((i) => ({ id: uid(), householdId, scope: "shared" as const, name: i.name, isLeftover: i.isLeftover, createdAt: t, updatedAt: t }));
  await db.pantry.bulkAdd(rows);
  return rows.length;
}

export async function removePantryItem(id: string) {
  await db.pantry.delete(id);
}

export async function toggleFavourite(profileId: string, recipeId: string) {
  const existing = await db.favourites.where("[profileId+recipeId]").equals([profileId, recipeId]).first();
  if (existing) await db.favourites.delete(existing.id);
  else {
    const t = now();
    await db.favourites.add({ id: uid(), profileId, recipeId, createdAt: t, updatedAt: t });
  }
}

/** Save an AI meal option as a household recipe (so it can be favourited and reused). */
export async function saveMealOptionAsRecipe(householdId: string, m: MealOption): Promise<string> {
  const t = now();
  const r: Recipe = {
    id: uid(),
    householdId,
    scope: "shared",
    source: "ai",
    title: m.title,
    summary: m.summary,
    mealType: m.prepMinutes <= 10 ? "smaller" : "main",
    keyIngredients: m.ingredientsUsed.map(normaliseIngredient),
    ingredients: [...m.ingredientsUsed.map((n) => ({ name: n, amount: "" })), ...m.extraIngredients.map((n) => ({ name: n, amount: "", optional: true }))],
    prepMinutes: m.prepMinutes,
    steps: m.steps,
    swaps: m.swaps,
    portions: m.portions,
    estimate: m.estimate,
    tags: ["saved from AI"],
    createdAt: t,
    updatedAt: t,
  };
  await db.recipes.add(r);
  return r.id;
}

export async function upsertPreference(profileId: string, key: string, label: string, value: string, source: "you" | "ai_confirmed" = "you", shareWithHousehold = false) {
  const existing = await db.preferences.where("[profileId+key]").equals([profileId, key]).first();
  const t = now();
  if (existing) await db.preferences.update(existing.id, { label, value, source, updatedAt: t });
  else await db.preferences.add({ id: uid(), profileId, key, label, value, source, shareWithHousehold, createdAt: t, updatedAt: t });
}

export async function updateProfile(profileId: string, changes: Partial<Profile>) {
  await db.profiles.update(profileId, { ...changes, updatedAt: now() });
}

// ---------- Proposals ----------

export async function storeProposals(profileId: string, chatMessageId: string, proposals: Proposal[]): Promise<string[]> {
  const t = now();
  const rows: ProposalRecord[] = proposals.map((p) => ({
    id: uid(),
    profileId,
    chatMessageId,
    type: p.type,
    summary: p.summary,
    payload: p.payload,
    status: "pending",
    createdAt: t,
    updatedAt: t,
  }));
  await db.proposals.bulkAdd(rows);
  return rows.map((r) => r.id);
}

/** Describe what accepting will change, using live data (old → new). Null if it can't apply. */
export async function previewProposal(rec: ProposalRecord): Promise<{ ok: boolean; lines: string[]; reason?: string }> {
  const p = validateTypedProposal(rec);
  if (!p) return { ok: false, lines: [], reason: "This suggestion didn't pass validation, so it can't be applied." };
  switch (p.type) {
    case "correct_measurement":
    case "delete_measurement": {
      const m = await db.measurements.get(p.payload.measurementId);
      if (!m || m.profileId !== rec.profileId) return { ok: false, lines: [], reason: "That entry no longer exists." };
      if (m.kind !== p.payload.kind) return { ok: false, lines: [], reason: "The entry type doesn't match." };
      const unit = m.kind === "waist" ? "cm" : "kg";
      if (p.type === "delete_measurement") return { ok: true, lines: [`Delete ${m.kind} ${m.value} ${unit} on ${m.date}`] };
      if (Math.abs(m.value - p.payload.oldValue) > 0.05) {
        return { ok: false, lines: [], reason: `The entry on ${m.date} is ${m.value} ${unit}, not ${p.payload.oldValue}.` };
      }
      try {
        assertRange(m.kind, p.payload.newValue);
      } catch (e) {
        return { ok: false, lines: [], reason: (e as Error).message };
      }
      return { ok: true, lines: [`${m.kind === "waist" ? "Waist" : "Weight"} on ${m.date}`, `${m.value} ${unit} → ${p.payload.newValue} ${unit}`] };
    }
    case "add_measurement":
      try {
        assertRange(p.payload.kind, p.payload.value);
      } catch (e) {
        return { ok: false, lines: [], reason: (e as Error).message };
      }
      return { ok: true, lines: [`Add ${p.payload.kind} ${p.payload.value} ${p.payload.unit} on ${p.payload.date}`] };
    case "set_preference": {
      const existing = await db.preferences.where("[profileId+key]").equals([rec.profileId, p.payload.key]).first();
      return {
        ok: true,
        lines: existing ? [`${p.payload.label}`, `${existing.value} → ${p.payload.value}`] : [`Remember: ${p.payload.label} = ${p.payload.value}`],
      };
    }
    case "set_goal":
      return { ok: true, lines: [`Set ${p.payload.goal.replace(/_/g, " ")} to ${p.payload.value}`] };
    case "plan_meal":
      return { ok: true, lines: [`Plan ${p.payload.slot} on ${p.payload.date}: ${p.payload.title}`] };
    case "add_pantry":
      return { ok: true, lines: [`Add to ${p.payload.leftovers ? "leftovers" : "pantry"}: ${p.payload.items.join(", ")}`] };
  }
}

export async function acceptProposal(rec: ProposalRecord) {
  const preview = await previewProposal(rec);
  if (!preview.ok) {
    await db.proposals.update(rec.id, { status: "failed", failureReason: preview.reason, resolvedAt: now(), updatedAt: now() });
    throw new Error(preview.reason);
  }
  const p = validateTypedProposal(rec)!;
  const profile = await db.profiles.get(rec.profileId);
  if (!profile) throw new Error("Profile not found.");
  switch (p.type) {
    case "correct_measurement":
      await updateMeasurement(p.payload.measurementId, { value: p.payload.newValue });
      break;
    case "delete_measurement":
      await deleteMeasurement(p.payload.measurementId);
      break;
    case "add_measurement":
      await addMeasurement(rec.profileId, p.payload.kind, p.payload.value, p.payload.date, "Added from Ask AI");
      break;
    case "set_preference":
      await upsertPreference(rec.profileId, p.payload.key, p.payload.label, p.payload.value, "ai_confirmed");
      break;
    case "set_goal": {
      const g = p.payload;
      if (g.goal === "default_meal_pattern" && typeof g.value === "string") await updateProfile(rec.profileId, { mealPatternDefault: g.value });
      else if (g.goal === "strength_sessions_per_week" && typeof g.value === "number") await updateProfile(rec.profileId, { goals: { ...profile.goals, strengthPerWeek: g.value } });
      else if (g.goal === "ride_sessions_per_week" && typeof g.value === "number") await updateProfile(rec.profileId, { goals: { ...profile.goals, ridesPerWeek: g.value } });
      else throw new Error("That goal value doesn't fit.");
      break;
    }
    case "plan_meal":
      await planMeal(profile, p.payload.date, p.payload.slot, p.payload.title, undefined, p.payload.notes);
      break;
    case "add_pantry":
      await addPantryItems(profile.householdId, p.payload.items.map((name) => ({ name: normaliseIngredient(name), isLeftover: Boolean(p.payload.leftovers) })));
      break;
  }
  await db.proposals.update(rec.id, { status: "accepted", resolvedAt: now(), updatedAt: now() });
}

export async function rejectProposal(id: string) {
  await db.proposals.update(id, { status: "rejected", resolvedAt: now(), updatedAt: now() });
}
