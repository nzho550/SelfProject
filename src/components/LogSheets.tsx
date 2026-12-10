import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Sheet } from "./Sheet";
import { useApp } from "../state";
import { db } from "../db/db";
import { addMealLog, addMeasurement, addWorkout, deleteMeasurement, updateMeasurement } from "../db/actions";
import type { MealSlot, MeasurementKind, WorkoutType } from "../db/types";
import { today, formatRelative } from "../lib/dates";
import { fmtValue, fromDisplay, round1, toDisplay, unitFor, RANGES } from "../lib/units";

export function SheetHost() {
  const { sheet, openSheet } = useApp();
  if (!sheet) return null;
  const close = () => openSheet(null);
  if (sheet.kind === "measurement") return <MeasurementSheet kind={sheet.measurementKind} editId={sheet.editId} onClose={close} />;
  if (sheet.kind === "workout") return <WorkoutSheet onClose={close} />;
  if (sheet.kind === "meal-log") return <MealLogSheet initial={sheet} onClose={close} />;
  return null;
}

function MeasurementSheet({ kind, editId, onClose }: { kind: MeasurementKind; editId?: string; onClose: () => void }) {
  const { profile, toast } = useApp();
  const unit = unitFor(kind, profile.units);
  const editing = useLiveQuery(() => (editId ? db.measurements.get(editId) : undefined), [editId]);
  const last = useLiveQuery(
    () =>
      db.measurements
        .where("[profileId+kind+date]")
        .between([profile.profileId, kind, ""], [profile.profileId, kind, "￿"])
        .last(),
    [profile.profileId, kind],
  );
  const [value, setValue] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (editing) {
      setValue(String(round1(toDisplay(kind, editing.value, profile.units))));
      setDate(editing.date);
      setNote(editing.note ?? "");
    }
  }, [editing, kind, profile.units]);

  const save = async () => {
    setError(null);
    const n = Number(value.replace(",", "."));
    if (!value || Number.isNaN(n)) return setError("Enter a number.");
    if (date > today()) return setError("Date can't be in the future.");
    const canonical = Math.round(fromDisplay(kind, n, profile.units) * 100) / 100;
    try {
      if (editId) {
        await updateMeasurement(editId, { value: canonical, date, note: note || undefined });
        toast("Entry updated");
      } else {
        const id = await addMeasurement(profile.profileId, kind, canonical, date, note);
        toast(`${kind === "waist" ? "Waist" : "Weight"} logged`, { label: "Undo", run: () => deleteMeasurement(id) });
      }
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const [lo, hi] = RANGES[kind];
  const title = editId ? `Edit ${kind}` : kind === "waist" ? "Log waist" : "Log weight";

  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="input-wrap">
          <input
            className="input big-input"
            inputMode="decimal"
            autoFocus
            aria-label={`${kind} in ${unit}`}
            placeholder={last ? String(round1(toDisplay(kind, last.value, profile.units))) : kind === "waist" ? "90.0" : "78.0"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <span className="input-suffix">{unit}</span>
        </div>
        {!editId && last && (
          <div className="small muted" style={{ textAlign: "center" }}>
            Last: {fmtValue(kind, last.value, profile.units)} · {formatRelative(last.date)}
          </div>
        )}
        <div className="field">
          <label htmlFor="m-date">Date</label>
          <input id="m-date" className="input" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="m-note">Note (optional)</label>
          <input id="m-note" className="input" placeholder={kind === "waist" ? "e.g. morning, after breathing out" : "e.g. morning, before food"} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {kind === "waist" && !editId && (
          <div className="banner small">Same spot, similar conditions, after breathing out normally. Tape snug, not tight.</div>
        )}
        {error && <div className="error-text" role="alert">{error}</div>}
        <button className="btn block" type="submit">
          {editId ? "Save changes" : "Save"}
        </button>
        {editId &&
          (confirmDelete ? (
            <div className="row">
              <button type="button" className="btn ghost" style={{ flex: 1 }} onClick={() => setConfirmDelete(false)}>
                Keep
              </button>
              <button
                type="button"
                className="btn danger"
                style={{ flex: 1 }}
                onClick={async () => {
                  await deleteMeasurement(editId);
                  toast("Entry deleted");
                  onClose();
                }}
              >
                Delete entry
              </button>
            </div>
          ) : (
            <button type="button" className="btn ghost block" onClick={() => setConfirmDelete(true)}>
              Delete…
            </button>
          ))}
        <div className="tiny muted" style={{ textAlign: "center" }}>
          Accepted range {round1(toDisplay(kind, lo, profile.units))}–{round1(toDisplay(kind, hi, profile.units))} {unit}
        </div>
      </form>
    </Sheet>
  );
}

const WORKOUTS: { type: WorkoutType; label: string; distance: boolean }[] = [
  { type: "indoor_ride", label: "Indoor ride", distance: false },
  { type: "outdoor_ride", label: "Outdoor ride", distance: true },
  { type: "treadmill_walk", label: "Treadmill walk", distance: true },
  { type: "strength", label: "Strength", distance: false },
];

function WorkoutSheet({ onClose }: { onClose: () => void }) {
  const { profile, toast } = useApp();
  const [type, setType] = useState<WorkoutType>("indoor_ride");
  const [minutes, setMinutes] = useState(30);
  const [custom, setCustom] = useState("");
  const [distance, setDistance] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const def = WORKOUTS.find((w) => w.type === type)!;

  const save = async () => {
    const mins = custom ? Number(custom) : minutes;
    if (!mins || mins < 1 || mins > 600) return toast("Enter minutes between 1 and 600");
    const km = distance ? Number(distance.replace(",", ".")) : undefined;
    await addWorkout({ profileId: profile.profileId, type, date, minutes: mins, distanceKm: def.distance && km ? km : undefined, note: note || undefined });
    toast(`${def.label} logged`);
    onClose();
  };

  return (
    <Sheet title="Log workout" onClose={onClose}>
      <div className="stack">
        <div className="chips" role="group" aria-label="Workout type">
          {WORKOUTS.map((w) => (
            <button key={w.type} className="chip" aria-pressed={type === w.type} onClick={() => setType(w.type)}>
              {w.label}
            </button>
          ))}
        </div>
        <div className="label">Minutes</div>
        <div className="chips" role="group" aria-label="Minutes">
          {[20, 30, 45, 60, 90].map((m) => (
            <button
              key={m}
              className="chip"
              aria-pressed={!custom && minutes === m}
              onClick={() => {
                setMinutes(m);
                setCustom("");
              }}
            >
              {m}
            </button>
          ))}
          <input className="input" style={{ width: 110, minHeight: 40 }} inputMode="numeric" placeholder="Other" aria-label="Other minutes" value={custom} onChange={(e) => setCustom(e.target.value)} />
        </div>
        {type === "strength" && <div className="small muted">e.g. bench press, rows, squats. Add details in the note if you like.</div>}
        {def.distance && (
          <div className="field">
            <label htmlFor="w-dist">Distance (km, optional)</label>
            <input id="w-dist" className="input" inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value)} />
          </div>
        )}
        <div className="field">
          <label htmlFor="w-date">Date</label>
          <input id="w-date" className="input" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="w-note">Note (optional)</label>
          <input id="w-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={type === "strength" ? "Bench 3×8 @ 60 kg" : ""} />
        </div>
        <button className="btn block" onClick={save}>
          Save
        </button>
      </div>
    </Sheet>
  );
}

