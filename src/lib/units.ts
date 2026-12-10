// Unit conversion lives in code (never in the AI). Storage is always cm / kg.
import type { MeasurementKind, Profile } from "../db/types";

export const CM_PER_IN = 2.54;
export const KG_PER_LB = 0.45359237;

export type Units = Profile["units"];

export function unitFor(kind: MeasurementKind, units: Units): string {
  return kind === "waist" ? units.length : units.weight;
}

/** canonical (cm/kg) -> display unit */
export function toDisplay(kind: MeasurementKind, value: number, units: Units): number {
  if (kind === "waist") return units.length === "in" ? value / CM_PER_IN : value;
  return units.weight === "lb" ? value / KG_PER_LB : value;
}

/** display unit -> canonical (cm/kg) */
export function fromDisplay(kind: MeasurementKind, value: number, units: Units): number {
  if (kind === "waist") return units.length === "in" ? value * CM_PER_IN : value;
  return units.weight === "lb" ? value * KG_PER_LB : value;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function fmtValue(kind: MeasurementKind, canonical: number, units: Units, withUnit = true): string {
  const v = round1(toDisplay(kind, canonical, units));
  return withUnit ? `${v.toFixed(1)} ${unitFor(kind, units)}` : v.toFixed(1);
}

export function fmtDelta(kind: MeasurementKind, canonicalDelta: number, units: Units): string {
  const v = round1(toDisplay(kind, canonicalDelta, units));
  const sign = v > 0 ? "+" : v < 0 ? "−" : "±";
  return `${sign}${Math.abs(v).toFixed(1)} ${unitFor(kind, units)}`;
}

/** Plausible ranges in canonical units, for input validation. */
export const RANGES: Record<MeasurementKind, [number, number]> = {
  waist: [40, 200],
  weight: [30, 300],
};
