import type { Blackout, Booking, Space, Zone, Floor, OccupancyWindow } from "./types";

// PostgreSQL timestamps can have microseconds, which Date.parse alone truncates.
function instant(value: string): bigint | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/i.exec(value);
  if (!match) return null;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return null;
  const zone = match[8];
  const offsetHours = zone.toUpperCase() === "Z" ? 0 : Number(zone.slice(1, 3));
  const offsetMinutes = zone.toUpperCase() === "Z" ? 0 : Number(zone.slice(4, 6));
  if (offsetHours > 23 || offsetMinutes > 59) return null;
  const offset = (offsetHours * 60 + offsetMinutes) * (zone.startsWith("-") ? -1 : 1);
  const local = new Date(milliseconds + offset * 60000);
  if (local.getUTCFullYear() !== Number(match[1]) || local.getUTCMonth() + 1 !== Number(match[2]) ||
      local.getUTCDate() !== Number(match[3]) || local.getUTCHours() !== Number(match[4]) ||
      local.getUTCMinutes() !== Number(match[5]) || local.getUTCSeconds() !== Number(match[6])) return null;
  const subMillisecond = (match[7] ?? "").padEnd(9, "0").slice(3, 9);
  return BigInt(milliseconds) * BigInt(1000000) + BigInt(subMillisecond);
}

export { instant as parseInstant };

function period(startsAt: string, endsAt: string): [bigint, bigint] | null {
  const start = instant(startsAt), end = instant(endsAt);
  return start !== null && end !== null && start < end ? [start, end] : null;
}

export function isOccupancyPeriodCovered(window: OccupancyWindow | null | undefined, startsAt: string, endsAt: string) {
  if (!window) return false;
  const requested = period(startsAt, endsAt), loaded = period(window.startsAt, window.endsAt);
  return !!requested && !!loaded && requested[0] >= loaded[0] && requested[1] <= loaded[1];
}

export function overlaps(startsAt: string, endsAt: string, otherStart: string, otherEnd: string) {
  const first = period(startsAt, endsAt), second = period(otherStart, otherEnd);
  return !!first && !!second && first[0] < second[1] && first[1] > second[0];
}

export function containsInstant(startsAt: string, endsAt: string, value: string) {
  const range = period(startsAt, endsAt), point = instant(value);
  return !!range && point !== null && range[0] <= point && point < range[1];
}

type SpaceAvailability = "available" | "booked" | "own" | "unavailable" | "unchecked";

function availabilityState(
  space: Space, bookings: Booking[], blackouts: Blackout[], floors: Floor[],
  zones: Zone[], matches: (startsAt: string, endsAt: string) => boolean,
): SpaceAvailability {
  const floor = floors.find(f => f.id === space.floorId);
  if (!floor || (space.zoneId && !zones.some(z => z.id === space.zoneId && z.floorId === floor.id))) return "unchecked";
  if (space.status !== "active" || zones.some(z => z.id === space.zoneId && z.restricted)) return "unavailable";
  const relevantBlackouts = blackouts.filter(b => b.spaceId === space.id || (b.locationId === floor.locationId && !b.spaceId));
  const relevantBookings = bookings.filter(b => b.spaceId === space.id && ["confirmed", "checked_in"].includes(b.status));
  if (relevantBlackouts.some(b => !period(b.startsAt, b.endsAt)) || relevantBookings.some(b => !period(b.startsAt, b.endsAt))) return "unchecked";
  if (relevantBlackouts.some(b => matches(b.startsAt, b.endsAt))) return "unavailable";
  const active = relevantBookings.filter(b => matches(b.startsAt, b.endsAt));
  if (active.some(b => !b.isOwn)) return "booked";
  return active.length ? "own" : "available";
}

export function spaceAvailability(
  space: Space, startsAt: string, endsAt: string, bookings: Booking[],
  blackouts: Blackout[], floors: Floor[], zones: Zone[] = [],
  occupancyWindow?: OccupancyWindow | null,
): SpaceAvailability {
  if (!isOccupancyPeriodCovered(occupancyWindow, startsAt, endsAt)) return "unchecked";
  return availabilityState(space, bookings, blackouts, floors, zones, (start, end) => overlaps(startsAt, endsAt, start, end));
}

export function spaceAvailabilityAt(
  space: Space, at: string, bookings: Booking[], blackouts: Blackout[], floors: Floor[],
  zones: Zone[] = [], occupancyWindow?: OccupancyWindow | null,
): SpaceAvailability {
  if (!occupancyWindow || !containsInstant(occupancyWindow.startsAt, occupancyWindow.endsAt, at)) return "unchecked";
  return availabilityState(space, bookings, blackouts, floors, zones, (start, end) => containsInstant(start, end, at));
}
