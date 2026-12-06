import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Booking, WorkspaceData } from "@/lib/workspace/types";
import { WorkspaceCalendar } from "./calendar";

vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const now = "2026-07-14T06:00:00Z";
function booking(id: string, values: Partial<Booking> = {}): Booking {
  return { id, spaceId: "desk", userId: "me", bookedBy: "me", startsAt: "2026-07-14T07:00:00Z", endsAt: "2026-07-14T09:00:00Z", status: "confirmed", title: "Fokuszeit", checkedInAt: null, isOwn: true, ...values };
}
const data: WorkspaceData = {
  currentUser: { id: "me", email: "me@example.test", displayName: "Ada" },
  membership: { id: "membership", userId: "me", role: "employee", active: true },
  organization: { id: "org", name: "Testorganisation", slug: "test", defaultTimezone: "Europe/Berlin" },
  locations: [{ id: "berlin", name: "Berlin", address: "Teststraße", timezone: "Europe/Berlin" }],
  floors: [{ id: "floor", locationId: "berlin", name: "EG", sortOrder: 0, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 0, geometryVersion: 0, walls: [], openings: [] }],
  spaces: [{ id: "desk", floorId: "floor", zoneId: null, name: "Fensterplatz", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: [] }],
  bookings: [booking("mine"), booking("other", { isOwn: false, userId: null, bookedBy: null, title: "Nicht veröffentlichen" }), booking("cancelled", { status: "cancelled" }), booking("no-show", { status: "no_show" })],
  blackouts: [{ id: "maintenance", locationId: "berlin", spaceId: null, startsAt: "2026-07-14T11:00:00Z", endsAt: "2026-07-14T13:00:00Z", reason: "Wartung" }],
  occupancyWindow: { startsAt: "2026-07-12T00:00:00.000Z", endsAt: "2026-10-01T00:00:00.000Z" },
  zones: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};

