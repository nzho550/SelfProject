import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useApp } from "../state";
import { db } from "../db/db";
import { updateProfile } from "../db/actions";
import type { PlanDay, WorkoutType } from "../db/types";
import { DAY_NAMES, DEFAULT_EXERCISE_PLAN } from "../data/exercisePlan";
import { planFor, sessionDone, WORKOUT_LABEL } from "../lib/exercise";
import { addDays, formatRelative, startOfWeek, today } from "../lib/dates";
import { buildIcs, calendarSessions, downloadIcs, googleCalendarUrl } from "../lib/calendar";

const TYPES: (WorkoutType | "rest")[] = ["indoor_ride", "outdoor_ride", "treadmill_walk", "strength", "rest"];

export function MoveScreen() {
  const { profile, openSheet } = useApp();
  const [editing, setEditing] = useState(false);
  const t = today();
  const monday = startOfWeek(t);
  const plan = planFor(profile);
  const week = useLiveQuery(
    () => db.workouts.where("[profileId+date]").between([profile.profileId, monday], [profile.profileId, addDays(monday, 6) + "￿"]).toArray(),
    [profile.profileId, monday],
  );
  const recent = useLiveQuery(
    () => db.workouts.where("profileId").equals(profile.profileId).reverse().sortBy("date").then((r) => r.slice(0, 10)),
    [profile.profileId],
  );

  if (editing) return <PlanEditor initial={plan} onDone={() => setEditing(false)} />;

  const strength = week?.filter((w) => w.type === "strength").length ?? 0;
  const cardioMin = week?.filter((w) => w.type !== "strength").reduce((a, w) => a + w.minutes, 0) ?? 0;

  return (
    <>
      <div className="banner small">
        Mostly cardio for weight loss, plus 2 strength sessions to keep your muscle. Swap days around freely. Missing a day is fine; just pick up with the next one.
      </div>
      <div className="card">
        <div className="card-head">
          <h2 className="card-title">This week</h2>
          <span className="small muted">{strength}/{profile.goals.strengthPerWeek} strength · {cardioMin} cardio min</span>
        </div>
        <div className="list">
          {plan.map((p, i) => {
            const date = addDays(monday, i);
            const logged = week?.filter((w) => w.date === date) ?? [];
            const done = sessionDone(p, logged);
            const isToday = date === t;
            return (
              <div className="list-item" key={i} style={isToday ? { background: "var(--primary-softer)", margin: "0 -10px", padding: "12px 10px", borderRadius: 12 } : undefined}>
                <div style={{ width: 44 }} className="small">
                  <b>{DAY_NAMES[i].slice(0, 3)}</b>
                  {isToday && <div className="tiny" style={{ color: "var(--primary)" }}>Today</div>}
                </div>
                <div className="grow">
                  <div style={{ fontWeight: 650 }}>{p.title}</div>
                  <div className="tiny muted">{p.type === "rest" ? "Rest / easy walk" : `${WORKOUT_LABEL[p.type]} · ${p.minutes} min`}</div>
                </div>
                {done ? (
                  <span className="badge measured">Done</span>
                ) : logged.length ? (
                  <span className="badge neutral">{WORKOUT_LABEL[logged[0].type]}</span>
                ) : date < t && p.type !== "rest" ? (
                  <span className="tiny muted">—</span>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="row wrap" style={{ marginTop: 10 }}>
          <button className="btn sm secondary" onClick={() => openSheet({ kind: "workout" })}>+ Log workout</button>
          <button className="btn sm ghost" onClick={() => setEditing(true)}>Edit plan</button>
        </div>
      </div>

      <RemindersCard plan={plan} profileId={profile.profileId} />

      <div className="card">
        <div className="card-head">
          <h2 className="card-title">Recent workouts</h2>
          <span className="badge measured">Logged</span>
        </div>
        {!recent?.length ? (
          <div className="small muted">Nothing logged yet. Today's suggested session is on the Today screen, one tap to log.</div>
        ) : (
          <div className="list">
            {recent.map((w) => (
              <div className="list-item" key={w.id}>
                <div className="grow">
                  <div style={{ fontWeight: 650 }}>{WORKOUT_LABEL[w.type]} · {w.minutes} min{w.distanceKm ? ` · ${w.distanceKm} km` : ""}</div>
                  {w.note && <div className="tiny muted">{w.note}</div>}
                </div>
                <div className="small muted">{formatRelative(w.date)}</div>
                <button className="link small" style={{ color: "var(--muted)" }} onClick={() => db.workouts.delete(w.id)} aria-label="Delete workout">Delete</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function PlanEditor({ initial, onDone }: { initial: PlanDay[]; onDone: () => void }) {
  const { profile, toast } = useApp();
  const [days, setDays] = useState<PlanDay[]>(initial.map((d) => ({ ...d, details: [...d.details] })));
  const [goals, setGoals] = useState({ strength: profile.goals.strengthPerWeek, cardio: profile.goals.ridesPerWeek ?? 0 });
  const set = (i: number, patch: Partial<PlanDay>) => setDays(days.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  return (
    <>
      <div className="card stack">
        <h2 className="card-title">Weekly goals</h2>
        <div className="row wrap">
          <Stepper label="Strength sessions / week" value={goals.strength} onChange={(v) => setGoals({ ...goals, strength: v })} />
          <Stepper label="Cardio sessions / week" value={goals.cardio} onChange={(v) => setGoals({ ...goals, cardio: v })} />
        </div>
      </div>
      {days.map((d, i) => (
        <div className="card stack" key={i}>
          <div className="h3">{DAY_NAMES[i]}</div>
          <div className="chips" role="group" aria-label={`${DAY_NAMES[i]} type`}>
            {TYPES.map((ty) => (
              <button key={ty} className="chip" aria-pressed={d.type === ty} onClick={() => set(i, { type: ty, minutes: ty === "rest" ? 0 : d.minutes || 30 })}>
                {WORKOUT_LABEL[ty]}
              </button>
            ))}
          </div>
          <div className="row">
            <div className="field" style={{ flex: 2 }}>
              <label htmlFor={`t${i}`}>Title</label>
              <input id={`t${i}`} className="input" value={d.title} onChange={(e) => set(i, { title: e.target.value })} />
            </div>
            {d.type !== "rest" && (
              <div className="field" style={{ flex: 1 }}>
                <label htmlFor={`m${i}`}>Minutes</label>
                <input id={`m${i}`} className="input" inputMode="numeric" value={d.minutes || ""} onChange={(e) => set(i, { minutes: Math.min(300, Number(e.target.value) || 0) })} />
              </div>
            )}
          </div>
          <div className="field">
            <label htmlFor={`d${i}`}>Notes (one per line)</label>
            <textarea id={`d${i}`} className="textarea" value={d.details.join("\n")} onChange={(e) => set(i, { details: e.target.value.split("\n") })} />
          </div>
        </div>
      ))}
      <div className="row wrap">
        <button className="btn ghost" onClick={onDone}>Cancel</button>
        <button className="btn ghost" onClick={() => setDays(DEFAULT_EXERCISE_PLAN.map((d) => ({ ...d, details: [...d.details] })))}>Reset to starter plan</button>
        <button
          className="btn"
          style={{ flex: 1 }}
          onClick={async () => {
            const clean = days.map((d) => ({ ...d, title: d.title.trim() || WORKOUT_LABEL[d.type], details: d.details.map((s) => s.trim()).filter(Boolean) }));
            await updateProfile(profile.profileId, {
              exercisePlan: clean,
              goals: { ...profile.goals, strengthPerWeek: goals.strength, ridesPerWeek: goals.cardio },
            });
            toast("Plan saved");
            onDone();
          }}
        >
          Save plan
        </button>
      </div>
    </>
  );
}

/**
 * Reminders go through the phone's calendar: a static, offline web app can't schedule its own
 * notifications. The time is a per-device setting, so it lives in localStorage, not the profile.
 */
function RemindersCard({ plan, profileId }: { plan: PlanDay[]; profileId: string }) {
  const { toast } = useApp();
  const key = `waistline.reminderTime.${profileId}`;
  const [time, setTime] = useState(() => localStorage.getItem(key) ?? "07:00");
  const sessions = calendarSessions(plan);
  const saveTime = (v: string) => {
    setTime(v);
    if (/^\d{2}:\d{2}$/.test(v)) localStorage.setItem(key, v);
  };

  return (
    <div className="card stack">
      <div className="card-head">
        <h2 className="card-title">Daily reminders</h2>
        <span className="badge neutral">Calendar</span>
      </div>
      <div className="small muted">
        Add your plan to your phone's calendar so it reminds you each day. Each session repeats weekly at the time below.
      </div>
      <div className="field" style={{ maxWidth: 160 }}>
        <label htmlFor="reminder-time">Reminder time</label>
        <input id="reminder-time" className="input" type="time" value={time} onChange={(e) => saveTime(e.target.value)} />
      </div>
      {sessions.length === 0 ? (
        <div className="small muted">Your plan has no sessions yet. Add some in Edit plan.</div>
      ) : (
        <>
          <div className="h3">Google Calendar (Android)</div>
          <div className="list">
            {sessions.map((s) => (
              <div className="list-item" key={s.dayIndex}>
                <div style={{ width: 44 }} className="small"><b>{DAY_NAMES[s.dayIndex].slice(0, 3)}</b></div>
                <div className="grow">
                  <div style={{ fontWeight: 650 }}>{s.day.title}</div>
                  <div className="tiny muted">{s.day.minutes} min · every {DAY_NAMES[s.dayIndex]}</div>
                </div>
                <a className="btn sm secondary" href={googleCalendarUrl(s, time)} target="_blank" rel="noopener noreferrer">Add</a>
              </div>
            ))}
          </div>
          <div className="tiny muted">Each Add opens Google Calendar with the event filled in; tap Save there. Check its notification is on.</div>
          <div className="h3">All at once (iPhone, Samsung, Outlook)</div>
          <button
            className="btn ghost"
            onClick={() => {
              downloadIcs(buildIcs(plan, time, profileId));
              toast("Calendar file downloaded. Open it to add the events.");
            }}
          >
            Download calendar file (.ics)
          </button>
          <div className="tiny muted">
            Changed your plan? Add the changed days again and delete the old events. The file updates existing events on iPhone and Outlook.
          </div>
        </>
      )}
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
