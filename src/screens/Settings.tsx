import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useApp } from "../state";
import { blankProfile, db, getMeta, setMeta, uid } from "../db/db";
import { updateProfile, upsertPreference } from "../db/actions";
import { applyImport, downloadExport, parseImport, type ImportSummary } from "../db/exportImport";
import type { Profile } from "../db/types";
import { AI_ENABLED } from "../config";

export function SettingsScreen() {
  return (
    <>
      <ProfileCard />
      <MemoryCard />
      {AI_ENABLED && <AiCard />}
      <DataCard />
      <HouseholdCard />
      <p className="tiny muted" style={{ textAlign: "center" }}>
        Waistline keeps your data on this device. It doesn't give medical advice; talk to your doctor about health questions.
      </p>
    </>
  );
}

function ProfileCard() {
  const { profile, toast } = useApp();
  const [draft, setDraft] = useState<Profile>(profile);
  const [ctx, setCtx] = useState(profile.healthContext.join("\n"));
  const [food, setFood] = useState(profile.foodNotes.join("\n"));
  useEffect(() => {
    setDraft(profile);
    setCtx(profile.healthContext.join("\n"));
    setFood(profile.foodNotes.join("\n"));
  }, [profile.profileId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    await updateProfile(profile.profileId, {
      displayName: draft.displayName.trim() || "Me",
      heightCm: draft.heightCm,
      units: draft.units,
      goals: draft.goals,
      mealPatternDefault: draft.mealPatternDefault,
      healthContext: ctx.split("\n").map((s) => s.trim()).filter(Boolean),
      foodNotes: food.split("\n").map((s) => s.trim()).filter(Boolean),
    });
    toast("Profile saved");
  };

  return (
    <div className="card stack">
      <h2 className="card-title">Profile & goals</h2>
      <div className="grid-2 stack">
        <div className="field">
          <label htmlFor="p-name">Name</label>
          <input id="p-name" className="input" value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="p-height">Height (cm)</label>
          <input id="p-height" className="input" inputMode="decimal" value={draft.heightCm ?? ""} onChange={(e) => setDraft({ ...draft, heightCm: Number(e.target.value) || undefined })} />
        </div>
      </div>
      <div className="row wrap">
        <div className="field" style={{ flex: 1, minWidth: 140 }}>
          <span className="label">Waist unit</span>
          <div className="seg">
            {(["cm", "in"] as const).map((u) => (
              <button key={u} aria-pressed={draft.units.length === u} onClick={() => setDraft({ ...draft, units: { ...draft.units, length: u } })}>{u}</button>
            ))}
          </div>
        </div>
        <div className="field" style={{ flex: 1, minWidth: 140 }}>
          <span className="label">Weight unit</span>
          <div className="seg">
            {(["kg", "lb"] as const).map((u) => (
              <button key={u} aria-pressed={draft.units.weight === u} onClick={() => setDraft({ ...draft, units: { ...draft.units, weight: u } })}>{u}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="field">
        <label htmlFor="p-goal">Main goal</label>
        <textarea id="p-goal" className="textarea" style={{ minHeight: 64 }} value={draft.goals.primary} onChange={(e) => setDraft({ ...draft, goals: { ...draft.goals, primary: e.target.value } })} />
      </div>
      <div className="row wrap">
        <Stepper label="Strength sessions / week" value={draft.goals.strengthPerWeek} onChange={(v) => setDraft({ ...draft, goals: { ...draft.goals, strengthPerWeek: v } })} />
        <Stepper label="Cardio sessions / week" value={draft.goals.ridesPerWeek ?? 0} onChange={(v) => setDraft({ ...draft, goals: { ...draft.goals, ridesPerWeek: v } })} />
      </div>
      <div className="field">
        <span className="label">Default eating pattern</span>
        <div className="seg">
          <button aria-pressed={draft.mealPatternDefault === "one_main"} onClick={() => setDraft({ ...draft, mealPatternDefault: "one_main" })}>One main meal</button>
          <button aria-pressed={draft.mealPatternDefault === "earlier_plus_dinner"} onClick={() => setDraft({ ...draft, mealPatternDefault: "earlier_plus_dinner" })}>Earlier + dinner</button>
        </div>
      </div>
      <div className="field">
        <label htmlFor="p-food">Food notes (one per line)</label>
        <textarea id="p-food" className="textarea" placeholder="e.g. prefers lower-carb meals, favourite cuisines, usual drinks" value={food} onChange={(e) => setFood(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="p-ctx">Health context, self-reported (one per line)</label>
        <textarea id="p-ctx" className="textarea" style={{ minHeight: 64 }} placeholder="Optional, e.g. something your doctor mentioned" value={ctx} onChange={(e) => setCtx(e.target.value)} />
        <span className="tiny muted">Personal. Stays on this device, and is never treated as a diagnosis.</span>
      </div>
      {profile.usualWeightRangeKg && (
        <div className="tiny muted">Background: usual weight {profile.usualWeightRangeKg[0]}–{profile.usualWeightRangeKg[1]} kg (not a measurement).</div>
      )}
      <button className="btn" onClick={save}>Save profile</button>
    </div>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="field" style={{ flex: 1, minWidth: 150 }}>
      <span className="label">{label}</span>
      <div className="row" style={{ gap: 6 }}>
        <button className="btn ghost sm" aria-label={`Decrease ${label}`} onClick={() => onChange(Math.max(0, value - 1))}>−</button>
        <div style={{ minWidth: 30, textAlign: "center", fontWeight: 700, fontSize: 18 }}>{value}</div>
        <button className="btn ghost sm" aria-label={`Increase ${label}`} onClick={() => onChange(Math.min(14, value + 1))}>+</button>
      </div>
    </div>
  );
}

function MemoryCard() {
  const { profile, toast } = useApp();
  const prefs = useLiveQuery(() => db.preferences.where("profileId").equals(profile.profileId).toArray(), [profile.profileId]);
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  return (
    <div className="card stack" id="memory">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="card-title">What the app remembers</h2>
        <span className="tiny muted">Used to personalise suggestions</span>
      </div>
      {!prefs?.length ? (
        <div className="small muted">Nothing yet. Add things like spice level or foods to avoid; meal ideas use them.</div>
      ) : (
        <div className="list">
          {prefs.map((p) => (
            <div className="list-item" key={p.id} style={{ flexWrap: "wrap" }}>
              <div className="grow">
                <div className="small muted">{p.label} {p.source === "ai_confirmed" && <span className="badge neutral" style={{ marginLeft: 4 }}>from chat</span>}</div>
                <input
                  className="input"
                  style={{ minHeight: 40, marginTop: 4 }}
                  defaultValue={p.value}
                  aria-label={p.label}
                  onBlur={async (e) => {
                    const v = e.target.value.trim();
                    if (v && v !== p.value) {
                      await db.preferences.update(p.id, { value: v, updatedAt: Date.now() });
                      toast("Updated");
                    }
                  }}
                />
              </div>
              <button className="link small" style={{ color: "var(--danger)" }} onClick={() => db.preferences.delete(p.id)}>Forget</button>
            </div>
          ))}
        </div>
      )}
      <form
        className="row wrap"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!label.trim() || !value.trim()) return;
          const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "note";
          await upsertPreference(profile.profileId, key, label.trim(), value.trim());
          setLabel("");
          setValue("");
          toast("Saved");
        }}
      >
        <input className="input" style={{ flex: 1, minWidth: 140 }} placeholder="e.g. Spice level" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Preference name" />
        <input className="input" style={{ flex: 2, minWidth: 160 }} placeholder="e.g. medium, no coriander" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Preference value" />
        <button className="btn secondary" type="submit">Add</button>
      </form>
    </div>
  );
}

function AiCard() {
  const { ai, refreshAi, toast } = useApp();
  const [code, setCode] = useState("");
  useEffect(() => {
    getMeta<string>("aiAccessCode").then((c) => setCode(c ?? ""));
  }, []);
  return (
    <div className="card stack">
      <h2 className="card-title">AI</h2>
      <div className="row">
        <span className={`badge ${ai.ai ? "measured" : "neutral"}`}>{ai.mode === "claude" ? "On" : ai.mode === "mock" ? "Test mode" : ai.reachable ? "Off" : "Server unreachable"}</span>
        <span className="small muted">{ai.ai ? "Requests send only this profile's relevant context." : "Logging, charts and meal ideas work without AI."}</span>
      </div>
      {ai.accessCodeRequired && (
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault();
            await setMeta("aiAccessCode", code.trim());
            toast("Access code saved");
          }}
        >
          <input className="input" type="password" placeholder="Server access code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="AI access code" />
          <button className="btn secondary" type="submit">Save</button>
        </form>
      )}
      <button className="link small" style={{ alignSelf: "flex-start" }} onClick={refreshAi}>Check again</button>
    </div>
  );
}

function DataCard() {
  const { toast } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<ImportSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const lastExport = useLiveQuery(() => getMeta<number>("lastExportAt"), []);
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
  }, []);

  return (
    <div className="card stack">
      <h2 className="card-title">Your data</h2>
      <div className="small muted">
        Everything is stored on this device{persisted ? " (protected from automatic clean-up)" : ""}. Export a backup now and then, especially before changing phones.
        {lastExport ? ` Last export: ${new Date(lastExport).toLocaleDateString()}.` : ""}
      </div>
      <div className="row wrap">
        <button className="btn" style={{ flex: 1 }} onClick={() => downloadExport().then(() => toast("Export downloaded"))}>Export backup</button>
        <button className="btn ghost" style={{ flex: 1 }} onClick={() => fileRef.current?.click()}>Import backup…</button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            setErr(null);
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              setPending(parseImport(await f.text()));
            } catch (x) {
              setErr((x as Error).message);
            }
          }}
        />
      </div>
      {err && <div className="error-text">{err}</div>}
      {pending && (
        <div className="banner warn stack">
          <div>
            This backup has {pending.profiles} profile{pending.profiles > 1 ? "s" : ""}, {pending.measurements} measurements, {pending.workouts} workouts, {pending.mealLogs} meal logs and {pending.pantry} pantry items
            (exported {new Date(pending.file.exportedAt).toLocaleString()}).
          </div>
          <div><b>Importing replaces all data on this device.</b> Export first if you want to keep what's here.</div>
          <div className="row">
            <button className="btn ghost" style={{ flex: 1 }} onClick={() => setPending(null)}>Cancel</button>
            <button
              className="btn danger"
              style={{ flex: 1 }}
              onClick={async () => {
                await applyImport(pending.file);
                setPending(null);
                toast("Backup restored");
              }}
            >
              Replace & import
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function HouseholdCard() {
  const { profile, toast } = useApp();
  const profiles = useLiveQuery(() => db.profiles.toArray(), []);
  const [name, setName] = useState("");
  return (
    <div className="card">
      <details className="guide">
        <summary>
          <span className="card-title" style={{ margin: 0 }}>Household (preview)</span>
          <span className="muted">+</span>
        </summary>
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="small muted">
            Profiles on this device keep their own measurements, workouts, meal logs, preferences and AI chats. The pantry and recipes are shared.
            Switching profiles changes the view only; it is not a privacy lock.
          </div>
          <div className="list">
            {profiles?.map((p) => (
              <div className="list-item" key={p.profileId}>
                <div className="grow">{p.displayName}</div>
                {p.profileId === profile.profileId ? (
                  <span className="badge measured">Active</span>
                ) : (
                  <button className="btn sm secondary" onClick={async () => { await setMeta("activeProfileId", p.profileId); toast(`Switched to ${p.displayName}`); }}>Switch</button>
                )}
              </div>
            ))}
          </div>
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              const id = uid();
              await db.profiles.add(blankProfile(id, profile.householdId, name.trim()));
              setName("");
              toast(`Added ${name.trim()}`);
            }}
          >
            <input className="input" placeholder="Name for a second profile" value={name} onChange={(e) => setName(e.target.value)} aria-label="New profile name" />
            <button className="btn secondary" type="submit">Add</button>
          </form>
        </div>
      </details>
    </div>
  );
}
