import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, Booking, WorkspaceData } from "@/lib/workspace/types";
import { parseAction } from "@/lib/workspace/validation";
import QrCheckInPage from "@/app/(app)/check-in/[spaceId]/page";
import { qrCheckInAction } from "./qr-check-in-action";
import { QrCheckIn } from "./qr-check-in";
import { SpaceQrCode } from "./space-qr-code";

const mocks = vi.hoisted(() => ({
  getWorkspace: vi.fn(),
  action: vi.fn(),
  refresh: vi.fn(),
  redirect: new Error("NEXT_REDIRECT"),
}));
vi.mock("@/lib/workspace/actions", () => ({ getWorkspace: mocks.getWorkspace, workspaceAction: mocks.action }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  unstable_rethrow: (error: unknown) => { if (error === mocks.redirect) throw error; },
}));

const spaceId = "a0000000-0000-4000-8000-000000000001";
const otherSpaceId = "a0000000-0000-4000-8000-000000000002";
const firstId = "b0000000-0000-4000-8000-000000000001";
const secondId = "b0000000-0000-4000-8000-000000000002";
const now = "2026-07-14T08:30:00Z";
const baseBooking: Booking = {
  id: firstId, spaceId, userId: "me", bookedBy: "me", isOwn: true,
  startsAt: "2026-07-14T08:00:00Z", endsAt: "2026-07-14T10:00:00Z",
  status: "confirmed", title: "", checkedInAt: null,
};
const data: WorkspaceData = {
  currentUser: { id: "me", email: "me@example.test", displayName: "Ada" },
  membership: { id: "membership", userId: "me", role: "admin", active: true },
  organization: { id: "org", name: "Test", slug: "test", defaultTimezone: "Europe/Berlin" },
  locations: [{ id: "location", name: "Berlin", address: "", timezone: "Europe/Berlin" }],
  floors: [{ id: "floor", locationId: "location", name: "EG", sortOrder: 0, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 0, geometryVersion: 0, walls: [], openings: [] }],
  zones: [],
  spaces: [{ id: spaceId, floorId: "floor", zoneId: null, name: "Fensterplatz", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 0, y: 0 }, amenities: [] }],
  bookings: [
    { ...baseBooking, id: secondId, startsAt: "2026-07-14T11:00:00Z", endsAt: "2026-07-14T12:00:00Z" },
    baseBooking,
    { ...baseBooking, id: "b0000000-0000-4000-8000-000000000003", status: "checked_in", startsAt: "2026-07-14T12:00:00Z", endsAt: "2026-07-14T13:00:00Z" },
    { ...baseBooking, id: "b0000000-0000-4000-8000-000000000004", spaceId: otherSpaceId },
    { ...baseBooking, id: "b0000000-0000-4000-8000-000000000005", userId: "other", isOwn: true },
    { ...baseBooking, id: "b0000000-0000-4000-8000-000000000006", status: "cancelled" },
    { ...baseBooking, id: "b0000000-0000-4000-8000-000000000007", endsAt: now },
  ],
  blackouts: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};

function request(bookingId: string, requestedSpaceId = spaceId) {
  const form = new FormData();
  form.set("bookingId", bookingId);
  form.set("spaceId", requestedSpaceId);
  return form;
}

beforeEach(() => {
  mocks.getWorkspace.mockReset().mockResolvedValue(data);
  mocks.action.mockReset();
  mocks.refresh.mockReset();
});

