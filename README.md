# Waistline

A personal, mobile-first lifestyle app: track waist (primary) and weight (secondary), follow a calm weekly exercise plan, and decide meals from the food you already have.

**Version 1 is tracking-only, with no AI.** It is a static, installable PWA hosted on GitHub Pages. Everything runs on your device and works offline. Your data stays in the browser's IndexedDB.

What's in v1:

- **Progress:** waist and weight charts with 7-day trend lines, 4/8/12-week changes, and a plain-language summary. You can edit, delete and backdate entries, and there's a guide on how to measure your waist.
- **Today:** today's planned session with one-tap logging, this week's strength and cardio counts, quick logging, and a meal idea.
- **Move:** an editable weekly plan, mostly cardio (stationary bike, treadmill, outdoor rides) with 2 strength days (bench press plus bodyweight legs and back). There are no streaks.
- **Meals:** type what you have and the app matches it against a library of **75 original recipes**: Chinese first, then Japanese and Thai, plus a few Korean, Vietnamese and others. Most lean lower-carb, and each has portions for two people.
  - Filters: Quick, Lower-carb, Smaller meal, No rice, Vegetarian, and cuisine.
  - Coffee and bubble-tea calorie estimates, clearly labelled as estimates.
- **Fish-free and shellfish-free:** stored as preferences in your profile and always applied. No recipe uses fish, shellfish or any ingredient made from them (fish sauce, oyster sauce, bonito dashi). They use soy with lime, mushroom stir-fry sauce, and kombu-shiitake dashi instead. `npm run check:recipes` enforces this, and it runs on every deploy.
- **Settings:** units, goals, preferences, export/import backup, and household profiles.

The AI helper (chat with reviewable proposals) is already written for **step 2**, but it is switched off in the v1 build and the v1 build doesn't depend on it. See [Step 2: AI](#step-2-ai) below. [PLAN.md](PLAN.md) has the design decisions.

---

## Run it on your PC

Needs Node.js 20+.

```powershell
npm install
npm run dev
```

Open <http://localhost:5173>. To try the production build instead, run `npm start`; it builds the app and serves it at <http://localhost:4173>.

## Put it on GitHub Pages

One-time setup. You do these steps yourself.

1. Install Git and the GitHub CLI: `winget install --source winget Git.Git GitHub.cli`. Then open a new terminal.
2. Sign in: `gh auth login`.
3. In this folder, run each of these:

   ```powershell
   git init -b main
   ```
   ```powershell
   git add .
   ```
   ```powershell
   git commit -m "Waistline v1"
   ```
   ```powershell
   gh repo create SelfProject --private --source . --push
   ```

   > GitHub Pages on a **private** repo needs a paid GitHub plan. On a free account, use `--public` instead. The code becomes public, but your data never leaves your phone.
4. On GitHub, open the repo, then **Settings → Pages → Build and deployment → Source: GitHub Actions**.
5. Every push to `main` now runs `.github/workflows/deploy-pages.yml`: typecheck → recipe check → build → deploy. The site appears at `https://<your-username>.github.io/SelfProject/`.

The workflow sets the app's base path from the repo name automatically, so renaming the repo just works. To build for a different path locally, set `VITE_BASE`:

```powershell
$env:VITE_BASE="/SelfProject/"; npm run build
```

## Install on your phone

Open the Pages URL on your phone, then:

- **iPhone (Safari):** Share → **Add to Home Screen**. Always open the app from the icon. Installed apps keep their storage, but a plain Safari tab can be cleared after a few weeks without use.
- **Android (Chrome):** ⋮ menu → **Install app** (or *Add to Home screen*).

After the first load it works offline. Updates arrive the next time you open the app while online.

Data is per device and per browser. **Settings → Export backup** downloads a JSON file. **Import backup** restores it, for example when you move to a new phone. Export now and then.

## Exercise plan

The starter week (edit anything in **Move → Edit plan**):