const SLOTS: { slot: MealSlot; label: string }[] = [
  { slot: "earlier", label: "Earlier meal" },
  { slot: "main", label: "Main meal" },
  { slot: "dinner", label: "Dinner" },
  { slot: "snack", label: "Snack" },
  { slot: "drink", label: "Drink" },
];

function MealLogSheet({ initial, onClose }: { initial: { title?: string; recipeId?: string; portion?: string; slot?: string }; onClose: () => void }) {
  const { profile, toast } = useApp();
  const [title, setTitle] = useState(initial.title ?? "");
  const [portion, setPortion] = useState(initial.portion ?? "");
  const [slot, setSlot] = useState<MealSlot>((initial.slot as MealSlot) ?? "main");
  const [date, setDate] = useState(today());
  const [liked, setLiked] = useState<boolean | null>(null);

  const save = async () => {
    if (!title.trim()) return toast("Add what you ate");
    await addMealLog({ profileId: profile.profileId, date, slot, title: title.trim(), recipeId: initial.recipeId, portion: portion || undefined, liked, hungryLater: null });
    toast("Meal logged. You can add “hungry later?” from Meals.");
    onClose();
  };

  return (
    <Sheet title="Log what I ate" onClose={onClose}>
      <div className="stack">
        <div className="field">
          <label htmlFor="ml-title">What</label>
          <input id="ml-title" className="input" autoFocus={!initial.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Chicken and bok choy stir-fry" />
        </div>
        <div className="field">
          <label htmlFor="ml-portion">Portion (optional)</label>
          <input id="ml-portion" className="input" value={portion} onChange={(e) => setPortion(e.target.value)} placeholder="e.g. 200 g chicken, no rice" />
        </div>
        <div className="chips" role="group" aria-label="Meal">
          {SLOTS.map((s) => (
            <button key={s.slot} className="chip" aria-pressed={slot === s.slot} onClick={() => setSlot(s.slot)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="ml-date">Date</label>
          <input id="ml-date" className="input" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="label">Did you like it?</div>
        <div className="seg">
          <button aria-pressed={liked === true} onClick={() => setLiked(liked === true ? null : true)}>Yes</button>
          <button aria-pressed={liked === false} onClick={() => setLiked(liked === false ? null : false)}>Not really</button>
        </div>
        <button className="btn block" onClick={save}>
          Save
        </button>
      </div>
    </Sheet>
  );
}
