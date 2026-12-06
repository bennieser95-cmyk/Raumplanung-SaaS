import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Booking, WorkspaceData } from "@/lib/workspace/types";
import { Settings } from "./admin";
import { Dashboard, Reports } from "./dashboard";

vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const now = "2026-07-14T12:00:00Z";
function booking(id: string, values: Partial<Booking> = {}): Booking {
  return {
    id, spaceId: "desk-a", userId: "person-a", bookedBy: "person-a", startsAt: "2026-07-14T07:00:00Z",
    endsAt: "2026-07-14T08:00:00Z", status: "checked_in", title: "", checkedInAt: "2026-07-14T07:01:00Z",
    isOwn: false, ...values,
  };
}
const data: WorkspaceData = {
  currentUser: { id: "admin", email: "admin@example.invalid", displayName: "Admin" },
  membership: { id: "membership", userId: "admin", role: "admin", active: true },
  organization: { id: "org", name: "Test", slug: "test", defaultTimezone: "Europe/Berlin" },
  locations: [{ id: "berlin", name: "Berlin", address: "", timezone: "Europe/Berlin" }],
  floors: [{ id: "floor", locationId: "berlin", name: "EG", sortOrder: 0, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 0, geometryVersion: 0, walls: [], openings: [] }],
  zones: [
    { id: "alpha", floorId: "floor", name: "Alpha", polygon: [], restricted: false },
    { id: "beta", floorId: "floor", name: "Beta", polygon: [], restricted: false },
  ],
  spaces: [
    { id: "desk-a", floorId: "floor", zoneId: "alpha", name: "Platz A", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: [] },
    { id: "desk-b", floorId: "floor", zoneId: "beta", name: "Platz B", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: [] },
  ],
  bookings: [
    booking("one"),
    booking("two", { startsAt: "2026-07-14T08:00:00Z", endsAt: "2026-07-14T10:00:00Z" }),
    booking("anonymous", { spaceId: "desk-b", userId: null, bookedBy: null, checkedInAt: null }),
    booking("cancelled", { spaceId: "desk-b", status: "cancelled" }),
  ],
  occupancyWindow: { startsAt: "2026-07-01T00:00:00.000Z", endsAt: "2026-08-01T00:00:00.000Z" },
  teams: [{ id: "team", name: "Team Eins", managerId: null, memberIds: ["person-a", "person-b"], zoneIds: [] }],
  blackouts: [], rules: [], members: [], notifications: [], auditLog: [],
};

function panel(title: string) {
  const section = screen.getByRole("heading", { name: title }).closest("section");
  if (!section) throw new Error(`Berichtsbereich ${title} fehlt.`);
  return within(section);
}

