import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceData } from "@/lib/workspace/types";
import { FloorplanView } from "./floorplan-view";

const mocks = vi.hoisted(() => ({ action: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: mocks.action }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/lib/floorplan/time", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/floorplan/time")>(),
  dateInZone: () => "2026-07-15",
}));

const workspace: WorkspaceData = {
  currentUser: { id: "me", email: "me@example.test", displayName: "Ada" },
  membership: { id: "member", userId: "me", role: "employee", active: true },
  organization: { id: "org", name: "Test", slug: "test", defaultTimezone: "Europe/Berlin" },
  locations: [{ id: "office", name: "Berlin", address: "", timezone: "Europe/Berlin" }],
  floors: [{ id: "floor", locationId: "office", name: "EG", sortOrder: 0, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 0, geometryVersion: 0, walls: [], openings: [] }],
  zones: [],
  spaces: [{ id: "desk", floorId: "floor", zoneId: null, name: "Fenster", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: [] }],
  bookings: [{ id: "busy", spaceId: "desk", userId: null, bookedBy: null, startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T09:00:00Z", status: "confirmed", title: "", checkedInAt: null, isOwn: false }],
  occupancyWindow: { startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T15:00:00Z" },
  blackouts: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};

beforeEach(() => {
  mocks.action.mockReset();
  mocks.refresh.mockReset();
});

describe("Grundriss-Verfügbarkeit", () => {
  it("prüft die vollständige Zeitspanne einschließlich der exakten Fenstergrenzen", () => {
    render(<FloorplanView workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "Fenster: Belegt" }));
    expect(screen.getByRole("button", { name: "Platz buchen" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Von"), { target: { value: "11:00" } });
    expect(screen.getByRole("button", { name: "Fenster: Frei" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Platz buchen" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Bis"), { target: { value: "17:01" } });
    expect(screen.getByRole("button", { name: "Fenster: Ungeprüft" })).toBeInTheDocument();
    expect(screen.getByText(/Verfügbarkeit ist ungeprüft/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Platz buchen" })).toBeDisabled();
  });

  it("zeigt fehlende Belegungsdaten und ungültige Ortszeiten statt einer freien Buchung", () => {
    render(<FloorplanView workspace={{ ...workspace, occupancyWindow: null }} />);
    fireEvent.click(screen.getByRole("button", { name: "Fenster: Ungeprüft" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Verfügbarkeit ist ungeprüft");
    expect(screen.getByRole("button", { name: "Platz buchen" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-03-29" } });
    fireEvent.change(screen.getByLabelText("Von"), { target: { value: "02:30" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Zeitumstellung");
    expect(screen.getByRole("button", { name: "Platz buchen" })).toBeDisabled();
  });

  it("deaktiviert nach erfolgreicher Buchung bis zur erneuten Aktualisierung", async () => {
    mocks.action.mockResolvedValueOnce({ action: "book", success: true });
    render(<FloorplanView workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Von"), { target: { value: "11:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Fenster: Frei" }));
    fireEvent.click(screen.getByRole("button", { name: "Platz buchen" }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
    expect(screen.getByText(/Belegungsdaten werden aktualisiert/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fenster: Ungeprüft" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Platz buchen|Wird gespeichert/ })).toBeDisabled();
  });
});
