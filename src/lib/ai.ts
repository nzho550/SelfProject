// Client side of the AI integration: builds the minimal context for the ACTIVE profile only,
// calls the server, and re-validates anything that could become an action.
import type { AiContext, AiRequest, AiResponse, ChatTurn, EvidenceItem, Proposal } from "../../shared/ai";
import { MealOption, validateTypedProposal } from "../../shared/ai";
import { db, getMeta } from "../db/db";
import type { Profile } from "../db/types";
import { addDays, today } from "./dates";
import { fmtDelta, fmtValue } from "./units";
import { describeDelta, hasEnoughForTrend, periodChange, type Point } from "./trend";

export interface AiHealth {
  reachable: boolean;
  ai: boolean;
  mode: "claude" | "mock" | "off";
  accessCodeRequired: boolean;
}

export async function fetchHealth(): Promise<AiHealth> {
  try {
    const r = await fetch("/api/health", { cache: "no-store" });
    if (!r.ok) throw new Error();
    const j = await r.json();
    return { reachable: true, ai: Boolean(j.ai), mode: j.mode ?? "off", accessCodeRequired: Boolean(j.accessCodeRequired) };
  } catch {
    return { reachable: false, ai: false, mode: "off", accessCodeRequired: false };
  }
}

/** Facts the app computes and the AI explains. Also used for the offline trend answer. */
export async function computeProgressFacts(profile: Profile) {
  const ms = await db.measurements.where("profileId").equals(profile.profileId).toArray();
  const facts: string[] = [];
  const evidence: EvidenceItem[] = [];
  for (const kind of ["waist", "weight"] as const) {
    const rows = ms.filter((m) => m.kind === kind).sort((a, b) => (a.date < b.date ? -1 : 1));
    const pts: Point[] = rows.map((m) => ({ date: m.date, value: m.value }));
    const label = kind === "waist" ? "Waist" : "Weight";
    if (!rows.length) {
      facts.push(`${label}: no entries yet.`);
      continue;
    }
    const last = rows[rows.length - 1];
    facts.push(`${label}: latest ${fmtValue(kind, last.value, profile.units)} on ${last.date}; ${rows.length} entries total.`);
    if (hasEnoughForTrend(pts)) {
      for (const w of [4, 8, 12]) {
        const c = periodChange(pts, w);
        if (c) {
          facts.push(
            `${label} ${w}-week change (7-day average ${c.from.date} → ${c.to.date}): ${fmtDelta(kind, c.delta, profile.units)}, ${describeDelta(c.delta, kind)}; ${c.entriesInPeriod} measured days.`,
          );
          evidence.push({ id: `trend:${kind}:${w}`, kind: "trend", label: `${label} ${w}-wk change ${fmtDelta(kind, c.delta, profile.units)}`, date: c.to.date });
        }
      }
    } else {
      facts.push(`${label}: not enough data for a trend yet (needs ${4}+ days spanning a week or more).`);
    }
    // Recent raw entries as evidence (most recent 12 per kind, ids prefixed with kind for clarity).
    for (const m of rows.slice(-12)) {
      evidence.push({ id: `${kind}:${m.id}`, kind: "measurement", label: `${label} ${fmtValue(kind, m.value, profile.units)}`, date: m.date });
    }
  }
  return { facts, evidence };
}

