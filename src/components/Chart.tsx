import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, daysBetween, formatShort, today } from "../lib/dates";
import { dailyValues, rollingTrend, type Point } from "../lib/trend";

interface Props {
  points: Point[]; // display units
  showTrend: boolean;
  weeks: number;
  unit: string;
  height?: number;
  label: string;
}

const PAD = { l: 40, r: 14, t: 14, b: 26 };

/** Raw measured days as dots, 7-day average as a line. Missing days stay blank (no interpolation across long gaps). */
export function MeasureChart({ points, showTrend, weeks, unit, height = 220, label }: Props) {
  const [sel, setSel] = useState<Point | null>(null);
  // Draw at the real pixel width so text stays readable on phones.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const end = today();
  const start = addDays(end, -weeks * 7);
  const H = height;

  const { raw, trendSegs, yMin, yMax, ticks } = useMemo(() => {
    const raw = dailyValues(points).filter((p) => p.date >= start && p.date <= end);
    const trendAll = showTrend ? rollingTrend(points).filter((p) => p.date >= start && p.date <= end) : [];
    // Break the trend line across gaps longer than 10 days.
    const segs: Point[][] = [];
    for (const p of trendAll) {
      const last = segs[segs.length - 1];
      if (!last || daysBetween(last[last.length - 1].date, p.date) > 10) segs.push([p]);
      else last.push(p);
    }
    const vals = [...raw, ...trendAll].map((p) => p.value);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (!vals.length) {
      lo = 0;
      hi = 1;
    }
    const span = Math.max(hi - lo, 2);
    lo = Math.floor((lo - span * 0.2) * 2) / 2;
    hi = Math.ceil((hi + span * 0.2) * 2) / 2;
    const step = niceStep((hi - lo) / 4);
    const ticks: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 10) / 10);
    return { raw, trendSegs: segs, yMin: lo, yMax: hi, ticks };
  }, [points, showTrend, start, end]);

  const totalDays = Math.max(daysBetween(start, end), 1);
  const x = (d: string) => PAD.l + (daysBetween(start, d) / totalDays) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - yMin) / (yMax - yMin || 1)) * (H - PAD.t - PAD.b);

  const xTicks: string[] = [];
  const every = (weeks * 7) / Math.max(2, Math.floor((W - PAD.l) / 70));
  const stepDays = [7, 14, 21, 28].find((s) => s >= every) ?? 28;
  for (let d = end; d >= start; d = addDays(d, -stepDays)) xTicks.unshift(d);

  return (
    <div ref={wrapRef}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} chart, last ${weeks} weeks, ${raw.length} measured days`}>
        <g className="grid">
          {ticks.map((t) => (
            <line key={t} x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="axis">
          {ticks.map((t) => (
            <text key={t} x={PAD.l - 8} y={y(t) + 4} textAnchor="end">
              {t % 1 === 0 ? t : t.toFixed(1)}
            </text>
          ))}
          {xTicks.map((d) => (
            <text key={d} x={x(d)} y={H - 6} textAnchor="middle">
              {formatShort(d)}
            </text>
          ))}
        </g>
        {trendSegs.map((seg, i) =>
          seg.length > 1 ? (
            <path key={i} className="trend" d={seg.map((p, j) => `${j ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ")} />
          ) : null,
        )}
        {raw.map((p) => (
          <g key={p.date} onClick={() => setSel(sel?.date === p.date ? null : p)} style={{ cursor: "pointer" }}>
            <circle cx={x(p.date)} cy={y(p.value)} r={14} fill="transparent" />
            <circle className={`pt ${sel?.date === p.date ? "sel" : ""}`} cx={x(p.date)} cy={y(p.value)} r={4.5} />
          </g>
        ))}
        {sel && (
          <g pointerEvents="none">
            <rect
              x={Math.min(Math.max(x(sel.date) - 62, PAD.l), W - PAD.r - 124)}
              y={Math.max(y(sel.value) - 46, 2)}
              width={124}
              height={34}
              rx={9}
              fill="#1e2925"
            />
            <text
              x={Math.min(Math.max(x(sel.date), PAD.l + 62), W - PAD.r - 62)}
              y={Math.max(y(sel.value) - 46, 2) + 22}
              textAnchor="middle"
              fill="#fff"
              fontSize="13"
              fontWeight="700"
            >
              {sel.value.toFixed(1)} {unit} · {formatShort(sel.date)}
            </text>
          </g>
        )}
      </svg>
      <div className="legend" style={{ marginTop: 6 }}>
        <span><i className="lg-dot" /> Measured</span>
        {showTrend && <span><i className="lg-line" /> 7-day average</span>}
        {!showTrend && raw.length > 0 && <span>Trend line appears after 4+ days over a week</span>}
      </div>
    </div>
  );
}

function niceStep(raw: number): number {
  const steps = [0.5, 1, 2, 2.5, 5, 10, 20];
  return steps.find((s) => s >= raw) ?? 50;
}
