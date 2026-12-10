// Offline food helpers: pantry parsing, recipe matching, and drink estimates.
import type { Recipe } from "../db/types";

const ALIASES: Record<string, string> = {
  egg: "eggs",
  "greek yoghurt": "greek yogurt",
  yoghurt: "yogurt",
  "pak choi": "bok choy",
  "bok choi": "bok choy",
  "baby bok choy": "bok choy",
  "rice (cooked)": "cooked rice",
  "leftover rice": "cooked rice",
  "chicken breast": "chicken",
  "chicken thigh": "chicken",
  "chicken thighs": "chicken",
  "salmon fillet": "salmon",
  tomato: "tomatoes",
  "cherry tomatoes": "tomatoes",
  chickpea: "chickpeas",
  lentil: "lentils",
  "red lentils": "lentils",
  mushroom: "mushrooms",
  "spring onions": "spring onion",
  scallion: "spring onion",
  scallions: "spring onion",
  "bell peppers": "bell pepper",
  pepper: "bell pepper",
  peppers: "bell pepper",
  courgette: "zucchini",
  "firm tofu": "tofu",
  "silken tofu": "tofu",
  blueberries: "berries",
  strawberries: "berries",
  raspberries: "berries",
  "rolled oats": "oats",
  oatmeal: "oats",
  "pearl barley": "barley",
  steak: "beef",
  "ground beef": "beef",
  prawns: "shrimp",
};

/** Lowercase, trim, singular-ish, alias. */
export function normaliseIngredient(raw: string): string {
  let s = raw.toLowerCase().replace(/\s+/g, " ").trim();
  s = s.replace(/^(some|a few|a|an|leftover)\s+/, (m) => (m.startsWith("leftover") ? "leftover " : ""));
  s = s.replace(/^\d+(\.\d+)?\s*(g|kg|ml|l|cups?|tbsp|tsp|x)?\s+/, "");
  if (ALIASES[s]) return ALIASES[s];
  if (s.endsWith("es") && ALIASES[s.slice(0, -2)]) return ALIASES[s.slice(0, -2)];
  if (s.endsWith("s") && ALIASES[s.slice(0, -1)]) return ALIASES[s.slice(0, -1)];
  return s;
}

/** "eggs, tofu, bok choy, cooked rice and Greek yogurt" -> items. Detects "leftover". */
export function parsePantryText(text: string): { name: string; isLeftover: boolean }[] {
  const parts = text
    .split(/,|;|\n|\band\b|\+/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: { name: string; isLeftover: boolean }[] = [];
  for (const p of parts) {
    const isLeftover = /\bleftover|cooked\b/i.test(p);
    const name = normaliseIngredient(p.replace(/\bleftovers?\b/i, "").trim()) || p.toLowerCase();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, isLeftover });
  }
  return out;
}

function has(pantry: string[], key: string): boolean {
  const k = normaliseIngredient(key);
  return pantry.some((p) => {
    const n = normaliseIngredient(p);
    return n === k || n.includes(k) || k.includes(n);
  });
}

export interface Constraints {
  maxMinutes?: number;
  noRice?: boolean;
  lowCarb?: boolean;
  vegetarian?: boolean;
  smaller?: boolean;
  cuisine?: string;
  /** Ingredient words to avoid (from confirmed diet preferences or free text). */
  exclude: string[];
}

// ---------- Diet preferences (confirmed in Settings → What the app remembers) ----------

export const FISH_WORDS = [
  "fish", "fish sauce", "salmon", "tuna", "cod", "mackerel", "sardine", "anchovy", "anchovies", "trout", "tilapia", "eel",
  "bonito", "katsuobushi", "worcestershire", "roe", "caviar", "surimi",
];
export const SHELLFISH_WORDS = [
  "shrimp", "prawn", "crab", "lobster", "mussel", "clam", "oyster sauce", "oysters", "scallop", "squid", "octopus",
  "calamari", "xo sauce", "shrimp paste", "dried shrimp", "seafood",
];

export const DIET_PREFS: Record<string, { label: string; value: string; words: string[] }> = {
  no_fish: { label: "No fish", value: "Doesn't eat fish or anything made from fish (fish sauce, bonito dashi)", words: FISH_WORDS },
  no_shellfish: { label: "No shellfish", value: "Doesn't eat shellfish or shellfish-based sauces (oyster sauce, shrimp paste)", words: SHELLFISH_WORDS },
};

/** Ingredient words to exclude, from the profile's preference keys. */
export function dietExclusions(prefKeys: string[]): string[] {
  return prefKeys.flatMap((k) => DIET_PREFS[k]?.words ?? []);
}

function mentions(text: string, word: string): boolean {
  const t = text.toLowerCase().replace(/oyster mushrooms?/g, "mushroom");
  return new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t);
}

export function recipeContains(r: Recipe, words: string[]): boolean {
  if (!words.length) return false;
  const texts = [...r.keyIngredients, ...r.ingredients.filter((i) => !i.optional).map((i) => i.name)];
  return words.some((w) => texts.some((t) => mentions(t, w)));
}

