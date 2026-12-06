import { zonedTimeToIso } from "@/lib/floorplan/time";
import { isOccupancyPeriodCovered } from "@/lib/workspace/availability";
import type { OccupancyWindow } from "@/lib/workspace/types";

export function dateKey(value: string | Date, timeZone = "Europe/Berlin") {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function shiftDay(day: string, count: number) {
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
}

export function isLocalDateRangeCovered(window: OccupancyWindow | null | undefined, first: string, last: string, timeZone: string) {
  if (!window || first > last) return false;
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(last) || shiftDay(last, 0) !== last) return false;
    const startsAt = zonedTimeToIso(first, "00:00", timeZone);
    const endsAt = zonedTimeToIso(shiftDay(last, 1), "00:00", timeZone);
    return isOccupancyPeriodCovered(window, startsAt, endsAt);
  } catch {
    return false;
  }
}

export function localInput(value: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value));
  return `${dateKey(value, timeZone)}T${parts}`;
}

// Resolve wall time in the selected location, not the browser's timezone.
// Reject nonexistent and ambiguous DST times rather than silently shifting a booking.
export function toInstant(wallTime: string, timeZone: string) {
  const base = Date.parse(`${wallTime}:00Z`);
  if (!Number.isFinite(base)) throw new Error("Bitte Datum und Uhrzeit prüfen.");
  const matches: number[] = [];
  for (let offset = -14 * 60; offset <= 14 * 60; offset += 15) {
    const candidate = base + offset * 60000;
    if (localInput(new Date(candidate).toISOString(), timeZone) === wallTime) matches.push(candidate);
  }
  if (matches.length !== 1) throw new Error("Diese Uhrzeit ist durch die Zeitumstellung nicht eindeutig oder existiert nicht. Bitte andere Uhrzeit wählen.");
  return new Date(matches[0]).toISOString();
}

export function displayDate(value: string, timeZone: string, withTime = true) {
  return new Intl.DateTimeFormat("de-DE", { timeZone, dateStyle: "medium", ...(withTime ? { timeStyle: "short" as const } : {}) }).format(new Date(value));
}

export function overlaps(start: string, end: string, otherStart: string, otherEnd: string) {
  return Date.parse(start) < Date.parse(otherEnd) && Date.parse(end) > Date.parse(otherStart);
}

export const kindLabels = { desk: "Arbeitsplatz", meeting_room: "Besprechungsraum", phone_booth: "Telefonkabine" };
export const roleLabels = { admin: "Administrator", manager: "Manager", employee: "Mitarbeiter" };
export const spaceStatusLabels = { active: "Aktiv", cleaning: "Reinigung", out_of_service: "Außer Betrieb" };

