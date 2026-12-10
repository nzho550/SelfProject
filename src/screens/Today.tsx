import { useLiveQuery } from "dexie-react-hooks";
import { useApp } from "../state";
import { useRef, useState } from "react";
import { db, getMeta, setMeta } from "../db/db";
import { downloadExport } from "../db/exportImport";
import { addWorkout, setDayPattern, unplanMeal } from "../db/actions";
import { formatRelative, startOfWeek, today } from "../lib/dates";
import { fmtDelta, fmtValue } from "../lib/units";
import { DIET_PREFS, dietExclusions, matchRecipes } from "../lib/food";
import { trendSummary } from "../lib/trend";
import { planForDate, sessionDone, WORKOUT_LABEL } from "../lib/exercise";
import { IconBike, IconPlate, IconScale, IconTape } from "../components/Icons";
import { MealCard, fromRecipe } from "../components/MealCard";
import type { MeasurementKind } from "../db/types";

export function TodayScreen() {
  const { profile, openSheet, go } = useApp();
  const t = today();
  const pid = profile.profileId;

  const latest = useLiveQuery(async () => {
    const get = (kind: MeasurementKind) =>
      db.measurements.where("[profileId+kind+date]").between([pid, kind, ""], [pid, kind, "￿"]).last();
    const waistAll = await db.measurements.where("[profileId+kind+date]").between([pid, "waist", ""], [pid, "waist", "￿"]).toArray();
    return { waist: await get("waist"), weight: await get("weight"), waistPts: waistAll.map((m) => ({ date: m.date, value: m.value })) };
  }, [pid]);
  const plan = useLiveQuery(() => db.dayPlans.get(`${pid}:${t}`), [pid, t]);
  const week = useLiveQuery(
    () => db.workouts.where("[profileId+date]").between([pid, startOfWeek(t)], [pid, "￿"]).toArray(),
    [pid, t],
  );
  const suggestion = useLiveQuery(async () => {
    const [pantry, recipes, favs, prefs] = await Promise.all([
      db.pantry.where("householdId").equals(profile.householdId).toArray(),
      db.recipes.toArray(),
      db.favourites.where("profileId").equals(pid).toArray(),
      db.preferences.where("profileId").equals(pid).toArray(),
    ]);
    const pattern = (await db.dayPlans.get(`${pid}:${t}`))?.pattern ?? profile.mealPatternDefault;
    const names = pantry.filter((p) => p.scope === "shared" || p.ownerProfileId === pid).map((p) => p.name);
    const exclude = dietExclusions(prefs.map((p) => p.key).filter((k) => k in DIET_PREFS));
    const ranked = matchRecipes(recipes, names, { exclude }, new Set(favs.map((f) => f.recipeId)));
    const main = ranked.filter((r) => r.recipe.mealType === "main");
    // With an empty pantry, rotate through the library by day for variety.
    const dayNum = Math.floor(Date.now() / 86_400_000);
    const pick = names.length ? main[0] : main[dayNum % Math.max(main.length, 1)];
    const smallerAll = ranked.filter((r) => r.recipe.mealType === "smaller");
    const smaller = names.length ? smallerAll[0] : smallerAll[dayNum % Math.max(smallerAll.length, 1)];
    return { pick, smaller: pattern === "earlier_plus_dinner" ? smaller : undefined, hasPantry: names.length > 0 };
  }, [pid, profile.householdId, t, profile.mealPatternDefault]);

  const pattern = plan?.pattern ?? profile.mealPatternDefault;
  const strength = week?.filter((w) => w.type === "strength").length ?? 0;
  const cardio = week?.filter((w) => w.type !== "strength").length ?? 0;
  const cardioMin = week?.filter((w) => w.type !== "strength").reduce((a, w) => a + w.minutes, 0) ?? 0;

  return (
    <>
      <BackupNudge />
      <div className="quick-grid">
        <button className="quick" onClick={() => openSheet({ kind: "measurement", measurementKind: "waist" })}>
          <span className="qi"><IconTape /></span>Log waist
        </button>
        <button className="quick" onClick={() => openSheet({ kind: "measurement", measurementKind: "weight" })}>
          <span className="qi"><IconScale /></span>Log weight
        </button>
        <button className="quick" onClick={() => openSheet({ kind: "workout" })}>
          <span className="qi"><IconBike /></span>Log workout
        </button>
        <button className="quick warm" onClick={() => go("meals")}>
          <span className="qi"><IconPlate /></span>Plan a meal
        </button>
      </div>

      <TodaySession />

      <div className="grid-2 stack">
        <div className="card">
          <div className="card-head">
            <h2 className="card-title">Latest</h2>
            <button className="link small" onClick={() => go("progress")}>Progress →</button>
          </div>
          <div className="row" style={{ alignItems: "stretch", gap: 0 }}>
            <LatestStat label="Waist" kind="waist" m={latest?.waist} loading={!latest} onAdd={() => openSheet({ kind: "measurement", measurementKind: "waist" })} />
            <div style={{ width: 1, background: "var(--line)", margin: "0 14px" }} />
            <LatestStat label="Weight" kind="weight" m={latest?.weight} loading={!latest} onAdd={() => openSheet({ kind: "measurement", measurementKind: "weight" })} />
          </div>
          {latest && (latest.waist || latest.weight) ? (
            <p className="small muted" style={{ margin: "12px 0 0" }}>
              {trendSummary("waist", latest.waistPts, 4, {
                value: (v) => fmtValue("waist", v, profile.units),
                delta: (d) => fmtDelta("waist", d, profile.units),
              })}
            </p>
          ) : latest ? (
            <p className="small muted" style={{ margin: "12px 0 0" }}>
              Your history starts with your first entry. Waist is the main signal here; weight is secondary.
            </p>
          ) : null}
        </div>

        <div className="card">
          <div className="card-head">
            <h2 className="card-title">This week</h2>
            <button className="link small" onClick={() => go("move")}>Plan →</button>
          </div>
          <div className="stat-row">
            <div className="stat"><div className="v">{strength}<span className="muted small"> / {profile.goals.strengthPerWeek}</span></div><div className="k">Strength sessions</div></div>
            <div className="stat"><div className="v">{cardio}{profile.goals.ridesPerWeek ? <span className="muted small"> / {profile.goals.ridesPerWeek}</span> : null}</div><div className="k">Cardio sessions</div></div>
            <div className="stat"><div className="v">{cardioMin}</div><div className="k">Cardio minutes</div></div>
          </div>
          {strength >= profile.goals.strengthPerWeek && profile.goals.strengthPerWeek > 0 && (
            <p className="small" style={{ margin: "10px 0 0", color: "var(--primary)" }}>Strength goal met for this week.</p>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h2 className="card-title">Today's eating pattern</h2>
        </div>
        <div className="seg" role="group" aria-label="Meal pattern for today">
          <button aria-pressed={pattern === "one_main"} onClick={() => setDayPattern(profile, t, "one_main")}>One main meal</button>
          <button aria-pressed={pattern === "earlier_plus_dinner"} onClick={() => setDayPattern(profile, t, "earlier_plus_dinner")}>Smaller earlier + dinner</button>
        </div>
        {plan && plan.planned.length > 0 && (
          <div className="list" style={{ marginTop: 10 }}>
            {plan.planned.map((p) => (
              <div className="list-item" key={p.slot}>
                <span className="badge neutral">{p.slot === "main" ? "Main" : p.slot === "earlier" ? "Earlier" : "Dinner"}</span>
                <div className="grow">{p.title}</div>
                <button className="link small" onClick={() => openSheet({ kind: "meal-log", title: p.title, recipeId: p.recipeId, slot: p.slot })}>Log</button>
                <button className="link small" style={{ color: "var(--muted)" }} onClick={() => unplanMeal(profile, t, p.slot)}>Remove</button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="section-label">Meal idea</div>
      {suggestion?.pick ? (
        <>
          {suggestion.smaller && <MealCard meal={fromRecipe(suggestion.smaller.recipe, suggestion.smaller.matched, [])} compact />}
          <MealCard meal={fromRecipe(suggestion.pick.recipe, suggestion.pick.matched, suggestion.hasPantry ? suggestion.pick.missing : [])} compact />
          {!suggestion.hasPantry && (
            <button className="link small" style={{ alignSelf: "flex-start" }} onClick={() => go("meals")}>
              Add what's in your fridge for ideas that use it →
            </button>
          )}
        </>
      ) : (
        <div className="card"><div className="skeleton" style={{ height: 90 }} /></div>
      )}
    </>
  );
}

const BACKUP_EVERY_DAYS = 30;
const SNOOZE_DAYS = 7;
const DAY_MS = 86_400_000;

/**
 * Data lives only on this device, so nudge for a backup when the newest copy elsewhere
 * (last export or restored backup) is over 30 days old and there's something worth keeping.
 */
function BackupNudge() {
  const { toast } = useApp();
  const due = useLiveQuery(async () => {
    const [lastExport, imported, snoozedUntil] = await Promise.all([
      getMeta<number>("lastExportAt"),
      getMeta<number>("importedAt"),
      getMeta<number>("backupNudgeSnoozedUntil"),
    ]);
    if (snoozedUntil && snoozedUntil > Date.now()) return false;
    const [m, w] = await Promise.all([db.measurements.orderBy("id").toArray(), db.workouts.orderBy("id").toArray()]);
    const oldest = Math.min(...[...m, ...w].map((r) => r.createdAt));
    if (!Number.isFinite(oldest)) return false; // nothing logged yet
    const safeSince = Math.max(lastExport ?? 0, imported ?? 0, oldest);
    return Date.now() - safeSince > BACKUP_EVERY_DAYS * DAY_MS;
  }, []);
  if (!due) return null;
  return (
    <div className="banner small stack" role="status" style={{ gap: 8 }}>
      <span>Your entries live only on this phone. It's been a while since your last backup, so save a copy somewhere safe (Drive or email).</span>
      <div className="row wrap">
        <button className="btn sm" onClick={() => downloadExport().then(() => toast("Backup downloaded"))}>Export backup</button>
        <button className="btn sm ghost" onClick={() => setMeta("backupNudgeSnoozedUntil", Date.now() + SNOOZE_DAYS * DAY_MS)}>Later</button>
      </div>
    </div>
  );
}

function TodaySession() {
  const { profile, toast, openSheet, go } = useApp();
  const t = today();
  const plan = planForDate(profile, t);
  const logged = useLiveQuery(() => db.workouts.where("[profileId+date]").equals([profile.profileId, t]).toArray(), [profile.profileId, t]);
  const done = logged ? sessionDone(plan, logged) : undefined;
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // state alone can miss two taps that land before a re-render

  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="card-title">Today's movement</h2>
        <span className="badge suggest">Suggested</span>
      </div>
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <div>
          <div className="h3">{plan.title}</div>
          <div className="small muted">
            {plan.type === "rest" ? "Rest or an easy walk" : `${WORKOUT_LABEL[plan.type]} · ${plan.minutes} min`}
          </div>
        </div>
      </div>
      {plan.details.length > 0 && (
        <ul className="small" style={{ margin: 0, paddingLeft: 18, color: "var(--ink-2)" }}>
          {plan.details.map((d) => <li key={d}>{d}</li>)}
        </ul>
      )}
      {done ? (
        <div className="banner small" style={{ background: "var(--primary-softer)", borderColor: "var(--primary-soft)", color: "var(--primary)" }}>
          Done: {WORKOUT_LABEL[done.type]}, {done.minutes} min. Nice work.
        </div>
      ) : plan.type === "rest" ? (
        <div className="row wrap">
          <button className="btn sm secondary" onClick={() => openSheet({ kind: "workout" })}>Log a walk or anything else</button>
        </div>
      ) : (
        <div className="row wrap">
          <button
            className="btn"
            style={{ flex: 1 }}
            disabled={saving}
            onClick={async () => {
              if (plan.type === "rest" || savingRef.current) return;
              savingRef.current = true; // a quick double tap must not log the session twice
              setSaving(true);
              try {
                await addWorkout({ profileId: profile.profileId, type: plan.type, date: t, minutes: plan.minutes, note: plan.title });
                toast(`Logged ${plan.title.toLowerCase()}`);
              } finally {
                savingRef.current = false;
                setSaving(false);
              }
            }}
          >
            Done, log it
          </button>
          <button className="btn ghost" onClick={() => openSheet({ kind: "workout" })}>Did something else</button>
        </div>
      )}
      <button className="link small" style={{ alignSelf: "flex-start" }} onClick={() => go("move")}>See the week →</button>
    </div>
  );
}

function LatestStat({ label, kind, m, loading, onAdd }: { label: string; kind: MeasurementKind; m?: { value: number; date: string }; loading: boolean; onAdd: () => void }) {
  const { profile } = useApp();
  if (loading) return <div style={{ flex: 1 }}><div className="skeleton" style={{ height: 56 }} /></div>;
  if (!m) {
    return (
      <div style={{ flex: 1 }}>
        <div className="small muted">{label}</div>
        <button className="link" onClick={onAdd}>+ Add first</button>
      </div>
    );
  }
  const [num, unit] = fmtValue(kind, m.value, profile.units).split(" ");
  return (
    <button onClick={onAdd} style={{ flex: 1, background: "none", border: 0, padding: 0, textAlign: "left" }} aria-label={`${label} ${num} ${unit}, ${formatRelative(m.date)}. Log new`}>
      <div className="small muted">{label}</div>
      <div className="big-number">{num}<span className="unit">{unit}</span></div>
      <div className="tiny muted">{formatRelative(m.date)}</div>
    </button>
  );
}