describe("QR-Check-in", () => {
  it("zeigt nur eigene, passende Buchungen und wählt mehrere nicht automatisch aus", async () => {
    mocks.action.mockResolvedValue({ action: "checkIn", success: false, error: "Noch außerhalb des Zeitfensters." });
    render(<QrCheckIn data={data} spaceId={spaceId} now={now} />);

    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(screen.getByText("Eingecheckt")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: /Für Buchung ab .* einchecken/ });
    expect(buttons).toHaveLength(2);
    expect(mocks.action).not.toHaveBeenCalled();

    const second = buttons[1].closest("article");
    expect(second && within(second).getByText(/13:00/)).toBeInTheDocument();
    fireEvent.click(buttons[1]);
    expect(await screen.findByRole("alert")).toHaveTextContent("Noch außerhalb des Zeitfensters.");
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("action")).toBe("checkIn");
    expect(sent.get("bookingId")).toBe(secondId);
    expect(sent.get("spaceId")).toBe(spaceId);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("entfernt abgelaufene Buchungen auch ohne Seitenaktualisierung genau zum Buchungsende", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
    const expiringData = {
      ...data,
      bookings: [
        { ...baseBooking, endsAt: "2026-07-14T08:31:00Z" },
        { ...baseBooking, id: secondId, status: "checked_in" as const, endsAt: "2026-07-14T08:32:00Z" },
      ],
    };
    const rendered = render(<QrCheckIn data={expiringData} spaceId={spaceId} now={now} />);
    try {
      expect(screen.getAllByRole("article")).toHaveLength(2);
      expect(screen.getByText(/vor dem Buchungsende möglich/)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(30_000));
      rendered.rerender(<QrCheckIn data={{ ...expiringData, bookings: [...expiringData.bookings] }} spaceId={spaceId} now={now} />);
      act(() => vi.advanceTimersByTime(29_999));
      expect(screen.getAllByRole("article")).toHaveLength(2);
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getAllByRole("article")).toHaveLength(1);
      expect(screen.queryByRole("button", { name: /einchecken/ })).not.toBeInTheDocument();
      expect(screen.getByText("Eingecheckt")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(60_000));
      expect(screen.queryByRole("article")).not.toBeInTheDocument();
      expect(screen.getByText(/keine laufende oder zukünftige bestätigte Buchung/)).toBeInTheDocument();
    } finally {
      rendered.unmount();
      vi.useRealTimers();
    }
  });

  it("sendet zwei sofortige Submits nur einmal und erlaubt nach einer Ablehnung einen erneuten Versuch", async () => {
    let resolve!: (result: ActionResult) => void;
    const pending = new Promise<ActionResult>(done => { resolve = done; });
    mocks.action.mockReturnValue(pending);
    render(<QrCheckIn data={data} spaceId={spaceId} now={now} />);

    const button = screen.getAllByRole("button", { name: /Für Buchung ab .* einchecken/ })[0];
    const form = button.closest("form");
    if (!form) throw new Error("Check-in-Formular fehlt.");
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(mocks.getWorkspace).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocks.action).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();

    await act(async () => {
      resolve({ action: "checkIn", success: false, error: "Bitte erneut versuchen." });
      await pending;
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Bitte erneut versuchen.");
    expect(button).not.toBeDisabled();
    fireEvent.submit(form);
    await waitFor(() => expect(mocks.action).toHaveBeenCalledTimes(2));
  });

  it("lehnt manipulierte Platz-, Fremdbuchungs- und Statusangaben vor der Aktion ab", async () => {
    const invalid = await qrCheckInAction(request(firstId, "not-a-uuid"));
    expect(invalid.success).toBe(false);
    expect(mocks.getWorkspace).not.toHaveBeenCalled();
    for (const [bookingId, requestedSpaceId] of [
      [firstId, otherSpaceId],
      ["b0000000-0000-4000-8000-000000000005", spaceId],
      ["b0000000-0000-4000-8000-000000000006", spaceId],
    ]) {
      expect((await qrCheckInAction(request(bookingId, requestedSpaceId))).success).toBe(false);
    }
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("verwendet für eine gültige Auswahl die bestehende workspaceAction und übernimmt deren Ergebnis", async () => {
    const result = { action: "checkIn", success: true, data: { id: firstId } } as const;
    mocks.action.mockResolvedValue(result);
    expect(await qrCheckInAction(request(firstId))).toEqual(result);
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(Object.fromEntries(sent)).toEqual({ action: "checkIn", bookingId: firstId, spaceId });
  });

  it("reicht die Platzbindung bei QR-Anfragen durch und erhält den bisherigen Web-Check-in", () => {
    const qr = request(firstId);
    qr.set("action", "checkIn");
    expect(parseAction(qr)).toMatchObject({ action: "checkIn", payload: { bookingId: firstId, spaceId } });
    const web = new FormData();
    web.set("action", "checkIn");
    web.set("bookingId", firstId);
    expect(parseAction(web)).toMatchObject({ action: "checkIn", payload: { bookingId: firstId } });
  });

  it("leitet abgelaufene Sitzungen weiter und meldet Ladefehler statt eines Erfolgs", async () => {
    mocks.getWorkspace.mockRejectedValueOnce(mocks.redirect);
    await expect(qrCheckInAction(request(firstId))).rejects.toBe(mocks.redirect);
    mocks.getWorkspace.mockRejectedValueOnce(new Error("offline"));
    expect(await qrCheckInAction(request(firstId))).toMatchObject({ success: false, error: expect.stringContaining("nicht bestätigt") });
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("zeigt für einen fremden oder unbekannten Platz keine Buchungsdaten und weist ungültige URLs ab", async () => {
    render(<QrCheckIn data={data} spaceId={otherSpaceId} now={now} />);
    expect(screen.getByRole("alert")).toHaveTextContent("nicht gefunden oder");
    expect(screen.queryByRole("button", { name: /einchecken/ })).not.toBeInTheDocument();
    await expect(QrCheckInPage({ params: Promise.resolve({ spaceId: "ungueltig" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.getWorkspace).not.toHaveBeenCalled();
  });

  it("erzeugt lokal einen druckbaren QR mit ausschließlich der Platz-URL", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<SpaceQrCode spaceId={spaceId} spaceName="Fensterplatz" floorName="EG" locationName="Berlin" open onOpen={vi.fn()} onClose={vi.fn()} />);
    const expected = `${window.location.origin}/check-in/${spaceId}`;
    const link = screen.getByRole("link", { name: expected });
    const url = new URL(link.getAttribute("href")!);
    expect(url.pathname).toBe(`/check-in/${spaceId}`);
    expect(url.search).toBe("");
    expect(url.hash).toBe("");
    expect(url.username).toBe("");
    expect(url.password).toBe("");
    expect(screen.getByTitle("QR-Code für Fensterplatz").closest("svg")?.querySelectorAll("path").length).toBeGreaterThan(0);
    expect(document.body.querySelector(".workspace-space-qr-print svg")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "QR-Code drucken" }));
    expect(print).toHaveBeenCalledOnce();
  });

  it("verhindert in Produktion einen QR-Code für eine unsichere HTTP-Adresse", () => {
    vi.stubEnv("NODE_ENV", "production");
    render(<SpaceQrCode spaceId={spaceId} spaceName="Fensterplatz" open onOpen={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("HTTPS");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(document.body.querySelector(".workspace-space-qr-print")).toBeNull();
  });
});
