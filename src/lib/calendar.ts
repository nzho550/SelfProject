import type { PlanDay } from "../db/types";
import { addDays, parseISODate, startOfWeek, today } from "./dates";

const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export interface CalendarSession {
  dayIndex: number; // 0 = Monday
  day: PlanDay;
  firstDate: string; // ISO date of the next occurrence (today or later)
}

/** Planned (non-rest) days, each with its next date from today. */
export function calendarSessions(plan: PlanDay[], from = today()): CalendarSession[] {
  const monday = startOfWeek(from);
  return plan.flatMap((day, dayIndex) => {
    if (day.type === "rest" || day.minutes <= 0) return [];
    let firstDate = addDays(monday, dayIndex);
    if (firstDate < from) firstDate = addDays(firstDate, 7);
    return [{ dayIndex, day, firstDate }];
  });
}

/** "07:30" -> [7, 30]; anything invalid falls back to 07:00. */
export function parseTime(hhmm: string): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return [7, 0];
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? [h, min] : [7, 0];
}

/** Local "floating" date-time, e.g. 20261214T073000 — the calendar uses the phone's own time zone. */
function stamp(isoDate: string, minutesFromMidnight: number): string {
  const d = parseISODate(isoDate);
  d.setHours(0, minutesFromMidnight, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
}

function description(day: PlanDay): string {
  return [...day.details, "", "From Waistline. Log it on the Today screen when you're done."].join("\n");
}

function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 line folding: lines over 75 octets continue on the next line after a space. */
function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (enc.encode(cur + ch).length > 74) {
      out.push(cur);
      cur = " " + ch;
    } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n");
}

/**
 * One weekly repeating event per planned day, with a pop-up reminder at the start time.
 * UIDs are stable per profile + weekday and SEQUENCE increases, so re-importing after a plan
 * change updates the events in calendars that honour that (Apple, Outlook) instead of duplicating.
 */
export function buildIcs(plan: PlanDay[], time: string, profileId: string, now = new Date()): string {
  const [h, m] = parseTime(time);
  const start = h * 60 + m;
  const dtstamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const seq = Math.floor(now.getTime() / 1000);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Waistline//Exercise plan//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const s of calendarSessions(plan)) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:waistline-${profileId}-${BYDAY[s.dayIndex]}@waistline`,
      `SEQUENCE:${seq}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${stamp(s.firstDate, start)}`,
      `DTEND:${stamp(s.firstDate, start + s.day.minutes)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[s.dayIndex]}`,
      `SUMMARY:${escapeText(s.day.title)}`,
      `DESCRIPTION:${escapeText(description(s.day))}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(s.day.title)}`,
      "TRIGGER:PT0M",
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function downloadIcs(ics: string) {
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "waistline-exercise-plan.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Google Calendar "add event" link for one weekly repeating session (opens the app on Android). */
export function googleCalendarUrl(s: CalendarSession, time: string): string {
  const [h, m] = parseTime(time);
  const start = h * 60 + m;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: s.day.title,
    details: description(s.day),
    dates: `${stamp(s.firstDate, start)}/${stamp(s.firstDate, start + s.day.minutes)}`,
    recur: `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[s.dayIndex]}`,
  });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz) params.set("ctz", tz);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