export async function buildContext(profile: Profile): Promise<AiContext> {
  const t = today();
  const since = addDays(t, -14);
  const [prefs, pantry, recipes, favs, meals, workouts, plan, progress] = await Promise.all([
    db.preferences.where("profileId").equals(profile.profileId).toArray(),
    db.pantry.where("householdId").equals(profile.householdId).toArray(),
    db.recipes.toArray(),
    db.favourites.where("profileId").equals(profile.profileId).toArray(),
    db.mealLogs.where("[profileId+date]").between([profile.profileId, since], [profile.profileId, "￿"]).toArray(),
    db.workouts.where("[profileId+date]").between([profile.profileId, since], [profile.profileId, "￿"]).toArray(),
    db.dayPlans.get(`${profile.profileId}:${t}`),
    computeProgressFacts(profile),
  ]);
  // Pantry: shared items plus this person's personal items only.
  const visiblePantry = pantry.filter((p) => p.scope === "shared" || p.ownerProfileId === profile.profileId);
  const favTitles = favs.map((f) => recipes.find((r) => r.id === f.recipeId)?.title).filter(Boolean) as string[];

  const evidence: EvidenceItem[] = [...progress.evidence];
  for (const m of meals.slice(-15)) {
    const fb = [m.liked === true ? "liked" : m.liked === false ? "didn't like" : null, m.hungryLater === true ? "hungry later" : m.hungryLater === false ? "satisfied" : null]
      .filter(Boolean)
      .join(", ");
    evidence.push({ id: `meal:${m.id}`, kind: m.slot === "drink" ? "drink" : "meal_log", label: `${m.title}${m.portion ? ` (${m.portion})` : ""}${fb ? ` — ${fb}` : ""}`, date: m.date });
  }
  for (const w of workouts.slice(-15)) {
    evidence.push({ id: `workout:${w.id}`, kind: "workout", label: `${w.type.replace("_", " ")} ${w.minutes} min${w.distanceKm ? `, ${w.distanceKm} km` : ""}`, date: w.date });
  }

  const goals = [profile.goals.primary, `Strength sessions per week goal: ${profile.goals.strengthPerWeek}`];
  if (profile.goals.ridesPerWeek) goals.push(`Ride sessions per week goal: ${profile.goals.ridesPerWeek}`);

  return {
    today: t,
    profile: {
      displayName: profile.displayName,
      sex: profile.sex,
      heightCm: profile.heightCm,
      usualWeightRangeKg: profile.usualWeightRangeKg,
      goals: goals.filter(Boolean),
      mealPatternToday: plan?.pattern ?? profile.mealPatternDefault,
      healthContext: [...profile.healthContext, ...profile.foodNotes].slice(0, 10),
      units: profile.units,
    },
    preferences: prefs.slice(0, 60).map((p) => ({ key: p.key, label: p.label, value: p.value })),
    computed: progress.facts,
    evidence: evidence.slice(0, 120),
    pantry: visiblePantry.filter((p) => !p.isLeftover).map((p) => p.name).slice(0, 80),
    leftovers: visiblePantry.filter((p) => p.isLeftover).map((p) => p.name).slice(0, 40),
    savedMeals: favTitles.slice(0, 40),
  };
}

export class AiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export async function callAi(profile: Profile, mode: AiRequest["mode"], messages: ChatTurn[], extra?: { constraints?: string; peopleCount?: number }) {
  const context = await buildContext(profile);
  const body: AiRequest = { mode, messages: messages.slice(-12), context, ...extra };
  const token = await getMeta<string>("aiAccessCode");
  let r: Response;
  try {
    r = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { "x-app-token": token } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiError("You're offline or the server isn't reachable. Logging still works.", "offline");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new AiError(j.error ?? `AI request failed (${r.status}).`, j.code);
  return { response: sanitiseResponse(j), context };
}

/** Client-side re-validation: never trust the wire. */
function sanitiseResponse(j: unknown): AiResponse {
  const o = (j ?? {}) as Partial<AiResponse>;
  const proposals = Array.isArray(o.proposals)
    ? (o.proposals.map((p) => validateTypedProposal(p as { type: string; summary: string; payload: unknown })).filter(Boolean) as Proposal[])
    : [];
  const mealOptions = Array.isArray(o.mealOptions)
    ? o.mealOptions.map((m) => MealOption.safeParse(m)).filter((r) => r.success).map((r) => r.data)
    : [];
  return {
    reply: typeof o.reply === "string" ? o.reply : "",
    followUpQuestion: typeof o.followUpQuestion === "string" ? o.followUpQuestion : null,
    assumptions: Array.isArray(o.assumptions) ? o.assumptions.filter((a) => typeof a === "string") : [],
    evidenceIds: Array.isArray(o.evidenceIds) ? o.evidenceIds.filter((a) => typeof a === "string") : [],
    proposals,
    mealOptions,
    droppedProposals: (o.droppedProposals ?? 0) + ((o.proposals?.length ?? 0) - proposals.length),
    source: o.source === "mock" ? "mock" : "claude",
  };
}