describe("Kalender aus Workspace-Daten", () => {
  it("zeigt aktive Belegung und Sperren, aber keine stornierten oder No-show-Buchungen", () => {
    render(<WorkspaceCalendar data={data} now={now} />);
    expect(screen.getByTestId("calendar-booking-mine")).toHaveTextContent("Fokuszeit");
    expect(screen.getByTestId("calendar-booking-other")).toHaveTextContent("Belegt");
    expect(screen.queryByText("Nicht veröffentlichen")).not.toBeInTheDocument();
    expect(screen.queryByTestId("calendar-booking-cancelled")).not.toBeInTheDocument();
    expect(screen.queryByTestId("calendar-booking-no-show")).not.toBeInTheDocument();
    expect(screen.getByText("⊘ Sperrzeit: Wartung")).toBeInTheDocument();
  });

  it("filtert eigene Buchungen, erhält relevante Sperren und navigiert den echten Zeitraum", () => {
    render(<WorkspaceCalendar data={data} now={now} />);
    fireEvent.change(screen.getByLabelText("Sichtbarkeit"), { target: { value: "mine" } });
    expect(screen.getByTestId("calendar-booking-mine")).toBeInTheDocument();
    expect(screen.queryByTestId("calendar-booking-other")).not.toBeInTheDocument();
    expect(screen.getByText("⊘ Sperrzeit: Wartung")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nächster Zeitraum" }));
    expect(screen.queryByTestId("calendar-booking-mine")).not.toBeInTheDocument();
    expect(screen.getByText("Keine Buchungen oder Sperrzeiten in den angezeigten 30 Tagen.")).toBeInTheDocument();
  });

  it("zeigt Standortsperren auch für Standorte ohne Stockwerke und filtert nach Standort", () => {
    const emptyLocation = { id: "hamburg", name: "Hamburg", address: "", timezone: "Europe/Berlin" };
    const closure = { id: "closure", locationId: "hamburg", spaceId: null, startsAt: "2026-07-14T08:00:00Z", endsAt: "2026-07-14T10:00:00Z", reason: "Feiertag" };
    render(<WorkspaceCalendar data={{ ...data, locations: [...data.locations, emptyLocation], blackouts: [...data.blackouts, closure] }} now={now} />);

    expect(screen.getByText("⊘ Sperrzeit: Wartung")).toBeInTheDocument();
    expect(screen.getByText("⊘ Sperrzeit: Feiertag")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Kalenderstandort"), { target: { value: "hamburg" } });
    expect(screen.getByText("⊘ Sperrzeit: Feiertag")).toBeInTheDocument();
    expect(screen.queryByText("⊘ Sperrzeit: Wartung")).not.toBeInTheDocument();
    expect(screen.queryByTestId("calendar-booking-mine")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Kalenderstandort"), { target: { value: "berlin" } });
    expect(screen.getByText("⊘ Sperrzeit: Wartung")).toBeInTheDocument();
    expect(screen.queryByText("⊘ Sperrzeit: Feiertag")).not.toBeInTheDocument();
  });

  it("filtert Standortsperren anhand des ausgewählten Stockwerks oder Platzes", () => {
    const hamburg = { id: "hamburg", name: "Hamburg", address: "", timezone: "Europe/Berlin" };
    const hamburgFloor = { ...data.floors[0], id: "hamburg-floor", locationId: "hamburg", name: "Hamburg EG" };
    const hamburgDesk = { ...data.spaces[0], id: "hamburg-desk", floorId: hamburgFloor.id, name: "Hamburg Platz" };
    const closure = { ...data.blackouts[0], id: "closure", locationId: "hamburg", reason: "Feiertag" };
    const global = { ...data.blackouts[0], id: "global", locationId: null, reason: "Alle" };
    const deskBlock = { ...data.blackouts[0], id: "desk-block", locationId: null, spaceId: "desk", reason: "Platzwartung" };
    render(<WorkspaceCalendar data={{ ...data, locations: [...data.locations, hamburg], floors: [...data.floors, hamburgFloor], spaces: [...data.spaces, hamburgDesk], blackouts: [...data.blackouts, closure, global, deskBlock] }} now={now} />);

    fireEvent.change(screen.getByLabelText("Kalenderstockwerk"), { target: { value: "floor" } });
    expect(screen.getByText("⊘ Sperrzeit: Wartung")).toBeInTheDocument();
    expect(screen.getByText("⊘ Sperrzeit: Alle")).toBeInTheDocument();
    expect(screen.getByText("⊘ Sperrzeit: Platzwartung")).toBeInTheDocument();
    expect(screen.queryByText("⊘ Sperrzeit: Feiertag")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Kalenderstockwerk"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Kalenderplatz"), { target: { value: "hamburg-desk" } });
    expect(screen.getByText("⊘ Sperrzeit: Feiertag")).toBeInTheDocument();
    expect(screen.getByText("⊘ Sperrzeit: Alle")).toBeInTheDocument();
    expect(screen.queryByText("⊘ Sperrzeit: Wartung")).not.toBeInTheDocument();
    expect(screen.queryByText("⊘ Sperrzeit: Platzwartung")).not.toBeInTheDocument();
  });

  it("kennzeichnet Buchungen über Mitternacht mit beiden lokalen Daten", () => {
    const overnight = booking("overnight", {
      startsAt: "2026-07-14T21:00:00Z",
      endsAt: "2026-07-14T23:00:00Z",
    });
    const midnight = booking("midnight", {
      startsAt: "2026-07-14T20:00:00Z",
      endsAt: "2026-07-14T22:00:00Z",
    });
    render(<WorkspaceCalendar data={{ ...data, bookings: [booking("mine"), overnight, midnight] }} now={now} />);

    expect(screen.getByTestId("calendar-booking-mine")).toHaveTextContent("09:00 – 11:00");
    const overnightEntries = screen.getAllByTestId("calendar-booking-overnight");
    expect(overnightEntries).toHaveLength(2);
    overnightEntries.forEach(entry => {
      expect(entry).toHaveTextContent("14.07.2026, 23:00 – 15.07.2026, 01:00");
    });
    expect(screen.getAllByTestId("calendar-booking-midnight")).toHaveLength(1);
    expect(screen.getByTestId("calendar-booking-midnight")).toHaveTextContent("14.07.2026, 22:00 – 15.07.2026, 00:00");
  });

  it("sortiert Buchungen nach dem tatsächlichen Beginn statt nach dem geschriebenen Zeitzonenoffset", () => {
    const later = booking("later", { startsAt: "2026-07-14T08:00:00Z", endsAt: "2026-07-14T09:00:00Z" });
    const earlier = booking("earlier", { startsAt: "2026-07-14T09:00:00+02:00", endsAt: "2026-07-14T10:00:00+02:00" });
    render(<WorkspaceCalendar data={{ ...data, bookings: [later, earlier], blackouts: [] }} now={now} />);

    expect(screen.getAllByTestId(/^calendar-booking-/).map(entry => entry.getAttribute("data-testid")))
      .toEqual(["calendar-booking-earlier", "calendar-booking-later"]);
    expect(screen.getByTestId("calendar-booking-earlier")).toHaveTextContent("09:00 – 10:00");
    expect(screen.getByTestId("calendar-booking-later")).toHaveTextContent("10:00 – 11:00");
  });

  it("sortiert Mikrosekunden über unterschiedliche Offsets hinweg und erhält die Reihenfolge gleicher Zeitpunkte", () => {
    const later = booking("later-micro", { startsAt: "2026-07-14T09:00:00.123900+02:00" });
    const equalFirst = booking("equal-first", { startsAt: "2026-07-14T07:00:00.123100Z" });
    const earlier = booking("earlier-micro", { startsAt: "2026-07-14T09:00:00.123001+02:00" });
    const equalSecond = booking("equal-second", { startsAt: "2026-07-14T08:00:00.123100+01:00" });
    render(<WorkspaceCalendar data={{ ...data, bookings: [later, equalFirst, earlier, equalSecond], blackouts: [] }} now={now} />);

    expect(screen.getAllByTestId(/^calendar-booking-/).map(entry => entry.getAttribute("data-testid")))
      .toEqual(["calendar-booking-earlier-micro", "calendar-booking-equal-first", "calendar-booking-equal-second", "calendar-booking-later-micro"]);
  });

  it("warnt bei ungültigem Buchungsbeginn und zeigt gültige Buchungen weiterhin an", () => {
    const invalid = booking("invalid", { startsAt: "2026-07-14T07:00:00" });
    const calendarData = { ...data, bookings: [invalid, booking("valid")], blackouts: [] };
    const { rerender } = render(<WorkspaceCalendar data={calendarData} now={now} />);

    expect(screen.getByRole("alert")).toHaveTextContent("ungültige Startzeit");
    expect(screen.getByRole("alert")).toHaveTextContent("unvollständig");
    expect(screen.getByTestId("calendar-booking-valid")).toBeInTheDocument();
    expect(screen.queryByTestId("calendar-booking-invalid")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Tag$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Nächster Zeitraum" }));
    expect(screen.queryByText("Keine Belegung")).not.toBeInTheDocument();
    expect(screen.getByText("Belegung für diesen Tag möglicherweise unvollständig.")).toBeInTheDocument();

    rerender(<WorkspaceCalendar data={{ ...calendarData, bookings: [booking("valid")] }} now={now} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Keine Belegung")).toBeInTheDocument();
  });

  it("meldet eine unvollständige Agenda statt eines leeren Zeitraums bei ungültigem Buchungsbeginn", () => {
    const invalid = booking("invalid", { startsAt: "2026-07-14T07:00:00" });
    render(<WorkspaceCalendar data={{ ...data, bookings: [invalid], blackouts: [] }} now={now} />);
    expect(screen.getByRole("alert")).toHaveTextContent("ungültige Startzeit");
    expect(screen.getByText("Für den angezeigten Zeitraum liegen keine vollständigen Belegungsdaten vor.")).toBeInTheDocument();
    expect(screen.queryByText("Keine Buchungen oder Sperrzeiten in den angezeigten 30 Tagen.")).not.toBeInTheDocument();
  });

  it("ordnet Buchungen und Sperren mit Mikrosekunden an der Tagesgrenze halb offen zu", () => {
    const crossingEnd = "2026-07-14T22:00:00.000001Z";
    const midnightEnd = "2026-07-14T22:00:00.000000Z";
    const startsAt = "2026-07-14T21:00:00Z";
    const blackouts = [
      { ...data.blackouts[0], id: "crossing", startsAt, endsAt: "2026-07-15T00:00:00.000001+02:00", reason: "Über Mitternacht" },
      { ...data.blackouts[0], id: "midnight", startsAt, endsAt: "2026-07-15T00:00:00.000000+02:00", reason: "Bis Mitternacht" },
    ];
    const bookings = [
      booking("crossing", { startsAt, endsAt: crossingEnd }),
      booking("midnight", { startsAt, endsAt: midnightEnd }),
    ];
    render(<WorkspaceCalendar data={{ ...data, bookings, blackouts }} now={now} />);

    expect(screen.getAllByTestId("calendar-booking-crossing")).toHaveLength(2);
    expect(screen.getAllByTestId("calendar-booking-midnight")).toHaveLength(1);
    expect(screen.getAllByText("⊘ Sperrzeit: Über Mitternacht")).toHaveLength(2);
    expect(screen.getAllByText("⊘ Sperrzeit: Bis Mitternacht")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /^Tag$/ }));
    fireEvent.change(screen.getByLabelText("Kalenderdatum"), { target: { value: "2026-07-15" } });
    expect(screen.getByTestId("calendar-booking-crossing")).toBeInTheDocument();
    expect(screen.getByText("⊘ Sperrzeit: Über Mitternacht")).toBeInTheDocument();
    expect(screen.queryByText("Keine Belegung")).not.toBeInTheDocument();
  });

  it("zeigt Kalenderdaten auch in Zeitzonen mit UTC+14 ohne Tagesverschiebung", () => {
    render(<WorkspaceCalendar data={{ ...data, organization: { ...data.organization, defaultTimezone: "Pacific/Kiritimati" } }} now={now} />);
    expect(screen.getByRole("heading", { name: "14.07.2026 – 12.08.2026" })).toBeInTheDocument();
  });

  it("bezeichnet einen Tag nur bei vollständig geladenem lokalen Zeitraum als unbelegt", () => {
    const empty = { ...data, bookings: [], blackouts: [], occupancyWindow: { startsAt: "2026-07-13T22:00:00.000Z", endsAt: "2026-07-14T22:00:00.000Z" } };
    const { rerender } = render(<WorkspaceCalendar data={empty} now={now} />);
    fireEvent.click(screen.getByRole("button", { name: /^Tag$/ }));
    expect(screen.getByText("Keine Belegung")).toBeInTheDocument();
    expect(screen.queryByText("Belegung für diesen Tag nicht vollständig geladen.")).not.toBeInTheDocument();

    rerender(<WorkspaceCalendar data={{ ...empty, occupancyWindow: { ...empty.occupancyWindow, endsAt: "2026-07-14T21:59:59.999Z" } }} now={now} />);
    expect(screen.queryByText("Keine Belegung")).not.toBeInTheDocument();
    expect(screen.getByText("Belegung für diesen Tag nicht vollständig geladen.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Belegungen nicht vollständig geladen");
  });
});