const GRAIN_RICE = /\b(rice)\b(?!\s*(vinegar|paper|noodles?|vermicelli|powder|cakes?|wine))/i;
function needsRice(r: Recipe): boolean {
  return r.ingredients.some((i) => !i.optional && GRAIN_RICE.test(i.name)) || r.keyIngredients.some((k) => /^(cooked |brown )?rice$/.test(k));
}
function isLowCarb(r: Recipe): boolean {
  return r.tags.includes("lower-carb") || (r.estimate?.carbsG != null && r.estimate.carbsG <= 25);
}

export function parseConstraints(text: string): Constraints {
  const t = text.toLowerCase();
  const c: Constraints = { exclude: [] };
  const mins = t.match(/(\d{1,3})\s*(min|minute)/);
  if (mins) c.maxMinutes = Number(mins[1]);
  if (/\bquick|fast\b/.test(t) && !c.maxMinutes) c.maxMinutes = 20;
  if (/no rice|without rice/.test(t)) c.noRice = true;
  if (/low[- ]?carb|lower[- ]?carb/.test(t)) c.lowCarb = true;
  if (/vegetarian|veggie|no meat/.test(t)) c.vegetarian = true;
  if (/small|light|earlier|breakfast|lunch/.test(t)) c.smaller = true;
  for (const m of t.matchAll(/\bno ([a-z ]+?)(?:,|\.|$| and )/g)) c.exclude.push(normaliseIngredient(m[1]));
  return c;
}

const MEAT = ["chicken", "beef", "pork", "turkey", "lamb", "duck"];

export interface RecipeMatch {
  recipe: Recipe;
  matched: string[];
  missing: string[];
  score: number;
}

/** Rank recipes by how much of their key ingredients you already have. */
export function matchRecipes(recipes: Recipe[], pantry: string[], constraints: Constraints = { exclude: [] }, favouriteIds = new Set<string>()): RecipeMatch[] {
  const results: RecipeMatch[] = [];
  for (const r of recipes) {
    if (constraints.maxMinutes && r.prepMinutes > constraints.maxMinutes) continue;
    if (constraints.vegetarian && r.keyIngredients.some((k) => MEAT.some((m) => k.includes(m)))) continue;
    if (recipeContains(r, constraints.exclude.filter(Boolean))) continue;
    if (constraints.noRice && needsRice(r)) continue;
    if (constraints.lowCarb && !isLowCarb(r)) continue;
    if (constraints.smaller && r.mealType !== "smaller") continue;
    if (constraints.cuisine && (r.cuisine ?? "Other") !== constraints.cuisine) continue;
    const matched = r.keyIngredients.filter((k) => has(pantry, k));
    const missing = r.keyIngredients.filter((k) => !has(pantry, k));
    // Main proteins/veg are listed first in keyIngredients; weight them higher.
    let score = 0;
    r.keyIngredients.forEach((k, i) => {
      if (matched.includes(k)) score += i < 2 ? 3 : 1;
    });
    if (pantry.length === 0) score = 0;
    if (isLowCarb(r)) score += 0.25; // gentle lean towards lower-carb by default
    if (favouriteIds.has(r.id)) score += 0.5;
    results.push({ recipe: r, matched, missing, score });
  }
  return results.sort((a, b) => b.score - a.score || a.recipe.prepMinutes - b.recipe.prepMinutes);
}

// ---------- Drinks (estimates only) ----------

export const MILK_KCAL_PER_100ML: Record<string, number> = {
  skim: 35,
  "1%": 42,
  "2%": 50,
  whole: 64,
  oat: 46,
  soy: 40,
  almond: 15,
};

export function coffeeEstimate(milkMl: number, milkType: string, sugarTsp: number): number {
  const milk = (MILK_KCAL_PER_100ML[milkType] ?? 50) * (milkMl / 100);
  return Math.round(milk + sugarTsp * 16 + 2);
}

export const BUBBLE_TEA = {
  sizes: { M: 500, L: 700 } as Record<string, number>,
  sweetness: [0, 25, 50, 75, 100],
  bases: { "Milk tea (creamer)": 160, "Fresh milk tea": 190, "Fruit tea": 40, "Plain tea": 0 } as Record<string, number>,
  toppings: { None: 0, "Tapioca pearls": 150, "Coconut jelly": 90, Pudding: 110, "Cheese foam": 120, "Aloe vera": 50 } as Record<string, number>,
};

/** Rough estimate for a bubble tea; base values are for 500 mL at 0% sugar. */
export function bubbleTeaEstimate(size: string, base: string, sweetnessPct: number, topping: string): number {
  const ml = BUBBLE_TEA.sizes[size] ?? 500;
  const scale = ml / 500;
  const baseKcal = (BUBBLE_TEA.bases[base] ?? 160) * scale;
  const sugarKcal = 150 * (sweetnessPct / 100) * scale; // ~37 g sugar at 100% for 500 mL
  const toppingKcal = BUBBLE_TEA.toppings[topping] ?? 0;
  return Math.round(baseKcal + sugarKcal + toppingKcal);
}
