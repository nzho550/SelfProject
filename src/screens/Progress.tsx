import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useApp } from "../state";
import { db } from "../db/db";
import type { Measurement, MeasurementKind } from "../db/types";
import { MeasureChart } from "../components/Chart";
import { formatShort } from "../lib/dates";
import { fmtDelta, fmtValue, toDisplay, unitFor } from "../lib/units";
import { describeDelta, hasEnoughForTrend, periodChange, trendSummary } from "../lib/trend";
import { IconEdit, IconTape } from "../components/Icons";

export function ProgressScreen() {
  const { profile, openSheet } = useApp();
  const [weeks, setWeeks] = useState<4 | 8 | 12>(8);
  const all = useLiveQuery(() => db.measurements.where("profileId").equals(profile.profileId).toArray(), [profile.profileId]);

  if (!all) return <div className="card"><div className="skeleton" style={{ height: 240 }} /></div>;
  const waist = all.filter((m) => m.kind === "waist");
  const weight = all.filter((m) => m.kind === "weight");

  return (
    <>
      <div className="seg" role="group" aria-label="Period">
        {([4, 8, 12] as const).map((w) => (
          <button key={w} aria-pressed={weeks === w} onClick={() => setWeeks(w)}>{w} weeks</button>
        ))}
      </div>

      <MetricSection kind="waist" title="Waist" primary rows={waist} weeks={weeks} />
      <MetricSection kind="weight" title="Weight" rows={weight} weeks={weeks} />

      <div className="card">
        <details className="guide">
          <summary>
            <span className="row"><IconTape size={20} /> How to measure your waist</span>
            <span className="muted">+</span>
          </summary>
          <ul className="small">
            <li>Use a flexible tape measure around your bare waist.</li>
            <li>Measure at the same spot each time (e.g. at the navel, or midway between lowest rib and hip bone).</li>
            <li>Keep conditions similar: same time of day, ideally morning before eating.</li>
            <li>Stand relaxed and record after breathing out normally. Tape snug, not pressing in.</li>
            <li>Day-to-day changes of a centimetre are normal (food, water, posture). Look at the multi-week trend.</li>
          </ul>
        </details>
      </div>

      <AllEntries rows={all} onEdit={(m) => openSheet({ kind: "measurement", measurementKind: m.kind, editId: m.id })} />
    </>
  );
}

function MetricSection({ kind, title, rows, weeks, primary }: { kind: MeasurementKind; title: string; rows: Measurement[]; weeks: 4 | 8 | 12; primary?: boolean }) {
  const { profile, openSheet } = useApp();
  const unit = unitFor(kind, profile.units);
  const canonPts = rows.map((m) => ({ date: m.date, value: m.value }));
  const displayPts = rows.map((m) => ({ date: m.date, value: toDisplay(kind, m.value, profile.units) }));
  const enough = hasEnoughForTrend(canonPts);
  const changes = ([4, 8, 12] as const).map((w) => ({ w, c: enough ? periodChange(canonPts, w) : null }));
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? 1 : -1));

  return (
    <div className="card stack">
      <div className="spread">
        <div>
          <h2 className={primary ? "h2" : "h3"}>{title}</h2>
          {sorted[0] && (
            <div className="small muted">
              Latest {fmtValue(kind, sorted[0].value, profile.units)} · {formatShort(sorted[0].date)}
            </div>
          )}
        </div>
        <button className="btn sm secondary" onClick={() => openSheet({ kind: "measurement", measurementKind: kind })}>+ Log</button>
      </div>
      {rows.length === 0 ? (
        <div className="empty">
          <div className="art">{kind === "waist" ? <IconTape /> : <IconEdit />}</div>
          <div>No {title.toLowerCase()} entries yet.</div>
          <div className="small">Log a few over the next couple of weeks and a trend line will appear here.</div>
        </div>
      ) : (
        <>
          <MeasureChart points={displayPts} showTrend={enough} weeks={weeks} unit={unit} height={primary ? 240 : 180} label={title} />
          <div className="stat-row">
            {changes.map(({ w, c }) => (
              <div className="stat" key={w} style={w === weeks ? { borderColor: "var(--primary)", background: "var(--primary-softer)" } : undefined}>
                <div className="v">{c ? fmtDelta(kind, c.delta, profile.units) : "—"}</div>
                <div className="k">{w} weeks{c ? ` · ${describeDelta(c.delta, kind)}` : ""}</div>
              </div>
            ))}
          </div>
          <p className="small" style={{ margin: 0 }}>
            {trendSummary(kind, canonPts, weeks, {
              value: (v) => fmtValue(kind, v, profile.units),
              delta: (d) => fmtDelta(kind, d, profile.units),
            })}
          </p>
          {enough && (
            <div className="tiny muted">
              Changes compare 7-day averages, so a single unusual day doesn't swing the result. Blank days are simply days without a measurement.
            </div>
          )}
        </>
      )}
    </div>
  );
}

function AllEntries({ rows, onEdit }: { rows: Measurement[]; onEdit: (m: Measurement) => void }) {
  const { profile } = useApp();
  const [show, setShow] = useState(10);
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
  return (
    <div className="card">
      <div className="card-head">
        <h2 className="card-title">All entries</h2>
        <span className="badge measured">Measured</span>
      </div>
      <div className="list">
        {sorted.slice(0, show).map((m) => (
          <button key={m.id} className="list-item" style={{ background: "none", border: 0, borderBottom: "1px solid var(--line)", textAlign: "left", width: "100%" }} onClick={() => onEdit(m)} aria-label={`Edit ${m.kind} ${fmtValue(m.kind, m.value, profile.units)} on ${m.date}`}>
            <span className="badge neutral" style={{ minWidth: 62, justifyContent: "center" }}>{m.kind}</span>
            <div className="grow">
              <div style={{ fontWeight: 650 }}>{fmtValue(m.kind, m.value, profile.units)}</div>
              {m.note && <div className="tiny muted">{m.note}</div>}
            </div>
            <div className="small muted">{formatShort(m.date)}</div>
            <IconEdit size={18} />
          </button>
        ))}
      </div>
      {sorted.length > show && (
        <button className="link" onClick={() => setShow(show + 20)}>Show more</button>
      )}
    </div>
  );
}
