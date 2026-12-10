# Waistline — implementation plan (v1)

## Platform decision: installable PWA, not a native app (for now)

**Recommendation: a TypeScript React Progressive Web App with on-device IndexedDB storage and a small Node server for AI.**

| Need | PWA | Native (Android/iOS) |
|---|---|---|
| Works on your phone *and* desktop | One codebase, any browser | Two builds (or React Native/Capacitor) |
| Offline logging | Service worker + IndexedDB | Yes |
| Data stays on device | Yes (IndexedDB) + export file | Yes |
| Install on home screen | Yes ("Add to Home Screen"), full-screen | Yes, via store or sideload |
| App-store accounts / review | Not needed | Apple $99/yr, Google $25, review cycles |
| Keep the AI key off the phone | Server endpoint | Still needs a server |
| Apple Health / Google Fit, widgets | Not available | Available |

Everything you asked for (logging, charts, meals, AI chat, offline, export) works well as a PWA. The things only native gives you (HealthKit sync, home-screen widgets, background reminders on iOS) aren't in v1. If you want them later, the same React code can be wrapped with **Capacitor** into Android/iOS apps without a rewrite, which is why this is the future-proof choice.

Known PWA caveats, handled in the design:
- iOS can clear website storage that hasn't been used for a while *in a Safari tab*. Installed home-screen apps are exempt. The app also asks the browser for persistent storage and makes export/backup one tap.
- To install on a phone, the app must be served over **HTTPS** (localhost is exempt on the same machine only). The README covers a free deploy and a quick tunnel for testing.

## Architecture

```
React PWA (Vite, TS)  ──IndexedDB (Dexie, versioned schema)
  │  service worker (offline shell)
  └─ fetch /api/ai/*  ──►  Node server (Express) ──► Anthropic API (key in server .env)
                            validates structured output (zod) before returning proposals
```

- **Client**: React 18 + TypeScript, Vite, `vite-plugin-pwa`, Dexie for IndexedDB, zod, hand-built SVG charts (light, crisp, fully styleable).
- **Server**: Express. Serves the built app and `/api/ai/chat`, `/api/ai/meals`. Reads `ANTHROPIC_API_KEY` from `.env`. With no key, `/api/health` reports `ai: false` and the UI falls back to the offline meal matcher and plain logging.
- **One run command**: `npm run dev` (Vite + server) for development, `npm start` (build + serve) for use.

## Data model (versioned, profile-scoped)

Every record has `id`, `createdAt`, `updatedAt`, and either `profileId` (personal) or `householdId` (shared).

- `meta`: `schemaVersion`, `householdId`, `activeProfileId`
- `profiles`: `profileId`, name, sex, heightCm, background weight range, goals (waist-first, strength sessions/week = 2), meal pattern default, health context (self-reported), units
- **Personal (profileId)**: `measurements` (kind waist|weight, value in cm/kg, date, note), `workouts` (indoor ride, outdoor ride, treadmill walk, strength; minutes, distance, notes), `mealLogs` (what was eaten, portion, liked, hungry later, optional estimates flagged `estimated`), `drinkLogs`, `preferences` (key/value with source "confirmed by you"), `chats`, `proposals` (pending/accepted/rejected)
- **Shared (householdId)**: `pantry` (ingredients, leftovers with `isLeftover`), `recipes` (starter library + AI-saved; favourites are per-profile `favourites` table), `sharedPreferences` (only what a person explicitly shares)
- Export file: `{ format: "waistline-export", formatVersion: 1, schemaVersion, exportedAt, householdId, profiles[], personal: {profileId: {...}}, shared: {...} }`. Import validates with zod and preserves ownership.

## Screens

1. **Today** (default): quick actions Log waist / Log weight / Log workout / Plan a meal (bottom sheets, numeric keypad, 2–3 taps), latest waist + weight with dates, today's meal pattern toggle (one main meal / smaller earlier meal + dinner), one meal suggestion from the pantry, strength sessions this week vs goal (no streaks).
2. **Progress**: waist chart (primary), weight chart (secondary), raw points + 7-day rolling-average trend line when ≥ 5 entries, 4/8/12-week change computed in code, missing days left blank, edit/delete/backdate entries, measurement guide.
3. **Meals**: pantry in plain language ("eggs, tofu, bok choy, cooked rice") parsed into chips, constraints, 2–3 options (AI or offline matcher from starter library) with portions, prep time, steps, swaps, optional *estimated* kcal/macros; save favourite, log eaten, liked / hungry later; drinks helper (coffee milk amount, bubble tea size/sweetness/toppings) with neutral language.
4. **Ask AI**: chat, shortcuts, "Based on" evidence chips showing the exact measurements/dates/logs sent, at most one focused follow-up question, proposed-update cards (Accept / Reject) for preferences, measurement corrections, goals, meal plans. Memory page lists remembered preferences, editable.

## AI safety and correctness rules

- Trends, deltas, unit conversions computed in app code and sent as facts; the model explains them.
- The model returns JSON (`reply`, `followUpQuestion?`, `assumptions[]`, `proposals[]`, `mealOptions[]`); server validates with zod, client re-validates before showing actions. Invalid proposals are dropped, never applied.
- Nothing changes without an Accept tap. Corrections show the dated entry, old → new.
- System prompt forbids body-fat %, "fat lost" claims, diagnoses, meal skipping to offset drinks; prefers portions/swaps/routines before calorie targets; treats day-to-day fluctuation as noise.
- Only the active profile's minimal context is sent (recent 12 weeks summary, latest entries, preferences, pantry).

## Household path (not in v1 UI)

Stable `profileId` and `householdId` from first run; shared vs personal tables; shared meal options carry per-person portions (`portions: [{profileId, amount}]`). README documents adding a second profile and the future accounts/invitations/server ACL model.

## Verification

Run on phone (390 px) and desktop (1280 px) widths: log 78 kg + waist, backdate and correct an entry, reload and confirm persistence, pantry → meal suggestion, accept and reject an AI proposal (with a stubbed AI mode for testing), and repeat core flows with no API key.
