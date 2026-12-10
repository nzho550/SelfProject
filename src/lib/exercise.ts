import type { PlanDay, Profile, Workout, WorkoutType } from "../db/types";
import { DEFAULT_EXERCISE_PLAN, planIndexFor } from "../data/exercisePlan";
import { parseISODate } from "./dates";

export const WORKOUT_LABEL: Record<WorkoutType | "rest", string> = {
  indoor_ride: "Indoor ride",
  outdoor_ride: "Outdoor ride",
  treadmill_walk: "Treadmill walk",
  strength: "Strength",
  rest: "Rest",
};

export function planFor(profile: Profile): PlanDay[] {
  const p = profile.exercisePlan;
  return p && p.length === 7 ? p : DEFAULT_EXERCISE_PLAN;
}

export function planForDate(profile: Profile, isoDate: string): PlanDay {
  return planFor(profile)[planIndexFor(parseISODate(isoDate))];
}

/** Did a logged workout cover the planned session? Any cardio counts for a cardio day. */
export function sessionDone(plan: PlanDay, logged: Workout[]): Workout | undefined {
  if (plan.type === "rest") return undefined;
  if (plan.type === "strength") return logged.find((w) => w.type === "strength");
  return logged.find((w) => w.type !== "strength") ?? undefined;
}
