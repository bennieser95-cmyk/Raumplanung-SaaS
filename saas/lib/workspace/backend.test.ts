// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseAction } from "./validation";
import { renderCalendar } from "./calendar";
import { containsInstant, isOccupancyPeriodCovered, spaceAvailability } from "./availability";
import type { Blackout, Booking, Floor, Space } from "./types";

const space: Space = { id: "60000000-0000-4000-8000-000000000001", floorId: "floor", zoneId: null, name: "Platz", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: [] };
const form = (action: string, values: Record<string, string>) => {
  const data = new FormData();
  data.set("action", action);
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
};
describe("workspace server validation", () => {
  it("strips untrusted organization and role from a booking and accepts atomic reschedule ID", () => {
    const parsed = parseAction(form("book", { spaceId: space.id, bookingId: space.id, startsAt: "2027-03-28T00:30:00Z", endsAt: "2027-03-28T01:30:00Z", orgId: "foreign", role: "admin" }));
    expect(parsed.payload).not.toHaveProperty("orgId");
    expect(parsed.payload).not.toHaveProperty("role");
    expect(parsed.payload).toHaveProperty("bookingId", space.id);
  });
  it("rejects prototype action names, local wall-clock timestamps, infinite geometry, and ambiguous blackout scope", () => {
    expect(() => parseAction(form("__proto__", {}))).toThrow();
    expect(() => parseAction(form("book", { spaceId: space.id, startsAt: "2027-10-31T02:30", endsAt: "2027-10-31T03:30" }))).toThrow();
    expect(() => parseAction(form("saveSpace", { floorId: space.id, name: "Desk", kind: "desk", capacity: "1", status: "active", polygon: "[]", position: '{"x":1e999,"y":0}', amenities: "[]" }))).toThrow();
    expect(() => parseAction(form("saveBlackout", { locationId: space.id, spaceId: space.id, startsAt: "2027-01-01T10:00:00Z", endsAt: "2027-01-01T11:00:00Z", reason: "Test" }))).toThrow();
  });
});
describe("availability", () => {
  const start = "2027-01-01T10:00:00Z", end = "2027-01-01T11:00:00Z";
  const floor = { id: "floor", locationId: "location" } as Floor;
  const window = { startsAt: start, endsAt: "2027-01-01T12:00:00Z" };
  it("treats adjacency as free, a blackout as unavailable, and a personal booking separately", () => {
    const booking = { id: "booking", spaceId: space.id, startsAt: end, endsAt: "2027-01-01T12:00:00Z", status: "confirmed", isOwn: true } as Booking;
    expect(spaceAvailability(space, start, end, [booking], [], [floor], [], window)).toBe("available");
    expect(spaceAvailability(space, end, booking.endsAt, [booking], [], [floor], [], window)).toBe("own");
    const blackout = { locationId: "location", spaceId: null, startsAt: start, endsAt: end } as Blackout;
    expect(spaceAvailability(space, start, end, [], [blackout], [floor], [], window)).toBe("unavailable");
    expect(spaceAvailability({ ...space, status: "cleaning" }, start, end, [], [], [floor], [], window)).toBe("unavailable");
  });
  it("requires the whole half-open selection to lie within the exact loaded window", () => {
    expect(isOccupancyPeriodCovered(window, start, window.endsAt)).toBe(true);
    expect(isOccupancyPeriodCovered(window, "2027-01-01T10:59:59+01:00", end)).toBe(false);
    expect(isOccupancyPeriodCovered(window, start, "2027-01-01T12:00:00.000001Z")).toBe(false);
    expect(isOccupancyPeriodCovered(window, end, end)).toBe(false);
    expect(isOccupancyPeriodCovered(null, start, end)).toBe(false);
    expect(spaceAvailability(space, start, end, [], [], [floor])).toBe("unchecked");
    expect(spaceAvailability(space, start, "2027-01-01T12:00:00.000001Z", [], [], [floor], [], window)).toBe("unchecked");
  });
  it("does not truncate overlapping microseconds or treat malformed data as free", () => {
    const booking = { spaceId: space.id, startsAt: "2027-01-01T09:00:00Z", endsAt: "2027-01-01T10:00:00.000001Z", status: "confirmed", isOwn: false } as Booking;
    expect(spaceAvailability(space, start, end, [booking], [], [floor], [], window)).toBe("booked");
    expect(containsInstant(booking.startsAt, booking.endsAt, start)).toBe(true);
    expect(spaceAvailability(space, start, end, [{ ...booking, endsAt: start }], [], [floor], [], window)).toBe("available");
    expect(spaceAvailability(space, start, end, [{ ...booking, endsAt: "not-a-date" }], [], [floor], [], window)).toBe("unchecked");
    expect(spaceAvailability(space, start, end, [], [], [], [], window)).toBe("unchecked");
  });
});
describe("personal ICS", () => {
  it("emits UTC instants across DST and prevents content-line injection while folding UTF-8 bytes", () => {
    const ics = renderCalendar([{ id: space.id, startsAt: "2027-03-28T01:30:00+01:00", endsAt: "2027-03-28T03:30:00+02:00", title: "Ä".repeat(90) + "\r\nBEGIN:VEVENT,evil;value", location: "Büro\\1" }], new Date("2027-01-01T00:00:00Z"));
    expect(ics).toContain("DTSTART:20270328T003000Z");
    expect(ics).toContain("DTEND:20270328T013000Z");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2); // Second is escaped text, not a content line.
    expect(ics.split("\r\n").filter(line => line === "BEGIN:VEVENT")).toHaveLength(1);
    expect(ics).toContain("\\nBEGIN:VEVENT\\,evil\\;value");
    expect(ics.split("\r\n").every(line => new TextEncoder().encode(line).length <= 75)).toBe(true);
  });
});
