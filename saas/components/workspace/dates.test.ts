import { describe, expect, it } from "vitest";
import { dateKey, isLocalDateRangeCovered, localInput, shiftDay, toInstant } from "./dates";

describe("Standortzeiten der Workspace-UI", () => {
  it("konvertiert unabhängig von der Gerätezeitzone und über Tagesgrenzen", () => {
    expect(toInstant("2026-07-14T09:00", "Europe/Berlin")).toBe("2026-07-14T07:00:00.000Z");
    expect(toInstant("2026-01-14T09:00", "Europe/Berlin")).toBe("2026-01-14T08:00:00.000Z");
    expect(dateKey("2026-07-14T23:30:00Z", "Europe/Berlin")).toBe("2026-07-15");
    expect(localInput("2026-07-14T23:30:00Z", "Europe/Berlin")).toBe("2026-07-15T01:30");
  });

  it("weist nicht vorhandene und doppeldeutige Zeiten bei der Zeitumstellung ab", () => {
    expect(() => toInstant("2026-03-29T02:30", "Europe/Berlin")).toThrow("Zeitumstellung");
    expect(() => toInstant("2026-10-25T02:30", "Europe/Berlin")).toThrow("Zeitumstellung");
    expect(toInstant("2026-10-25T03:30", "Europe/Berlin")).toBe("2026-10-25T02:30:00.000Z");
  });

  it("berücksichtigt halbstündige und dreiviertelstündige UTC-Abstände", () => {
    expect(toInstant("2026-07-14T09:00", "Asia/Kolkata")).toBe("2026-07-14T03:30:00.000Z");
    expect(toInstant("2026-07-14T09:00", "Asia/Kathmandu")).toBe("2026-07-14T03:15:00.000Z");
  });

  it("verschiebt Kalenderdaten korrekt über Monats- und Jahresgrenzen", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2028-03-01", -1)).toBe("2028-02-29");
  });

  it.each([
    ["2026-03-29", "2026-03-28T23:00:00.000Z", "2026-03-29T22:00:00.000Z"],
    ["2026-10-25", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z"],
  ])("prüft die vollständigen lokalen Tagesgrenzen am %s", (day, startsAt, endsAt) => {
    expect(isLocalDateRangeCovered({ startsAt, endsAt }, day, day, "Europe/Berlin")).toBe(true);
    expect(isLocalDateRangeCovered({ startsAt: new Date(Date.parse(startsAt) + 1).toISOString(), endsAt }, day, day, "Europe/Berlin")).toBe(false);
    expect(isLocalDateRangeCovered({ startsAt, endsAt: new Date(Date.parse(endsAt) - 1).toISOString() }, day, day, "Europe/Berlin")).toBe(false);
  });

  it("weist ungültige und umgekehrte lokale Datumsbereiche ab", () => {
    const window = { startsAt: "2026-02-01T00:00:00.000Z", endsAt: "2026-04-01T00:00:00.000Z" };
    expect(isLocalDateRangeCovered(window, "2026-02-28", "2026-02-30", "Europe/Berlin")).toBe(false);
    expect(isLocalDateRangeCovered(window, "2026-02-28", "2026-03-1", "Europe/Berlin")).toBe(false);
    expect(isLocalDateRangeCovered(window, "2026-02-30", "2026-03-01", "Europe/Berlin")).toBe(false);
    expect(isLocalDateRangeCovered(window, "2026-03-01", "2026-02-28", "Europe/Berlin")).toBe(false);
    expect(isLocalDateRangeCovered(null, "2026-02-28", "2026-02-28", "Europe/Berlin")).toBe(false);
    expect(isLocalDateRangeCovered(window, "2026-02-28", "2026-02-28", "Invalid/Zone")).toBe(false);
    expect(isLocalDateRangeCovered(
      { startsAt: "2028-02-28T23:00:00.000Z", endsAt: "2028-02-29T23:00:00.000Z" },
      "2028-02-29", "2028-02-29", "Europe/Berlin",
    )).toBe(true);
  });
});
