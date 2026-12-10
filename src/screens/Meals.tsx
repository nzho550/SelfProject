import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useApp } from "../state";
import { db } from "../db/db";
import { addMealLog, addPantryItems, removePantryItem, updateMealLog, upsertPreference } from "../db/actions";
import { BUBBLE_TEA, bubbleTeaEstimate, coffeeEstimate, DIET_PREFS, dietExclusions, matchRecipes, MILK_KCAL_PER_100ML, parsePantryText, recipeContains, type Constraints, type RecipeMatch } from "../lib/food";
import { AI_ENABLED } from "../config";

const FILTERS: { key: "quick" | "lowCarb" | "smaller" | "noRice" | "vegetarian"; label: string }[] = [
  { key: "quick", label: "Quick (≤20 min)" },
  { key: "lowCarb", label: "Lower-carb" },
  { key: "smaller", label: "Smaller meal" },
  { key: "noRice", label: "No rice" },
  { key: "vegetarian", label: "Vegetarian" },
];
const CUISINES = ["Chinese", "Japanese", "Thai", "Korean", "Vietnamese", "Other"];

export function useDietExclusions(profileId: string) {
  return useLiveQuery(async () => {
    const prefs = await db.preferences.where("profileId").equals(profileId).toArray();
    const keys = prefs.map((p) => p.key).filter((k) => k in DIET_PREFS);
    return { keys, words: dietExclusions(keys) };
  }, [profileId]);
}
import { callAi } from "../lib/ai";
import { formatRelative, today } from "../lib/dates";
import { MealCard, fromOption, fromRecipe, type MealView } from "../components/MealCard";
import { IconCup, IconPlate, IconSpark } from "../components/Icons";
import type { AiResponse } from "../../shared/ai";

export function MealsScreen() {
  return (
    <>
      <PantryAndSuggest />
      <DrinksCard />
      <RecentMeals />
      <Library />
    </>
  );
}

