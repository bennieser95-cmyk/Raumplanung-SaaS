// @vitest-environment node
import { describe, expect, it } from "vitest";
import { renderCalendar } from "./calendar";

describe("personal calendar text", () => {
  it("removes invalid control characters while preserving valid text and escaping newlines", () => {
    const invalidControls = Array.from({ length: 32 }, (_, code) => code)
      .filter(code => code !== 9 && code !== 10 && code !== 13)
      .concat(127)
      .map(code => String.fromCharCode(code))
      .join("");
    const ics = renderCalendar([{
      id: "60000000-0000-4000-8000-000000000001",
      startsAt: "2027-01-01T10:00:00Z",
      endsAt: "2027-01-01T11:00:00Z",
      title: "Plan\u0001ung\u000b\tÄ\r\n;\\,",
      location: `Büro${invalidControls}1`,
    }]);

    expect(ics).toContain("SUMMARY:Planung\tÄ\\n\\;\\\\\\,");
    expect(ics).toContain("LOCATION:Büro1");
    expect([...ics].some(char => {
      const code = char.charCodeAt(0);
      return (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127;
    })).toBe(false);
  });

  it("rejects events whose UTC dates cannot be represented by RFC 5545's four-digit year", () => {
    const base = {
      id: "60000000-0000-4000-8000-000000000001",
      startsAt: "2027-01-01T10:00:00Z",
      endsAt: "2027-01-01T11:00:00Z",
      title: "Test",
      location: "Büro",
    };
    const invalidBookings = [
      { ...base, startsAt: "+010000-01-01T00:00:00Z" },
      { ...base, endsAt: "9999-12-31T23:30:00-01:00" },
      { ...base, startsAt: "0000-01-01T00:30:00+01:00" },
    ];
    for (const invalid of invalidBookings) {
      expect(() => renderCalendar([base, invalid], new Date("2027-01-01T00:00:00Z"))).toThrow(RangeError);
    }

    const boundary = renderCalendar([{
      ...base,
      startsAt: "9999-12-31T22:30:00-01:00",
      endsAt: "9999-12-31T23:59:59Z",
    }], new Date("2027-01-01T00:00:00Z"));
    expect(boundary).toContain("DTSTART:99991231T233000Z");
    expect(boundary).toContain("DTEND:99991231T235959Z");
    expect(() => renderCalendar([base], new Date("+010000-01-01T00:00:00Z"))).toThrow(RangeError);
  });

  it("continues omitting bookings with malformed dates or IDs", () => {
    const base = {
      id: "60000000-0000-4000-8000-000000000001",
      startsAt: "2027-01-01T10:00:00Z",
      endsAt: "2027-01-01T11:00:00Z",
      title: "Test",
      location: "Büro",
    };
    const ics = renderCalendar([base, { ...base, startsAt: "invalid" }, { ...base, id: "invalid" }]);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });
});
