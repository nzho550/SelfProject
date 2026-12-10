import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import type { MealOption } from "../../shared/ai";
import type { Estimate, Recipe } from "../db/types";
import { db } from "../db/db";
import { planMeal, saveMealOptionAsRecipe, toggleFavourite } from "../db/actions";
import { useApp } from "../state";
import { today } from "../lib/dates";
import { IconClock, IconHeart } from "./Icons";

export interface MealView {
  title: string;
  summary: string;
  prepMinutes: number;
  have: string[];
  need: string[];
  ingredients?: { name: string; amount: string; optional?: boolean }[];
  portions: { who: string; amount: string }[];
  steps: string[];
  swaps: string[];
  estimate?: Estimate | null;
  recipeId?: string;
  aiOption?: MealOption;
  mealType?: "main" | "smaller";
  cuisine?: string;
}

export function fromRecipe(r: Recipe, have: string[] = [], need: string[] = []): MealView {
  return {
    title: r.title,
    summary: r.summary,
    prepMinutes: r.prepMinutes,
    have,
    need,
    ingredients: r.ingredients,
    portions: r.portions,
    steps: r.steps,
    swaps: r.swaps,
    estimate: r.estimate,
    recipeId: r.id,
    mealType: r.mealType,
    cuisine: r.cuisine,
  };
}

export function fromOption(m: MealOption): MealView {
  return {
    title: m.title,
    summary: m.summary,
    prepMinutes: m.prepMinutes,
    have: m.ingredientsUsed,
    need: m.extraIngredients,
    portions: m.portions,
    steps: m.steps,
    swaps: m.swaps,
    estimate: m.estimate,
    aiOption: m,
  };
}

export function EstimateBox({ e }: { e: Estimate }) {
  const parts = [
    e.kcal != null && `~${Math.round(e.kcal)} kcal`,
    e.proteinG != null && `${Math.round(e.proteinG)} g protein`,
    e.carbsG != null && `${Math.round(e.carbsG)} g carbs`,
    e.fatG != null && `${Math.round(e.fatG)} g fat`,
    e.fibreG != null && `${Math.round(e.fibreG)} g fibre`,
  ].filter(Boolean);
  if (!parts.length) return null;
  return (
    <div className="est-box">
      <span className="badge estimate" style={{ marginRight: 8 }}>Estimate</span>
      {parts.join(" · ")} <span className="tiny">(for “You” portion)</span>
    </div>
  );
}

export function MealCard({ meal, defaultOpen = false, compact = false }: { meal: MealView; defaultOpen?: boolean; compact?: boolean }) {
  const { profile, toast, openSheet } = useApp();
  const [open, setOpen] = useState(defaultOpen);
  const [showEst, setShowEst] = useState(false);
  const [savedId, setSavedId] = useState<string | undefined>(meal.recipeId);
  const fav = useLiveQuery(
    () => (savedId ? db.favourites.where("[profileId+recipeId]").equals([profile.profileId, savedId]).first() : undefined),
    [savedId, profile.profileId],
  );
  const dayPlan = useLiveQuery(() => db.dayPlans.get(`${profile.profileId}:${today()}`), [profile.profileId]);
  const pattern = dayPlan?.pattern ?? profile.mealPatternDefault;
  const youPortion = meal.portions.find((p) => p.who.toLowerCase() === "you")?.amount ?? meal.portions[0]?.amount;

  const ensureSaved = async () => {
    if (savedId) return savedId;
    if (!meal.aiOption) return undefined;
    const id = await saveMealOptionAsRecipe(profile.householdId, meal.aiOption);
    setSavedId(id);
    return id;
  };

  const onFav = async () => {
    const id = await ensureSaved();
    if (!id) return;
    await toggleFavourite(profile.profileId, id);
    toast(fav ? "Removed from favourites" : "Saved to favourites");
  };

  const onPlan = async () => {
    const slot = pattern === "one_main" ? "main" : meal.mealType === "smaller" ? "earlier" : "dinner";
    const id = await ensureSaved();
    await planMeal(profile, today(), slot, meal.title, id);
    toast(`Planned for today (${slot === "main" ? "main meal" : slot})`);
  };

  return (
    <div className="card meal">
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <div className="stack-sm" style={{ minWidth: 0 }}>
          <h3 className="h3">{meal.title}</h3>
          <div className="kv">
            <span className="row" style={{ gap: 4 }}><IconClock size={16} /> {meal.prepMinutes} min</span>
            {meal.cuisine && meal.cuisine !== "Other" && <span className="badge neutral">{meal.cuisine}</span>}
            {meal.mealType === "smaller" && <span className="badge neutral">Smaller meal</span>}
            {meal.aiOption && <span className="badge suggest">AI suggestion</span>}
          </div>
        </div>
        <button className="icon-btn" onClick={onFav} aria-label={fav ? "Remove favourite" : "Save as favourite"} style={{ color: fav ? "#c0564b" : undefined }}>
          <IconHeart filled={Boolean(fav)} />
        </button>
      </div>
      {!compact && <div className="small muted">{meal.summary}</div>}
      {(meal.have.length > 0 || meal.need.length > 0) && (
        <div className="small">
          {meal.have.length > 0 && <span>You have: <b>{meal.have.join(", ")}</b></span>}
          {meal.need.length > 0 && <span className="muted">{meal.have.length ? " · " : ""}Also uses: {meal.need.join(", ")}</span>}
        </div>
      )}
      {youPortion && (
        <div className="small"><span className="muted">Your portion:</span> {youPortion}</div>
      )}
      {open && (
        <div className="stack">
          {meal.ingredients && (
            <div>
              <div className="label">Ingredients</div>
              <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>
                {meal.ingredients.map((i) => (
                  <li key={i.name} className="small">
                    {i.name}{i.amount ? ` — ${i.amount}` : ""}{i.optional ? <span className="muted"> (optional)</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {meal.portions.length > 1 && (
            <div>
              <div className="label">Portions</div>
              {meal.portions.map((p) => (
                <div className="portion" key={p.who}><b>{p.who}</b><span>{p.amount}</span></div>
              ))}
            </div>
          )}
          <div>
            <div className="label">Steps</div>
            <ol>{meal.steps.map((s, i) => <li key={i} className="small">{s}</li>)}</ol>
          </div>
          {meal.swaps.length > 0 && (
            <div>
              <div className="label">Easy swaps</div>
              <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>{meal.swaps.map((s) => <li key={s} className="small">{s}</li>)}</ul>
            </div>
          )}
          {meal.estimate &&
            (showEst ? (
              <EstimateBox e={meal.estimate} />
            ) : (
              <button className="link small" style={{ alignSelf: "flex-start" }} onClick={() => setShowEst(true)}>
                Show calorie & macro estimate
              </button>
            ))}
        </div>
      )}
      <div className="row wrap">
        <button className="btn sm ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Less" : "Recipe"}
        </button>
        <button className="btn sm secondary" onClick={onPlan}>Plan for today</button>
        <button
          className="btn sm secondary"
          onClick={async () => {
            const id = await ensureSaved();
            openSheet({ kind: "meal-log", title: meal.title, recipeId: id, portion: youPortion, slot: pattern === "one_main" ? "main" : "dinner" });
          }}
        >
          I ate this
        </button>
      </div>
    </div>
  );
}
