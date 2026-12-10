import type { PlanDay } from "../db/types";

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * Starting weekly plan: mostly cardio for weight loss, plus 2 strength sessions
 * to hold on to muscle. Uses the stationary bike, treadmill, outdoor rides and a bench press.
 * Fully editable in Move → Edit plan.
 */
export const DEFAULT_EXERCISE_PLAN: PlanDay[] = [
  {
    type: "indoor_ride",
    minutes: 40,
    title: "Steady indoor ride",
    details: ["Comfortable, steady pace: you can talk in full sentences.", "Easy 5 minutes at the start and end."],
  },
  {
    type: "strength",
    minutes: 45,
    title: "Strength A: push + legs",
    details: [
      "Warm up: 5 min easy bike + 2 light bench sets.",
      "Bench press: 3 × 8–10, stop with 1–2 reps in reserve.",
      "Split squats, rear foot on the bench: 3 × 8 per leg.",
      "Barbell bent-over row: 3 × 10 (or bench back extensions 3 × 12).",
      "Push-ups: 2 sets, stop 2 reps before failure.",
      "Plank: 3 × 30–45 s.",
    ],
  },
  {
    type: "treadmill_walk",
    minutes: 45,
    title: "Incline treadmill walk",
    details: ["Brisk walk on a 4–8% incline.", "Breathing harder but still able to talk."],
  },
  {
    type: "indoor_ride",
    minutes: 30,
    title: "Indoor ride with short efforts",
    details: ["5 min easy.", "6 rounds: 1 min harder, 2 min easy.", "7 min easy to finish."],
  },
  {
    type: "strength",
    minutes: 40,
    title: "Strength B: push + posterior chain",
    details: [
      "Warm up: 5 min easy bike + 2 light bench sets.",
      "Bench press: 3 × 6–8, a little heavier than Tuesday.",
      "Step-ups onto the bench: 3 × 10 per leg.",
      "Glute bridges, shoulders on the bench: 3 × 12.",
      "Close-grip bench or incline push-ups: 2 × 10.",
      "Side plank: 2 × 30 s per side.",
    ],
  },
  {
    type: "outdoor_ride",
    minutes: 50,
    title: "Outdoor ride",
    details: ["30–60 minutes at a pace you enjoy.", "Indoor ride instead if the weather says no."],
  },
  {
    type: "rest",
    minutes: 0,
    title: "Rest day",
    details: ["Optional easy walk of 20–30 minutes.", "Rest helps the next week go well."],
  },
];

/** Monday = 0 … Sunday = 6. */
export function planIndexFor(date: Date): number {
  return (date.getDay() + 6) % 7;
}