| Day | Session |
|---|---|
| Mon | Steady indoor ride, 40 min |
| Tue | Strength A: bench press, split squats, rows or back extensions, push-ups, plank |
| Wed | Incline treadmill walk, 45 min |
| Thu | Indoor ride with short efforts, 30 min |
| Fri | Strength B: bench press, step-ups, glute bridges, push-ups, side plank |
| Sat | Outdoor ride, 50 min |
| Sun | Rest / optional walk |

On Today, **Done, log it** logs the planned session. **Did something else** logs whatever you actually did.

## Recipes

The starter recipes live in `src/data/starterRecipes.ts`. They are original and were not copied from any website. To add one, copy an existing entry, give it a unique slug, and then run:

```powershell
npm run check:recipes
```

The check fails on any fish or shellfish ingredient and on duplicate slugs. When you change a starter recipe, it updates on the next app load. Recipes you saved yourself are never touched.

## Data model and export format

- The IndexedDB database `waistline` is versioned with Dexie (`SCHEMA_VERSION` in `src/db/db.ts`). Schema changes add a new `db.version(n)` block; old blocks are never edited.
- A household (`householdId`) is created on first run, with one profile that has a stable `profileId`.
- **Personal records** (keyed by `profileId`): measurements, workouts, meal logs, day plans, favourites, preferences, the exercise plan, goals, and (in step 2) AI chats and proposals.
- **Shared records** (keyed by `householdId`): pantry and recipes. Recipes carry per-person `portions`, so one dinner can serve two people with different amounts.
- Export file: `{ format: "waistline-export", formatVersion: 1, schemaVersion, householdId, activeProfileId, profiles[], personal{…}, shared{…} }`. Import validates the file, rejects records that belong to a profile missing from the file, and keeps every ID exactly as exported.

Canonical units are cm and kg. Display can switch to in or lb in Settings.

## Adding a second profile on the same device

Settings → **Household (preview)** → enter a name → **Add**, then **Switch**. The new profile starts fresh, with its own measurements, plan and goals, and it shares the pantry and recipes.

A profile selector on a shared device **switches views. It is not privacy.** Anyone holding the unlocked phone can switch. Real privacy needs separate devices or accounts (below).

## Path to separate phones (later)

1. **Accounts:** add authentication (passkeys or email magic links) and map each account to a `profileId`.
2. **Household invitations:** the owner creates an invite for the `householdId`. The invitee accepts and gets their own profile.
3. **Sync with server-side access control:** personal tables are readable only by their own profile. Shared tables (pantry, recipes) are readable by household members. IndexedDB stays as the offline cache.
4. **Shared meal planning:** uses only the preferences each person marked "share with household" (`Preference.shareWithHousehold`).

The data shape (ownership on every record, a versioned export) was designed so this becomes a sync layer, not a rewrite.

## Step 2: AI

The AI code is in the repo but switched off in v1 (`VITE_ENABLE_AI` is unset, so the Ask AI tab and the AI buttons don't appear). GitHub Pages serves static files only, so the AI endpoint needs a Node host such as Vercel.

- **Try it locally:** copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`, or set `AI_MOCK=1` for canned answers. Then run `npm run dev:ai` (hot reload) or `npm run start:ai` (app and API on <http://localhost:8787>).
- **Deploy:** import the repo on Vercel and add `VITE_ENABLE_AI=true`, `ANTHROPIC_API_KEY` and `APP_ACCESS_TOKEN` as environment variables. `vercel.json` and `api/` are already set up.
- The model is `claude-opus-5-5`, with structured JSON output. The AI only **proposes** changes, and nothing changes until you accept. Trends are computed in app code. The AI explains them and never infers body-fat %.

## Project layout

```
src/screens/          Today, Progress, Meals, Move, Settings (+ AskAI for step 2)
src/data/             starter recipes, default exercise plan
src/lib/              trend maths, units, dates, pantry matching, estimates, exercise helpers
src/db/               Dexie schema, actions (all writes), export/import
src/components/       chart, sheets, meal card, icons
scripts/              recipe checker, icon generator
.github/workflows/    GitHub Pages deploy
server/, api/, shared/  step-2 AI endpoint (not used by v1)
```

Scripts: `npm run typecheck`, `npm run check:recipes`, `npm run build`, `npm run icons`.