describe("Berichte aus sichtbaren Buchungen", () => {
  it("wertet Starts, ruhige Zonen, eindeutige Check-ins und Monate ohne Stornierungen aus", () => {
    render(<Reports data={data} now={now} />);

    const starts = panel("Häufige Buchungsstarts").getAllByRole("listitem");
    expect(starts[0]).toHaveTextContent("09:00 – 09:59 Uhr");
    expect(starts[0]).toHaveTextContent("2 Buchungen");
    expect(starts[1]).toHaveTextContent("10:00 – 10:59 Uhr");

    const zones = panel("Ruhige Zonen").getAllByRole("row");
    expect(within(zones[1]).getByRole("rowheader")).toHaveTextContent("Beta");
    expect(within(zones[1]).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["1", "1", "1"]);
    expect(within(zones[2]).getByRole("rowheader")).toHaveTextContent("Alpha");
    expect(within(zones[2]).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["1", "3", "3"]);

    expect(panel("Team-Anwesenheit").getByRole("listitem")).toHaveTextContent("1 Person");
    expect(panel("Team-Anwesenheit").getByText(/je nach Rolle kann die Auswertung unvollständig sein/)).toBeInTheDocument();
    const month = panel("Buchungen nach Monat").getAllByRole("row")[1];
    expect(within(month).getByRole("rowheader")).toHaveTextContent("2026-07");
    expect(within(month).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["3", "4"]);
  });

  it("filtert nach Standort und ordnet einen Monatswechsel der Berichtszeitzone zu", () => {
    const otherFloor = { ...data.floors[0], id: "other-floor", locationId: "new-york" };
    const otherSpace = { ...data.spaces[0], id: "other-desk", floorId: otherFloor.id, zoneId: "other-zone" };
    const extended: WorkspaceData = {
      ...data,
      locations: [...data.locations, { id: "new-york", name: "New York", address: "", timezone: "America/New_York" }],
      floors: [...data.floors, otherFloor],
      zones: [...data.zones, { id: "other-zone", floorId: otherFloor.id, name: "Gamma", polygon: [], restricted: false }],
      spaces: [...data.spaces, otherSpace],
      bookings: [...data.bookings, booking("other", { spaceId: otherSpace.id, status: "confirmed", startsAt: "2026-07-01T03:30:00Z", endsAt: "2026-07-01T04:30:00Z", checkedInAt: null })],
    };
    render(<Reports data={extended} now={now} />);
    fireEvent.change(screen.getByLabelText("Berichtsstandort"), { target: { value: "new-york" } });
    fireEvent.change(screen.getByLabelText("Von Datum"), { target: { value: "2026-06-30" } });

    expect(panel("Häufige Buchungsstarts").getByRole("listitem")).toHaveTextContent("23:00 – 23:59 Uhr");
    const zones = panel("Ruhige Zonen").getAllByRole("row");
    expect(zones).toHaveLength(2);
    expect(within(zones[1]).getByRole("rowheader")).toHaveTextContent("Gamma");
    const month = panel("Buchungen nach Monat").getAllByRole("row")[1];
    expect(within(month).getByRole("rowheader")).toHaveTextContent("2026-06");
    expect(within(month).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["1", "1"]);
  });

  it("weist auf unvollständig geladene Zeiträume hin", () => {
    render(<Reports data={{ ...data, occupancyWindow: null }} now={now} />);
    expect(screen.getByRole("status")).toHaveTextContent("Die Auswertung kann unvollständig sein.");
  });

  it("kennzeichnet sichtbare Stornierungen auch bei vollständig geladenem Belegungszeitraum als möglicherweise unvollständig", () => {
    const employeeData: WorkspaceData = {
      ...data,
      membership: { ...data.membership, role: "employee" },
      bookings: [booking("anonym", { userId: null, bookedBy: null, status: "confirmed", checkedInAt: null })],
      occupancyWindow: { startsAt: "2026-06-30T22:00:00Z", endsAt: "2026-08-01T00:00:00Z" },
    };
    render(<Reports data={employeeData} now={now} />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    const cancellations = screen.getByText("Stornierungen").closest("section");
    if (!cancellations) throw new Error("Kennzahl fehlt.");
    expect(within(cancellations).getByText("0")).toBeInTheDocument();
    expect(within(cancellations).getByText(/Nur sichtbare Stornierungen.*unvollständig/)).toBeInTheDocument();
  });

  it("skaliert den Stundenanteil auch bei insgesamt weniger als einer Stunde korrekt", () => {
    const shortBooking = booking("short", {
      status: "confirmed", checkedInAt: null,
      startsAt: "2026-07-14T07:00:00Z", endsAt: "2026-07-14T07:15:00Z",
    });
    render(<Reports data={{ ...data, bookings: [shortBooking] }} now={now} />);

    const usage = panel("Nutzung nach Platz");
    const meter = usage.getByLabelText("Stundenanteil Platz A");
    expect(meter).toHaveAttribute("value", "0.25");
    expect(meter).toHaveAttribute("max", "0.25");
    expect(within(usage.getAllByRole("row")[1]).getByText("100 %")).toBeInTheDocument();
    expect(within(usage.getAllByRole("row")[2]).getByText("0 %")).toBeInTheDocument();
  });

  it("zeigt ohne gebuchte Stunden keinen rechnerisch undefinierten Anteil", () => {
    render(<Reports data={{ ...data, bookings: [] }} now={now} />);

    const usage = panel("Nutzung nach Platz");
    expect(usage.queryByRole("meter")).not.toBeInTheDocument();
    for (const row of usage.getAllByRole("row").slice(1)) {
      expect(within(row).getAllByRole("cell")[2]).toHaveTextContent("–");
    }
    expect(usage.getByText("Ohne gebuchte Stunden ist kein Anteil berechenbar.")).toBeInTheDocument();
  });

  it("macht breite Berichtstabellen als benannte Bereiche per Tastatur fokussierbar", () => {
    render(<Reports data={data} now={now} />);
    for (const name of ["Nutzung nach Platz", "Ruhige Zonen", "Buchungen nach Monat"]) {
      const region = screen.getByRole("region", { name: `${name} (bei Bedarf horizontal scrollen)` });
      expect(region).toHaveAttribute("tabindex", "0");
      expect(within(region).getByRole("table")).toBeInTheDocument();
      region.focus();
      expect(region).toHaveFocus();
    }
  });

  it("macht auch den Änderungsverlauf als Tabelle per Tastatur erreichbar", () => {
    const withAudit = {
      ...data,
      auditLog: [{ id: "entry", actorId: "admin", action: "update", entity: "booking", entityId: "one", at: now }],
    };
    render(<Settings data={withAudit} now={now} />);
    const region = screen.getByRole("region", { name: "Änderungsverlauf (bei Bedarf horizontal scrollen)" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
    region.focus();
    expect(region).toHaveFocus();
  });
});

describe("Dashboard-Belegung", () => {
  it("zeichnet gespeicherte Wandhöhe und Öffnung räumlich und wechselt zur Draufsicht", () => {
    const floor = {
      ...data.floors[0], floorHeightM: 3,
      walls: [{ id: "wall", x1: 0, y1: 0, x2: 10, y2: 0, thicknessM: 0.2, heightM: 3 }],
      openings: [{ id: "door", wallId: "wall", kind: "door" as const, offsetM: 2, widthM: 1, heightM: 2, sillHeightM: 0 }],
    };
    render(<Dashboard data={{ ...data, floors: [floor], spaces: [] }} now={now} />);

    const graphic = screen.getByRole("img", { name: /Grundriss EG, räumliche Ansicht/ });
    const wall = graphic.querySelector("path");
    expect(wall).toHaveAttribute("fill-rule", "evenodd");
    expect(wall?.getAttribute("d")?.match(/M /g)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Räumlich" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Von oben" }));
    expect(screen.getByRole("button", { name: "Von oben" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: /Grundriss EG\./ }).querySelectorAll("line")).toHaveLength(2);
  });

  it("zeigt echte Stockwerke und ungeprüfte Platzstatus statt erfundener Belegung", () => {
    const upperFloor = { ...data.floors[0], id: "upper", name: "OG" };
    const upperSpace = { ...data.spaces[0], id: "upper-desk", name: "Platz oben", floorId: "upper", zoneId: null };
    render(<Dashboard data={{ ...data, floors: [...data.floors, upperFloor], spaces: [...data.spaces, upperSpace], occupancyWindow: null }} now={now} />);

    fireEvent.change(screen.getByLabelText("Stockwerk"), { target: { value: "upper" } });
    expect(screen.getByRole("img", { name: /Grundriss OG/ })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Plätze und Status anzeigen (1)"));
    expect(screen.getByRole("listitem")).toHaveTextContent("Platz obenUngeprüft");
  });

  it("zeigt einen Leerzustand ohne erfundenen Grundriss", () => {
    render(<Dashboard data={{ ...data, floors: [], spaces: [] }} now={now} />);
    expect(screen.getByText(/Noch kein Stockwerk vorhanden/)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Grundriss/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Büro verwalten" })).toHaveAttribute("href", "/buero-verwalten");
  });

  it("zeigt Verfügbarkeit nur bei vollständig geprüften Daten an", () => {
    const { rerender } = render(<Dashboard data={data} now={now} />);
    const available = screen.getByText("Jetzt verfügbare Plätze").closest("section");
    if (!available) throw new Error("Kennzahl fehlt.");
    expect(within(available).getByText("2")).toBeInTheDocument();

    rerender(<Dashboard data={{ ...data, occupancyWindow: null }} now={now} />);
    expect(within(available).getByText("–")).toBeInTheDocument();
    expect(within(available).getByText("Belegung nicht vollständig geprüft")).toBeInTheDocument();
  });

  it("bewertet die Belegung exakt zum aktuellen Zeitpunkt", () => {
    const future = booking("future", {
      status: "confirmed", startsAt: "2026-07-14T12:00:00.000001Z",
      endsAt: "2026-07-14T13:00:00Z", checkedInAt: null,
    });
    const { rerender } = render(<Dashboard data={{ ...data, bookings: [future] }} now={now} />);
    const available = screen.getByText("Jetzt verfügbare Plätze").closest("section");
    if (!available) throw new Error("Kennzahl fehlt.");
    expect(within(available).getByText("2")).toBeInTheDocument();

    rerender(<Dashboard data={{ ...data, bookings: [{ ...future, startsAt: now }] }} now={now} />);
    expect(within(available).getByText("1")).toBeInTheDocument();
  });
});