function PantryAndSuggest() {
  const { profile, ai, online, toast } = useApp();
  const pantry = useLiveQuery(() => db.pantry.where("householdId").equals(profile.householdId).toArray(), [profile.householdId]);
  const diet = useDietExclusions(profile.profileId);
  const [text, setText] = useState("");
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [cuisine, setCuisine] = useState<string | undefined>(undefined);
  const [people, setPeople] = useState(1);
  const [results, setResults] = useState<{ views: MealView[]; source: "ai" | "library"; ai?: AiResponse; note?: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const visible = (pantry ?? []).filter((p) => p.scope === "shared" || p.ownerProfileId === profile.profileId);
  const aiReady = AI_ENABLED && ai.ai && online;
  const constraints = [
    ...FILTERS.filter((f) => flags[f.key]).map((f) => f.label.replace(/ \(.*\)/, "").toLowerCase()),
    cuisine ? `${cuisine} cuisine` : "",
    diet?.keys.length ? diet.keys.map((k) => DIET_PREFS[k].label.toLowerCase()).join(", ") : "",
  ]
    .filter(Boolean)
    .join(", ");

  const add = async () => {
    const items = parsePantryText(text);
    if (!items.length) return;
    const n = await addPantryItems(profile.householdId, items);
    setText("");
    toast(n ? `Added ${n} item${n > 1 ? "s" : ""}` : "Already on your list");
  };

  const offline = async (note?: string) => {
    const [recipes, favs] = await Promise.all([db.recipes.toArray(), db.favourites.where("profileId").equals(profile.profileId).toArray()]);
    const c: Constraints = {
      maxMinutes: flags.quick ? 20 : undefined,
      lowCarb: flags.lowCarb,
      smaller: flags.smaller,
      noRice: flags.noRice,
      vegetarian: flags.vegetarian,
      cuisine,
      exclude: diet?.words ?? [],
    };
    const ranked: RecipeMatch[] = matchRecipes(recipes, visible.map((p) => p.name), c, new Set(favs.map((f) => f.recipeId)));
    const views = ranked.slice(0, 3).map((r) => fromRecipe(r.recipe, r.matched, visible.length ? r.missing : []));
    setResults({ views, source: "library", note });
  };

  const suggest = async (useAi: boolean) => {
    setLoading(true);
    setResults(null);
    try {
      if (useAi) {
        const ask = `Suggest 2-3 meals I can make${visible.length ? " from my pantry and leftovers" : ""}.${constraints ? ` Constraints: ${constraints}.` : ""}`;
        const { response } = await callAi(profile, "meals", [{ role: "user", content: ask }], { constraints: constraints || undefined, peopleCount: people });
        if (response.mealOptions.length) setResults({ views: response.mealOptions.map(fromOption), source: "ai", ai: response });
        else await offline("The AI didn't return usable options, so here are matches from your library.");
      } else await offline();
    } catch (e) {
      await offline(`${(e as Error).message} Showing matches from your recipe library instead.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 className="card-title">What you have</h2>
          <span className="tiny muted">Shared household list</span>
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input className="input" aria-label="Add ingredients" placeholder="eggs, tofu, bok choy, cooked rice, Greek yogurt" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn" type="submit" disabled={!text.trim()}>Add</button>
        </form>
        {visible.length ? (
          <div className="chips">
            {visible
              .sort((a, b) => Number(b.isLeftover) - Number(a.isLeftover) || a.name.localeCompare(b.name))
              .map((p) => (
                <button key={p.id} className={`chip ${p.isLeftover ? "leftover" : ""}`} onClick={() => removePantryItem(p.id)} aria-label={`Remove ${p.name}`}>
                  {p.isLeftover && <span className="tiny">leftover ·</span>} {p.name} <span className="x">×</span>
                </button>
              ))}
          </div>
        ) : (
          <div className="small muted">Type what's in the fridge, separated by commas. Words like “leftover” or “cooked” mark leftovers.</div>
        )}
        <div className="divider" />
        <div className="label">Filters</div>
        <div className="chips" role="group" aria-label="Filters">
          {FILTERS.map((f) => (
            <button key={f.key} className="chip" aria-pressed={Boolean(flags[f.key])} onClick={() => setFlags({ ...flags, [f.key]: !flags[f.key] })}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="chips" role="group" aria-label="Cuisine">
          <button className="chip" aria-pressed={!cuisine} onClick={() => setCuisine(undefined)}>Any cuisine</button>
          {CUISINES.map((c) => (
            <button key={c} className="chip" aria-pressed={cuisine === c} onClick={() => setCuisine(cuisine === c ? undefined : c)}>{c}</button>
          ))}
        </div>
        {diet && diet.keys.length > 0 && (
          <div className="tiny muted">Always applied: {diet.keys.map((k) => DIET_PREFS[k].label.toLowerCase()).join(", ")} (edit in Settings).</div>
        )}
        <div className="row">
          <span className="label" style={{ flex: 1 }}>Cooking for</span>
          <div className="seg" style={{ width: 160 }}>
            {[1, 2].map((n) => (
              <button key={n} aria-pressed={people === n} onClick={() => setPeople(n)}>{n}</button>
            ))}
          </div>
        </div>
        <div className="row wrap">
          {aiReady && (
            <button className="btn" style={{ flex: 1 }} onClick={() => suggest(true)} disabled={loading}>
              <IconSpark size={18} /> Suggest with AI
            </button>
          )}
          <button className={`btn ${aiReady ? "secondary" : ""}`} style={{ flex: 1 }} onClick={() => suggest(false)} disabled={loading}>
            <IconPlate size={18} /> {aiReady ? "From my library" : "Suggest meals"}
          </button>
        </div>
        {AI_ENABLED && !aiReady && <div className="tiny muted">{online ? "AI is off; suggestions come from your recipe library." : "Offline; suggestions come from your recipe library."}</div>}
      </div>

      {loading && (
        <div className="card stack" aria-live="polite">
          <div className="row small muted"><div className="dots"><span /><span /><span /></div> Putting options together…</div>
          <div className="skeleton" style={{ height: 70 }} />
          <div className="skeleton" style={{ height: 70 }} />
        </div>
      )}
      {results && (
        <div className="stack" aria-live="polite">
          <div className="spread">
            <div className="section-label" style={{ margin: 0 }}>{results.source === "ai" ? "Ideas for you" : "From your recipe library"}</div>
            <button className="link small" onClick={() => setResults(null)}>Clear</button>
          </div>
          {results.note && <div className="banner warn small">{results.note}</div>}
          {results.ai?.followUpQuestion && <div className="banner info small">{results.ai.followUpQuestion}</div>}
          {results.ai && results.ai.assumptions.length > 0 && (
            <div className="small muted">Assumed: {results.ai.assumptions.join("; ")}</div>
          )}
          {results.views.length ? (
            results.views.map((v, i) => <MealCard key={v.title + i} meal={v} defaultOpen={i === 0} />)
          ) : (
            <div className="card empty">No matches for those constraints. Try loosening them.</div>
          )}
        </div>
      )}
    </>
  );
}

function DrinksCard() {
  const { profile, toast } = useApp();
  const prefs = useLiveQuery(() => db.preferences.where("profileId").equals(profile.profileId).toArray(), [profile.profileId]);
  const coffeePref = prefs?.find((p) => p.key === "coffee_milk");
  const [mode, setMode] = useState<"coffee" | "bubble">("coffee");
  const prefMl = coffeePref ? Number(coffeePref.value.match(/(\d{2,4})\s*m?l/i)?.[1]) || 200 : 200;
  const prefType = coffeePref ? Object.keys(MILK_KCAL_PER_100ML).find((k) => coffeePref.value.toLowerCase().includes(k)) ?? "2%" : "2%";
  const [milkMl, setMilkMl] = useState<number | null>(null);
  const [milkType, setMilkType] = useState<string | null>(null);
  const [sugar, setSugar] = useState(0);
  const ml = milkMl ?? prefMl;
  const type = milkType ?? prefType;

  const [size, setSize] = useState("M");
  const [base, setBase] = useState("Milk tea (creamer)");
  const [sweet, setSweet] = useState(50);
  const [topping, setTopping] = useState("Tapioca pearls");

  const est = mode === "coffee" ? coffeeEstimate(ml, type, sugar) : bubbleTeaEstimate(size, base, sweet, topping);
  const title = mode === "coffee" ? `Coffee with ${ml} mL ${type} milk${sugar ? `, ${sugar} tsp sugar` : ""}` : `Bubble tea ${size}, ${base}, ${sweet}% sweet, ${topping.toLowerCase()}`;

  return (
    <div className="card stack">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="card-title">Drinks</h2>
        <IconCup size={20} />
      </div>
      <div className="seg">
        <button aria-pressed={mode === "coffee"} onClick={() => setMode("coffee")}>Milky coffee</button>
        <button aria-pressed={mode === "bubble"} onClick={() => setMode("bubble")}>Bubble tea</button>
      </div>
      {mode === "coffee" ? (
        <>
          <div className="label">Milk</div>
          <div className="chips">
            {[100, 150, 200, 250, 300].map((v) => (
              <button key={v} className="chip" aria-pressed={ml === v} onClick={() => setMilkMl(v)}>{v} mL</button>
            ))}
          </div>
          <div className="chips">
            {Object.keys(MILK_KCAL_PER_100ML).map((k) => (
              <button key={k} className="chip" aria-pressed={type === k} onClick={() => setMilkType(k)}>{k}</button>
            ))}
          </div>
          <div className="label">Sugar</div>
          <div className="chips">
            {[0, 1, 2].map((v) => (
              <button key={v} className="chip" aria-pressed={sugar === v} onClick={() => setSugar(v)}>{v} tsp</button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="chips">
            {Object.keys(BUBBLE_TEA.sizes).map((s) => (
              <button key={s} className="chip" aria-pressed={size === s} onClick={() => setSize(s)}>{s} · {BUBBLE_TEA.sizes[s]} mL</button>
            ))}
          </div>
          <div className="chips">
            {Object.keys(BUBBLE_TEA.bases).map((s) => (
              <button key={s} className="chip" aria-pressed={base === s} onClick={() => setBase(s)}>{s}</button>
            ))}
          </div>
          <div className="label">Sweetness</div>
          <div className="chips">
            {BUBBLE_TEA.sweetness.map((s) => (
              <button key={s} className="chip" aria-pressed={sweet === s} onClick={() => setSweet(s)}>{s}%</button>
            ))}
          </div>
          <div className="label">Topping</div>
          <div className="chips">
            {Object.keys(BUBBLE_TEA.toppings).map((s) => (
              <button key={s} className="chip" aria-pressed={topping === s} onClick={() => setTopping(s)}>{s}</button>
            ))}
          </div>
        </>
      )}
      <div className="est-box">
        <span className="badge estimate" style={{ marginRight: 8 }}>Estimate</span>
        about {est} kcal. Rough figure; brands and recipes vary.
      </div>
      <div className="row wrap">
        <button
          className="btn secondary"
          style={{ flex: 1 }}
          onClick={async () => {
            await addMealLog({ profileId: profile.profileId, date: today(), slot: "drink", title, estimate: { kcal: est, proteinG: null, carbsG: null, fatG: null } });
            toast("Drink logged");
          }}
        >
          Log this drink
        </button>
        {mode === "coffee" && (milkMl !== null || milkType !== null) && (
          <button
            className="btn ghost"
            onClick={async () => {
              await upsertPreference(profile.profileId, "coffee_milk", "Coffee milk default", `${ml} mL ${type} milk`);
              toast("Saved as your coffee default");
            }}
          >
            Save as my default
          </button>
        )}
      </div>
      {coffeePref && mode === "coffee" && <div className="tiny muted">Your default: {coffeePref.value}</div>}
    </div>
  );
}

function RecentMeals() {
  const { profile, openSheet } = useApp();
  const logs = useLiveQuery(
    () => db.mealLogs.where("profileId").equals(profile.profileId).reverse().sortBy("date").then((r) => r.slice(0, 8)),
    [profile.profileId],
  );
  return (
    <div className="card">
      <div className="card-head">
        <h2 className="card-title">What I ate</h2>
        <button className="btn sm secondary" onClick={() => openSheet({ kind: "meal-log" })}>+ Log</button>
      </div>
      {!logs?.length ? (
        <div className="small muted">Log meals to teach the app what you like and what keeps you full.</div>
      ) : (
        <div className="list">
          {logs.map((m) => (
            <div className="list-item" key={m.id} style={{ flexWrap: "wrap" }}>
              <div className="grow">
                <div style={{ fontWeight: 650 }}>{m.title}</div>
                <div className="tiny muted">
                  {formatRelative(m.date)} · {m.slot}
                  {m.portion ? ` · ${m.portion}` : ""}
                  {m.estimate?.kcal != null ? <span className="estimate-text"> · est. {m.estimate.kcal} kcal</span> : null}
                </div>
              </div>
              {m.slot !== "drink" && (
                <div className="row" style={{ gap: 6 }}>
                  <button className="chip" aria-pressed={m.liked === true} onClick={() => updateMealLog(m.id, { liked: m.liked === true ? null : true })}>Liked</button>
                  <button className="chip" aria-pressed={m.hungryLater === true} onClick={() => updateMealLog(m.id, { hungryLater: m.hungryLater === true ? null : true })}>Hungry later</button>
                  <button className="chip" aria-pressed={m.hungryLater === false} onClick={() => updateMealLog(m.id, { hungryLater: m.hungryLater === false ? null : false })}>Stayed full</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Library() {
  const { profile } = useApp();
  const diet = useDietExclusions(profile.profileId);
  const [filter, setFilter] = useState<"fav" | "all">("fav");
  const [cuisine, setCuisine] = useState<string | undefined>(undefined);
  const [show, setShow] = useState(10);
  const data = useLiveQuery(async () => {
    const [recipes, favs] = await Promise.all([db.recipes.toArray(), db.favourites.where("profileId").equals(profile.profileId).toArray()]);
    const favIds = new Set(favs.map((f) => f.recipeId));
    return { recipes, favIds };
  }, [profile.profileId]);
  if (!data || !diet) return null;
  const allowed = data.recipes
    .filter((r) => !recipeContains(r, diet.words))
    .sort((a, b) => CUISINES.indexOf(a.cuisine ?? "Other") - CUISINES.indexOf(b.cuisine ?? "Other") || a.title.localeCompare(b.title));
  const list = (filter === "fav" ? allowed.filter((r) => data.favIds.has(r.id)) : allowed).filter((r) => !cuisine || (r.cuisine ?? "Other") === cuisine);
  return (
    <div className="stack">
      <div className="spread">
        <div className="section-label" style={{ margin: 0 }}>Recipes</div>
        <div className="seg" style={{ width: 200 }}>
          <button aria-pressed={filter === "fav"} onClick={() => setFilter("fav")}>Favourites</button>
          <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All {allowed.length}</button>
        </div>
      </div>
      {filter === "all" && (
        <div className="chips" role="group" aria-label="Recipe cuisine">
          <button className="chip" aria-pressed={!cuisine} onClick={() => setCuisine(undefined)}>All</button>
          {CUISINES.map((c) => {
            const n = allowed.filter((r) => (r.cuisine ?? "Other") === c).length;
            return n ? (
              <button key={c} className="chip" aria-pressed={cuisine === c} onClick={() => { setCuisine(cuisine === c ? undefined : c); setShow(10); }}>
                {c} · {n}
              </button>
            ) : null;
          })}
        </div>
      )}
      {list.length === 0 ? (
        <div className="card empty">
          <div className="small">No favourites yet. Tap the heart on any meal to keep it here.</div>
          <button className="link" onClick={() => setFilter("all")}>Browse all {allowed.length} recipes</button>
        </div>
      ) : (
        <>
          {list.slice(0, show).map((r) => <MealCard key={r.id} meal={fromRecipe(r)} />)}
          {list.length > show && (
            <button className="btn ghost" onClick={() => setShow(show + 15)}>Show more ({list.length - show} left)</button>
          )}
        </>
      )}
    </div>
  );
}
