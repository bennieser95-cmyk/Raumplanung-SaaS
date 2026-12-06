import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingAvailabilityResult, WorkspaceData } from "@/lib/workspace/types";
import { BookingSearch, MyBookings } from "./booking";

const mocks = vi.hoisted(() => ({ getAvailability: vi.fn(), action: vi.fn() }));
vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: mocks.action, getBookingAvailability: mocks.getAvailability }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const now = "2026-07-14T22:30:00Z";
const data: WorkspaceData = {
  currentUser: { id: "me", email: "me@example.test", displayName: "Ada" },
  membership: { id: "membership", userId: "me", role: "employee", active: true },
  organization: { id: "org", name: "Test", slug: "test", defaultTimezone: "America/Los_Angeles" },
  locations: [
    { id: "berlin", name: "Berlin", address: "", timezone: "Europe/Berlin" },
    { id: "tokyo", name: "Tokio", address: "", timezone: "Asia/Tokyo" },
  ],
  floors: [
    { id: "eg", locationId: "berlin", name: "EG", sortOrder: 0, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 0, geometryVersion: 0, walls: [], openings: [] },
    { id: "og", locationId: "berlin", name: "OG", sortOrder: 1, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 3, geometryVersion: 0, walls: [], openings: [] },
    { id: "tokyo-floor", locationId: "tokyo", name: "Tokio EG", sortOrder: 0, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 0, geometryVersion: 0, walls: [], openings: [] },
  ],
  zones: [
    { id: "quiet", floorId: "eg", name: "Ruhe", polygon: [], restricted: false },
    { id: "team", floorId: "og", name: "Team", polygon: [], restricted: false },
    { id: "tokyo-zone", floorId: "tokyo-floor", name: "Ost", polygon: [], restricted: false },
  ],
  spaces: [
    { id: "window", floorId: "eg", zoneId: "quiet", name: "Fenster", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: ["Monitor"] },
    { id: "door", floorId: "eg", zoneId: null, name: "Tür", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: ["Dock"] },
    { id: "upstairs", floorId: "og", zoneId: "team", name: "Oben", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: ["Monitor"] },
    { id: "east", floorId: "tokyo-floor", zoneId: "tokyo-zone", name: "Osten", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: [] },
  ],
  bookings: [{ id: "busy", spaceId: "window", userId: null, bookedBy: null, startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T09:00:00Z", status: "confirmed", title: "", checkedInAt: null, isOwn: false }],
  occupancyWindow: { startsAt: "2026-07-14T00:00:00Z", endsAt: "2026-07-17T00:00:00Z" },
  blackouts: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};

function card(name: string) {
  const section = screen.getByRole("heading", { name }).closest("section");
  if (!section) throw new Error("Platzkarte fehlt");
  return within(section);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function available(startsAt: string, endsAt: string): BookingAvailabilityResult {
  return { success: true, availability: { window: { startsAt, endsAt }, bookings: [], blackouts: [] } };
}

beforeEach(() => {
  mocks.getAvailability.mockReset();
  mocks.action.mockReset();
});

describe("Buchungssuche", () => {
  it("verwendet für das anfängliche Datum die Zeitzone des gewählten Standorts", () => {
    render(<BookingSearch data={data} now={now} />);
    expect(screen.getByLabelText("Datum")).toHaveValue("2026-07-15");
    expect(screen.getByText(/Alle Uhrzeiten: Europe\/Berlin/)).toBeInTheDocument();
  });

  it("verwendet ohne Standort die Organisationszeitzone", () => {
    render(<BookingSearch data={{ ...data, locations: [] }} now={now} />);
    expect(screen.getByLabelText("Datum")).toHaveValue("2026-07-14");
  });

  it("kombiniert Stockwerk, Zone und Ausstattung und setzt abhängige Zonen zurück", () => {
    render(<BookingSearch data={data} now={now} />);
    fireEvent.change(screen.getByLabelText("Stockwerk"), { target: { value: "eg" } });
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "quiet" } });
    fireEvent.change(screen.getByLabelText("Ausstattung"), { target: { value: "Monitor" } });
    expect(screen.getByRole("heading", { name: "Fenster" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tür" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Oben" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Stockwerk"), { target: { value: "og" } });
    expect(screen.getByLabelText("Zone")).toHaveValue("");
    expect(screen.getByRole("heading", { name: "Oben" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Standort"), { target: { value: "tokyo" } });
    expect(screen.getByLabelText("Stockwerk")).toHaveValue("");
    expect(screen.getByLabelText("Zone")).toHaveValue("");
    expect(screen.getByText(/Keine passenden Plätze/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Ausstattung"), { target: { value: "" } });
    expect(screen.getByRole("heading", { name: "Osten" })).toBeInTheDocument();
  });

  it("verwirft nach einer Datenaktualisierung nur nicht mehr auswählbare Filter", () => {
    const { rerender } = render(<BookingSearch data={data} now={now} />);
    fireEvent.change(screen.getByLabelText("Stockwerk"), { target: { value: "og" } });
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "team" } });
    fireEvent.change(screen.getByLabelText("Ausstattung"), { target: { value: "Monitor" } });
    rerender(<BookingSearch data={{ ...data }} now={now} />);
    expect(screen.getByLabelText("Zone")).toHaveValue("team");
    expect(screen.getByRole("heading", { name: "Oben" })).toBeInTheDocument();

    const withoutZone = {
      ...data,
      zones: data.zones.filter(zone => zone.id !== "team"),
      spaces: data.spaces.map(space => space.id === "upstairs" ? { ...space, zoneId: null } : space),
    };
    rerender(<BookingSearch data={withoutZone} now={now} />);
    expect(screen.getByLabelText("Zone")).toHaveValue("");
    expect(screen.getByLabelText("Stockwerk")).toHaveValue("og");
    expect(screen.getByRole("heading", { name: "Oben" })).toBeInTheDocument();

    const withoutFloor = { ...withoutZone, floors: data.floors.filter(floor => floor.id !== "og") };
    rerender(<BookingSearch data={withoutFloor} now={now} />);
    expect(screen.getByLabelText("Stockwerk")).toHaveValue("");
    expect(screen.getByLabelText("Ausstattung")).toHaveValue("Monitor");
    expect(screen.getByRole("heading", { name: "Fenster" })).toBeInTheDocument();

    const withoutAmenity = {
      ...withoutFloor,
      spaces: withoutFloor.spaces.map(space => ({ ...space, amenities: space.amenities.filter(a => a !== "Monitor") })),
    };
    rerender(<BookingSearch data={withoutAmenity} now={now} />);
    expect(screen.getByLabelText("Ausstattung")).toHaveValue("");
    expect(screen.getByRole("heading", { name: "Tür" })).toBeInTheDocument();

    rerender(<BookingSearch data={{ ...withoutAmenity, locations: data.locations.filter(location => location.id !== "berlin") }} now={now} />);
    expect(screen.getByLabelText("Standort")).toHaveValue("tokyo");
    expect(screen.getByRole("heading", { name: "Osten" })).toBeInTheDocument();
  });

  it("unterscheidet gleichnamige Plätze über den zugänglichen Namen der Buchungsschaltfläche", () => {
    const spaces = data.spaces.map(space => space.id === "upstairs" ? { ...space, name: "Tür" } : space);
    render(<BookingSearch data={{ ...data, spaces }} now={now} />);

    expect(screen.getByRole("button", { name: "Buchen: Tür · EG · Berlin" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Buchen: Tür · OG · Berlin" })).toBeEnabled();
  });

  it("bewertet Belegung anhand des gewählten Datums und Zeitraums", () => {
    render(<BookingSearch data={data} now={now} />);
    expect(card("Fenster").getByText("● Belegt")).toBeInTheDocument();
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Von"), { target: { value: "11:00" } });
    expect(card("Fenster").getByText("✓ Verfügbar")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Von"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-07-16" } });
    expect(card("Fenster").getByText("✓ Verfügbar")).toBeInTheDocument();
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeEnabled();
  });

  it("prüft einen Zeitraum außerhalb des Snapshots exakt nach und sperrt bis zur Antwort", async () => {
    const pending = deferred<BookingAvailabilityResult>();
    mocks.getAvailability.mockReturnValueOnce(pending.promise);
    render(<BookingSearch data={data} now={now} />);
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-07-18" } });
    expect(card("Fenster").getByText("? Ungeprüft")).toBeInTheDocument();
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
    const start = "2026-07-18T07:00:00.000Z", end = "2026-07-18T15:00:00.000Z";
    await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalledWith(start, end));
    await act(async () => pending.resolve({
      success: true,
      availability: {
        window: { startsAt: start, endsAt: end },
        bookings: [{ ...data.bookings[0], startsAt: start, endsAt: end }],
        blackouts: [{ id: "blackout", locationId: null, spaceId: "door", startsAt: start, endsAt: end, reason: "Wartung" }],
      },
    }));
    expect(card("Fenster").getByText("● Belegt")).toBeInTheDocument();
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
    expect(card("Tür").getByText("− Nicht verfügbar")).toBeInTheDocument();
    expect(card("Tür").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
    expect(card("Oben").getByText("✓ Verfügbar")).toBeInTheDocument();
  });

  it("meldet fehlgeschlagene Prüfungen sichtbar und ermöglicht einen erneuten Versuch", async () => {
    const start = "2026-07-18T07:00:00.000Z", end = "2026-07-18T15:00:00.000Z";
    mocks.getAvailability.mockResolvedValueOnce({ success: false, error: "Verbindung fehlgeschlagen." })
      .mockResolvedValueOnce(available(start, end));
    render(<BookingSearch data={data} now={now} />);
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-07-18" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Verbindung fehlgeschlagen.");
    expect(card("Fenster").getByText("? Ungeprüft")).toBeInTheDocument();
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Erneut prüfen" }));
    await waitFor(() => expect(card("Fenster").getByText("✓ Verfügbar")).toBeInTheDocument());
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeEnabled();
  });

  it("übernimmt weder verspätete noch für einen anderen Zeitraum ausgestellte Antworten", async () => {
    const earlier = deferred<BookingAvailabilityResult>(), later = deferred<BookingAvailabilityResult>();
    mocks.getAvailability.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(later.promise);
    render(<BookingSearch data={data} now={now} />);
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-07-18" } });
    await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-07-19" } });
    await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalledTimes(2));
    const start = "2026-07-19T07:00:00.000Z", end = "2026-07-19T15:00:00.000Z";
    await act(async () => later.resolve(available(start, end)));
    expect(card("Fenster").getByText("✓ Verfügbar")).toBeInTheDocument();
    await act(async () => earlier.resolve({
      success: true,
      availability: { window: { startsAt: "2026-07-18T07:00:00.000Z", endsAt: "2026-07-18T15:00:00.000Z" }, bookings: [data.bookings[0]], blackouts: [] },
    }));
    expect(card("Fenster").getByText("✓ Verfügbar")).toBeInTheDocument();

    mocks.getAvailability.mockResolvedValueOnce(available(start, end));
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-07-20" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("passen nicht zum gewählten Zeitraum");
    expect(card("Fenster").getByText("? Ungeprüft")).toBeInTheDocument();
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
  });

  it("zeigt Fehler bei abgebrochener Anfrage und bei ungültiger Zeitumstellung", async () => {
    mocks.getAvailability.mockRejectedValueOnce(new Error("Netzwerk"));
    render(<BookingSearch data={data} now={now} />);
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-07-18" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Verfügbarkeit konnte nicht geprüft werden");
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
    mocks.getAvailability.mockReturnValue(new Promise(() => {}));
    fireEvent.change(screen.getByLabelText("Datum"), { target: { value: "2026-03-29" } });
    fireEvent.change(screen.getByLabelText("Von"), { target: { value: "02:30" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Zeitumstellung");
    expect(card("Fenster").getByText("? Ungeprüft")).toBeInTheDocument();
    expect(card("Fenster").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
  });

  it("setzt bearbeitete Dialogzeiten beim erneuten Öffnen zurück und invalidiert nach dem Buchen", async () => {
    const pending = deferred<BookingAvailabilityResult>();
    mocks.getAvailability.mockReturnValue(pending.promise);
    mocks.action.mockResolvedValueOnce({ action: "book", success: true });
    render(<BookingSearch data={data} now={now} />);
    const section = screen.getByRole("heading", { name: "Tür" }).closest("section");
    const dialog = section?.querySelector("dialog");
    if (!dialog) throw new Error("Buchungsdialog fehlt");
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    fireEvent.click(card("Tür").getByRole("button", { name: /^Buchen:/ }));
    fireEvent.change(within(dialog).getByLabelText("Beginn"), { target: { value: "2026-07-15T10:00" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Dialog schließen" }));
    fireEvent.click(card("Tür").getByRole("button", { name: /^Buchen:/ }));
    expect(within(dialog).getByLabelText("Beginn")).toHaveValue("2026-07-15T09:00");
    fireEvent.click(within(dialog).getByRole("button", { name: "Verbindlich buchen" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    await waitFor(() => expect(card("Tür").getByText("? Ungeprüft")).toBeInTheDocument());
    expect(card("Tür").getByRole("button", { name: /^Buchen:/ })).toBeDisabled();
    const form = mocks.action.mock.calls[0][0] as FormData;
    expect(form.get("startsAt")).toBe("2026-07-15T07:00:00.000Z");
  });
});

describe("Buchungsaktionen", () => {
  it("sendet die ausgewählte Person und zeigt erst nach bestätigter Übertragung Erfolg", async () => {
    const booking = { ...data.bookings[0], id: "transfer", spaceId: "door", userId: "old", isOwn: false,
      startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T09:00:00Z" };
    const managerData: WorkspaceData = {
      ...data, membership: { ...data.membership, role: "manager" }, bookings: [booking],
      members: [
        { id: "old-member", userId: "old", displayName: "Alt", role: "employee", active: true },
        { id: "new-member", userId: "new", displayName: "Neu", role: "employee", active: true },
        { id: "other-member", userId: "other", displayName: "Fremd", role: "employee", active: true },
      ],
      teams: [{ id: "team", name: "Team", managerId: "me", memberIds: ["old", "new"], zoneIds: [] }],
    };
    mocks.action.mockResolvedValueOnce({ action: "book", success: true });
    render(<MyBookings data={managerData} now={now} />);
    const dialog = screen.getByTestId("booking-transfer").querySelector("dialog");
    if (!dialog) throw new Error("Buchungsdialog fehlt");
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    fireEvent.click(screen.getByRole("button", { name: /^Ändern:/ }));
    expect(within(dialog).getByLabelText("Buchen für")).toHaveValue("old");
    expect(within(dialog).queryByRole("option", { name: "Fremd" })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/überträgt die Buchung/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Buchen für"), { target: { value: "new" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Änderung speichern" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    expect((mocks.action.mock.calls[0][0] as FormData).get("userId")).toBe("new");
    expect(await screen.findByRole("status")).toHaveTextContent("Die ausgewählte Person ist als Buchungsinhaber hinterlegt");
  });

  it("behält einen nicht mehr aktiven bisherigen Inhaber als Auswahl statt stillschweigend selbst zu übernehmen", () => {
    const booking = { ...data.bookings[0], id: "inactive-owner", spaceId: "door", userId: "old", isOwn: false,
      startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T09:00:00Z" };
    const managerData: WorkspaceData = {
      ...data, membership: { ...data.membership, role: "admin" }, bookings: [booking],
      members: [{ id: "old-member", userId: "old", displayName: "Alt", role: "employee", active: false }],
    };
    render(<MyBookings data={managerData} now={now} />);
    const dialog = screen.getByTestId("booking-inactive-owner").querySelector("dialog");
    if (!dialog) throw new Error("Buchungsdialog fehlt");
    expect(within(dialog).getByLabelText("Buchen für")).toHaveValue("old");
    expect(within(dialog).getByText("Alt (inaktiv)")).toBeInTheDocument();
  });

  it("meldet eine abgelehnte Übertragung im Dialog ohne Erfolgsmeldung", async () => {
    const booking = { ...data.bookings[0], id: "denied", spaceId: "door", userId: "me", isOwn: true,
      startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T09:00:00Z" };
    mocks.action.mockResolvedValueOnce({ action: "book", success: false, error: "Änderung nicht gespeichert." });
    render(<MyBookings data={{ ...data, membership: { ...data.membership, role: "admin" }, bookings: [booking] }} now={now} />);
    const dialog = screen.getByTestId("booking-denied").querySelector("dialog");
    if (!dialog) throw new Error("Buchungsdialog fehlt");
    dialog.showModal = () => { dialog.open = true; };
    fireEvent.click(screen.getByRole("button", { name: /^Ändern:/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Änderung speichern" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Änderung nicht gespeichert");
    expect(screen.queryByText(/als Buchungsinhaber hinterlegt/)).not.toBeInTheDocument();
    expect(dialog.open).toBe(true);
  });

  it("bietet Änderungen nur für zukünftige bestätigte Buchungen an und erhält die anderen Aktionen", () => {
    const own = { ...data.bookings[0], spaceId: "door", userId: "me", bookedBy: "me", isOwn: true };
    const bookings: WorkspaceData["bookings"] = [
      { ...own, id: "future", startsAt: "2026-07-14T22:30:00.001Z", endsAt: "2026-07-14T23:00:00Z" },
      { ...own, id: "at-start", startsAt: now, endsAt: "2026-07-14T23:00:00Z" },
      { ...own, id: "running", startsAt: "2026-07-14T22:00:00Z", endsAt: "2026-07-14T23:00:00Z" },
      { ...own, id: "checked-in", status: "checked_in", startsAt: "2026-07-14T22:00:00Z", endsAt: "2026-07-14T23:00:00Z" },
      { ...own, id: "early-check-in", status: "checked_in", startsAt: "2026-07-14T22:35:00Z", endsAt: "2026-07-14T23:00:00Z" },
      { ...own, id: "cancelled", status: "cancelled", startsAt: "2026-07-14T22:35:00Z", endsAt: "2026-07-14T23:00:00Z" },
      { ...own, id: "past", startsAt: "2026-07-14T20:00:00Z", endsAt: "2026-07-14T21:00:00Z" },
      { ...own, id: "other", userId: "other", isOwn: false, startsAt: "2026-07-14T22:35:00Z", endsAt: "2026-07-14T23:00:00Z" },
    ];
    render(<MyBookings data={{ ...data, bookings }} now={now} />);
    fireEvent.change(screen.getByLabelText("Buchungen anzeigen"), { target: { value: "all" } });

    expect(within(screen.getByTestId("booking-future")).getByRole("button", { name: /^Ändern:/ })).toBeEnabled();
    for (const id of ["at-start", "running", "checked-in", "early-check-in"]) {
      const booking = within(screen.getByTestId(`booking-${id}`));
      expect(booking.queryByRole("button", { name: /^Ändern:/ })).not.toBeInTheDocument();
      expect(booking.getByText(/Laufende oder eingecheckte Buchungen können nicht geändert werden/)).toBeInTheDocument();
      expect(booking.getByRole("button", { name: /^Stornieren:/ })).toBeEnabled();
      expect(booking.queryByRole("button", { name: /^Einchecken:/ }) !== null).toBe(!id.includes("check-in") && id !== "checked-in");
    }
    for (const id of ["cancelled", "past"]) {
      expect(within(screen.getByTestId(`booking-${id}`)).queryByRole("button", { name: /^Ändern:/ })).not.toBeInTheDocument();
    }
    expect(screen.queryByTestId("booking-other")).not.toBeInTheDocument();
  });

  it("entfernt die Änderungsaktion beim Beginn auch ohne erneutes Laden", () => {
    vi.useFakeTimers();
    try {
      const booking = { ...data.bookings[0], id: "soon", spaceId: "door", userId: "me", isOwn: true,
        startsAt: "2026-07-14T22:30:01Z", endsAt: "2026-07-14T23:00:00Z" };
      const { rerender } = render(<MyBookings data={{ ...data, bookings: [booking] }} now={now} />);
      expect(screen.getByRole("button", { name: /^Ändern:/ })).toBeEnabled();
      act(() => vi.advanceTimersByTime(500));
      rerender(<MyBookings data={{ ...data, bookings: [booking] }} now={now} />);
      act(() => vi.advanceTimersByTime(500));
      expect(screen.queryByRole("button", { name: /^Ändern:/ })).not.toBeInTheDocument();
      expect(screen.getByText(/Laufende oder eingecheckte Buchungen können nicht geändert werden/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Stornieren:/ })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("aktualisiert Auswahl und Aktionen am exklusiven Buchungsende ohne erneutes Laden", () => {
    vi.useFakeTimers();
    try {
      const booking = { ...data.bookings[0], id: "ending", spaceId: "door", userId: "me", isOwn: true,
        startsAt: "2026-07-14T22:00:00Z", endsAt: "2026-07-14T22:30:01Z" };
      render(<MyBookings data={{ ...data, bookings: [booking] }} now={now} />);
      expect(screen.getByTestId("booking-ending")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Stornieren:/ })).toBeEnabled();
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.queryByTestId("booking-ending")).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Buchungen anzeigen"), { target: { value: "all" } });
      const ended = within(screen.getByTestId("booking-ending"));
      expect(ended.queryByRole("button", { name: /^Einchecken:/ })).not.toBeInTheDocument();
      expect(ended.queryByRole("button", { name: /^Stornieren:/ })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("entfernt in der Verlaufsansicht Aktionen beim Ende eingecheckter Buchungen", () => {
    vi.useFakeTimers();
    try {
      const booking = { ...data.bookings[0], id: "checked-in-ending", spaceId: "door", userId: "me", isOwn: true,
        status: "checked_in" as const, startsAt: "2026-07-14T22:00:00Z", endsAt: "2026-07-14T22:30:01Z" };
      render(<MyBookings data={{ ...data, bookings: [booking] }} now={now} />);
      fireEvent.change(screen.getByLabelText("Buchungen anzeigen"), { target: { value: "all" } });
      expect(screen.getByRole("button", { name: /^Stornieren:/ })).toBeEnabled();
      act(() => vi.advanceTimersByTime(1000));
      const ended = within(screen.getByTestId("booking-checked-in-ending"));
      expect(ended.queryByRole("button", { name: /^Stornieren:/ })).not.toBeInTheDocument();
      expect(ended.queryByText(/Laufende oder eingecheckte Buchungen können nicht geändert werden/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ordnet eine genau jetzt endende Buchung dem Verlauf zu", () => {
    const booking = { ...data.bookings[0], id: "at-end", spaceId: "door", userId: "me", isOwn: true,
      startsAt: "2026-07-14T22:00:00Z", endsAt: now };
    render(<MyBookings data={{ ...data, bookings: [booking] }} now={now} />);
    expect(screen.queryByTestId("booking-at-end")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Buchungen anzeigen"), { target: { value: "all" } });
    expect(screen.getByTestId("booking-at-end")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Stornieren:/ })).not.toBeInTheDocument();
  });

  it("benennt Aktionen mit Platz, Zeitraum und gegebenenfalls buchender Person und sendet die gewählte Buchung", async () => {
    const own = {
      ...data.bookings[0], id: "own", spaceId: "door", userId: "me", bookedBy: "me", isOwn: true,
      startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T09:00:00Z",
    };
    const other = {
      ...own, id: "other", userId: "other-user", isOwn: false,
      startsAt: "2026-07-16T08:00:00Z", endsAt: "2026-07-16T10:00:00Z",
    };
    const managerData: WorkspaceData = {
      ...data,
      membership: { ...data.membership, role: "manager" },
      members: [{ id: "member", userId: "other-user", displayName: "Bea", role: "employee", active: true }],
      bookings: [own, other],
    };
    mocks.action.mockResolvedValueOnce({ action: "cancelBooking", success: true });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<MyBookings data={managerData} now={now} />);

    const ownCard = within(screen.getByTestId("booking-own"));
    const otherCard = within(screen.getByTestId("booking-other"));
    const ownContext = "Tür · EG · Berlin · 15.07.2026, 09:00 (Europe/Berlin)";
    const otherContext = "Tür · EG · Berlin · 16.07.2026, 10:00 (Europe/Berlin) · für Bea";
    expect(ownCard.getByRole("button", { name: `Ändern: ${ownContext}` })).toBeInTheDocument();
    expect(ownCard.getByRole("button", { name: `Einchecken: ${ownContext}` })).toBeInTheDocument();
    expect(otherCard.getByRole("button", { name: `Stornieren: ${otherContext}` })).toBeInTheDocument();

    fireEvent.click(otherCard.getByRole("button", { name: `Stornieren: ${otherContext}` }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const form = mocks.action.mock.calls[0][0] as FormData;
    expect(form.get("action")).toBe("cancelBooking");
    expect(form.get("bookingId")).toBe("other");
  });
});
