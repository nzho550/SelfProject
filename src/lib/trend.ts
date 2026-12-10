// Trend maths. All of this is computed in app code; the AI only explains results.
import { addDays, daysBetween } from "./dates";

export interface Point {
  date: string;
  value: number;
}

export const TREND_WINDOW_DAYS = 7;
export const MIN_POINTS_FOR_TREND = 4;
export const MIN_SPAN_FOR_TREND = 7;

/** Average per calendar day (multiple entries on one day are averaged), sorted ascending. */
export function dailyValues(points: Point[]): Point[] {
  const byDay = new Map<string, number[]>();
  for (const p of points) {
    const arr = byDay.get(p.date) ?? [];
    arr.push(p.value);
    byDay.set(p.date, arr);
  }
  return [...byDay.entries()]
    .map(([date, vs]) => ({ date, value: vs.reduce((a, b) => a + b, 0) / vs.length }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function hasEnoughForTrend(points: Point[]): boolean {
  const d = dailyValues(points);
  if (d.length < MIN_POINTS_FOR_TREND) return false;
  return daysBetween(d[0].date, d[d.length - 1].date) >= MIN_SPAN_FOR_TREND;
}

/**
 * Trailing rolling mean over the previous TREND_WINDOW_DAYS calendar days,
 * evaluated at each measured day. Missing days are simply absent (not interpolated).
 */
export function rollingTrend(points: Point[], windowDays = TREND_WINDOW_DAYS): Point[] {
  const d = dailyValues(points);
  return d.map((p) => {
    const start = addDays(p.date, -(windowDays - 1));
    const inWin = d.filter((q) => q.date >= start && q.date <= p.date);
    return { date: p.date, value: inWin.reduce((a, b) => a + b.value, 0) / inWin.length };
  });
}

export interface PeriodChange {
  weeks: number;
  from: Point; // trend value near the start of the period
  to: Point; // latest trend value
  delta: number;
  entriesInPeriod: number;
}

/**
 * Change over the last N weeks, using the smoothed trend at both ends so one
 * unusual day doesn't dominate. Returns null when the period isn't covered.
 */
export function periodChange(points: Point[], weeks: number, ref?: string): PeriodChange | null {
  const trend = rollingTrend(points);
  if (trend.length < 2) return null;
  const latest = trend[trend.length - 1];
  const end = ref ?? latest.date;
  const start = addDays(end, -weeks * 7);
  // Start anchor: the trend value closest to `start`, within ±7 days.
  let best: Point | null = null;
  for (const p of trend) {
    const dist = Math.abs(daysBetween(start, p.date));
    if (dist <= 7 && (!best || dist < Math.abs(daysBetween(start, best.date)))) best = p;
  }
  if (!best || best.date >= latest.date) return null;
  if (daysBetween(best.date, latest.date) < 7) return null;
  const entriesInPeriod = dailyValues(points).filter((p) => p.date >= start && p.date <= end).length;
  return { weeks, from: best, to: latest, delta: latest.value - best.value, entriesInPeriod };
}

/**
 * Plain-language summary of a computed trend (no AI). `fmt` formats a canonical value / delta in display units.
 * Uses the requested period, falling back to the longest shorter one that has data.
 */
export function trendSummary(
  kind: "waist" | "weight",
  points: Point[],
  weeks: number,
  fmt: { value: (v: number) => string; delta: (d: number) => string },
): string {
  const label = kind === "waist" ? "waist" : "weight";
  const days = dailyValues(points);
  if (!days.length) return `No ${label} entries yet.`;
  if (!hasEnoughForTrend(points)) {
    return `${days.length} ${days.length === 1 ? "entry" : "entries"} so far. A trend needs 4+ measured days over at least a week, so keep measuring the same way and it will show up here.`;
  }
  const c = [weeks, 12, 8, 4, 2].filter((w) => w <= weeks).map((w) => periodChange(points, w)).find(Boolean);
  if (!c) return `Not enough entries in this period yet for a ${weeks}-week comparison.`;
  const span = c.weeks === weeks ? `the last ${weeks} weeks` : `the last ${c.weeks} weeks (the data you have)`;
  const base = `Over ${span}, your 7-day average ${label} went from ${fmt.value(c.from.value)} to ${fmt.value(c.to.value)} (${fmt.delta(c.delta)}).`;
  const threshold = 0.5;
  if (Math.abs(c.delta) < threshold) return `${base} That's about stable; small weekly ups and downs are normal.`;
  if (c.delta < 0) return `${base} That's a steady downward trend. Keep doing what's working.`;
  return `${base} It's trending up a little. Food volume, water and timing can move single weeks, so watch the next couple of weeks before changing much.`;
}

/** Neutral words for a computed change. Small changes are described as stable. */
export function describeDelta(delta: number, kind: "waist" | "weight"): string {
  const threshold = kind === "waist" ? 0.5 : 0.5;
  if (Math.abs(delta) < threshold) return "about stable";
  return delta < 0 ? "trending down" : "trending up";
}
