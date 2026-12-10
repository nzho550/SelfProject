// Guards the starter library: no fish, no shellfish, no fish/shellfish-derived sauces or stocks.
// Run: npm run check:recipes  (also runs in the GitHub Pages workflow)
import { STARTER_RECIPES } from "../src/data/starterRecipes";

const BANNED = [
  /\bfish\b/, /fish sauce/, /nam pla/, /\boyster\b(?!\s+mushroom)/, /bonito/, /katsuobushi/, /hondashi/, /mentsuyu/, /furikake/,
  /anchov/, /worcestershire/, /\bxo sauce/, /shrimp/, /prawn/, /\bcrab/, /lobster/, /mussel/, /\bclam/, /oyster/,
  /scallop/, /squid/, /octopus/, /calamari/, /salmon/, /tuna/, /\bcod\b/, /mackerel/, /sardine/, /\beel\b/, /\broe\b/,
  /caviar/, /surimi/, /fish ?cake/, /tilapia/, /trout/, /seafood/, /belacan/, /kapi\b/, /jeotgal/,
];
// "dashi" is only allowed as kombu/shiitake dashi.
const DASHI_OK = /kombu-shiitake dashi|kombu dashi|shiitake dashi/;

const problems: string[] = [];
const slugs = new Set<string>();
for (const r of STARTER_RECIPES) {
  if (slugs.has(r.slug)) problems.push(`duplicate slug ${r.slug}`);
  slugs.add(r.slug);
  const text = [r.title, r.summary, ...r.keyIngredients, ...r.ingredients.map((i) => `${i.name} ${i.amount}`), ...r.steps, ...r.swaps, ...r.portions.map((p) => p.amount)]
    .join(" \n ")
    .toLowerCase()
    .replace(/oyster mushrooms?/g, "mushroom");
  for (const re of BANNED) if (re.test(text)) problems.push(`${r.slug}: matches ${re}`);
  for (const ing of r.ingredients) {
    const n = ing.name.toLowerCase();
    if (/\bdashi\b/.test(n) && !DASHI_OK.test(n)) problems.push(`${r.slug}: ingredient "${ing.name}" must be kombu/shiitake dashi`);
  }
  if (!r.steps.length || !r.portions.length) problems.push(`${r.slug}: missing steps or portions`);
}

const byCuisine = STARTER_RECIPES.reduce<Record<string, number>>((a, r) => ((a[r.cuisine ?? "?"] = (a[r.cuisine ?? "?"] ?? 0) + 1), a), {});
console.log(`${STARTER_RECIPES.length} recipes`, byCuisine);
if (problems.length) {
  console.error("Recipe check failed:\n" + problems.join("\n"));
  process.exit(1);
}
console.log("OK: no fish, shellfish or fish-derived ingredients.");
