import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FloorplanEditor } from "@/components/floorplan/floorplan-editor";
import type { Floor, FloorGeometryVersion, WorkspaceData } from "@/lib/workspace/types";

const mocks = vi.hoisted(() => ({ action: vi.fn(), list: vi.fn(), detail: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/workspace/actions", () => ({
  workspaceAction: mocks.action,
  getFloorGeometryVersions: mocks.list,
  getFloorGeometryVersion: mocks.detail,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

const floorId = "30000000-0000-4000-8000-000000000001";
const secondFloorId = "30000000-0000-4000-8000-000000000002";
const wallId = "11111111-1111-4111-8111-111111111111";
const openingId = "22222222-2222-4222-8222-222222222222";
const timestamp = "2026-11-27T13:00:00.000Z";
const wall = { id: wallId, x1: 0, y1: 0, x2: 10, y2: 0, thicknessM: 0.15, heightM: null };
const opening = { id: openingId, wallId, kind: "door" as const, offsetM: 1, widthM: 0.8, heightM: 2, sillHeightM: 0 };
const floor: Floor = {
  id: floorId, locationId: "location", name: "EG", sortOrder: 0, scaleMPerUnit: 1,
  floorHeightM: 3, elevationM: 0, geometryVersion: 9, walls: [wall], openings: [],
};
const workspace: WorkspaceData = {
  currentUser: { id: "user", email: "test@example.invalid", displayName: "Admin" },
  membership: { id: "member", userId: "user", role: "admin", active: true },
  organization: { id: "org", slug: "org", name: "Test", defaultTimezone: "Europe/Berlin" },
  locations: [{ id: "location", name: "Büro", address: "", timezone: "Europe/Berlin" }],
  floors: [floor], zones: [], spaces: [], bookings: [], blackouts: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};
const historical = (changes: Partial<FloorGeometryVersion> = {}): FloorGeometryVersion => ({
  version: 4, savedAt: timestamp, walls: [{ ...wall, thicknessM: 0.4 }], openings: [opening],
  current: { geometryVersion: 9, scaleMPerUnit: 1, floorHeightM: 3 },
  ...changes,
});
const summary = (version: number) => ({ version, savedAt: timestamp });

beforeEach(() => {
  vi.restoreAllMocks();
  mocks.action.mockReset().mockResolvedValue({ action: "saveGeometry", success: true });
  mocks.list.mockReset().mockResolvedValue({ success: true, page: { versions: [summary(7), summary(4), summary(1)], nextCursor: null } });
  mocks.detail.mockReset().mockResolvedValue({ success: true, version: historical() });
  mocks.refresh.mockReset();
});

function openHistory() {
  fireEvent.click(screen.getByText("Geometrie-Versionshistorie"));
}
async function loadVersions() {
  openHistory();
  fireEvent.click(screen.getByRole("button", { name: "Versionen laden" }));
  await screen.findByRole("button", { name: "Version 4 ansehen" });
}
async function previewVersion() {
  await loadVersions();
  fireEvent.click(screen.getByRole("button", { name: "Version 4 ansehen" }));
  await screen.findByRole("img", { name: "Vorschau der Geometrieversion 4" });
}
function acknowledge() {
  fireEvent.click(screen.getByRole("checkbox", { name: /Ich habe die Geometrie mit dem aktuellen Maßstab/ }));
}
function restore() {
  fireEvent.click(screen.getByRole("button", { name: "Version 4 als lokalen Entwurf wiederherstellen" }));
}
function updateThickness(value: string) {
  fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
  fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Wand übernehmen" }));
}

describe("saved floor geometry history", () => {
  it("loads real, nonconsecutive version numbers in pages and explains the missing historical context", async () => {
    mocks.list.mockResolvedValueOnce({ success: true, page: { versions: [summary(9), summary(7)], nextCursor: 7 } })
      .mockResolvedValueOnce({ success: true, page: { versions: [summary(2)], nextCursor: null } });
    render(<FloorplanEditor workspace={workspace} />);
    openHistory();
    expect(screen.getByText(/Der ursprüngliche Maßstab und die ursprüngliche Höhe sind nicht rekonstruierbar/)).toBeInTheDocument();
    expect(screen.getByText(/Versionsnummern können Lücken haben/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Versionen laden" }));
    await screen.findByRole("button", { name: "Version 7 ansehen" });
    expect(screen.queryByRole("button", { name: "Version 8 ansehen" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Weitere Versionen laden" }));
    await screen.findByRole("button", { name: "Version 2 ansehen" });
    expect(mocks.list.mock.calls).toEqual([[floorId, null], [floorId, 7]]);
    expect(screen.queryByRole("button", { name: "Weitere Versionen laden" })).not.toBeInTheDocument();
  });

  it("previews and explicitly restores locally, supports undo/redo, and saves against the current revision", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    await previewVersion();
    expect(screen.getByText(/1 Wand · 1 Öffnung/)).toBeInTheDocument();
    expect(screen.getByText(/Die damaligen Werte sind unbekannt/)).toBeInTheDocument();
    const restoreButton = screen.getByRole("button", { name: "Version 4 als lokalen Entwurf wiederherstellen" });
    expect(restoreButton).toBeDisabled();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.15);
    expect(mocks.action).not.toHaveBeenCalled();
    acknowledge();
    restore();
    await waitFor(() => expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4));
    expect(mocks.detail.mock.calls).toEqual([[floorId, 4], [floorId, 4]]);
    expect(screen.getByText(/Noch nicht in der Datenbank gespeichert/)).toBeInTheDocument();
    expect(screen.getByText(/Version 9 · Ungespeicherte Geometrie/)).toBeInTheDocument();
    expect(mocks.action).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.15);
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
    fireEvent.click(screen.getByRole("button", { name: "Geometrie speichern" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const data: FormData = mocks.action.mock.calls[0][0];
    expect(data.get("geometryVersion")).toBe("9");
    expect(JSON.parse(String(data.get("walls")))[0].thicknessM).toBe(0.4);
    expect(JSON.parse(String(data.get("openings")))).toEqual([opening]);
    await waitFor(() => expect(screen.getByText(/Version 10 · Geometrie gespeichert/)).toBeInTheDocument());
  });

  it("keeps unsubmitted wall and opening inputs on cancel and preserves unrelated floor inputs on consent", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    fireEvent.change(screen.getByLabelText("Breite (m)"), { target: { value: "0.7" } });
    fireEvent.change(screen.getByLabelText("Stockwerkname"), { target: { value: "Unfertiger Name" } });
    await previewVersion();
    acknowledge();
    restore();
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(confirm.mock.calls[0][0]).toContain("Nicht übernommene Wand- oder Öffnungseingaben");
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.7);
    expect(screen.getByLabelText("Stockwerkname")).toHaveValue("Unfertiger Name");
    confirm.mockReturnValue(true);
    restore();
    await waitFor(() => expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4));
    expect(screen.getByLabelText("Stockwerkname")).toHaveValue("Unfertiger Name");
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("keeps wall and opening inputs when restoration leaves the selected wall unchanged", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    mocks.detail.mockResolvedValue({ success: true, version: historical({ walls: [wall] }) });
    render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    fireEvent.change(screen.getByLabelText("Breite (m)"), { target: { value: "0.7" } });
    await previewVersion();
    acknowledge();
    restore();
    await waitFor(() => expect(screen.getByText(/Noch nicht in der Datenbank gespeichert/)).toBeInTheDocument());
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.7);
    expect(screen.getByText(/Tür · 1 m · 0.8 × 2 m/)).toBeInTheDocument();
  });

  it("asks before discarding a redo branch, keeping it on cancellation", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    await previewVersion();
    acknowledge();
    restore();
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(confirm.mock.calls[0][0]).toContain("Wiederholen-Schritte");
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    confirm.mockReturnValue(true);
    restore();
    await waitFor(() => expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4));
    expect(screen.getByRole("button", { name: "Wiederholen" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.15);
  });

  it("preserves unrelated unfinished space inputs and an import proposal", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "Platz/Raum numerisch anlegen" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Entwurf Platz" } });
    fireEvent.click(screen.getByText("Geometrie importieren/exportieren"));
    const file = new File(["{}"], "entwurf.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify({ version: 1, walls: [], openings: [] }) });
    fireEvent.change(screen.getByLabelText("JSON-Datei als Vorschlag lesen"), { target: { files: [file] } });
    await screen.findByText(/Vorschlag aus „entwurf.json“/);
    await previewVersion();
    acknowledge();
    restore();
    await waitFor(() => expect(screen.getByText(/Noch nicht in der Datenbank gespeichert/)).toBeInTheDocument());
    expect(screen.getByLabelText("Name")).toHaveValue("Entwurf Platz");
    expect(screen.getByText(/Vorschlag aus „entwurf.json“/)).toBeInTheDocument();
  });

  it.each([
    ["wall length at the current scale", { scaleMPerUnit: 0.1, floorHeightM: 3 },
      { walls: [{ ...wall, thicknessM: 0.4 }], openings: [opening] }],
    ["default wall height at the current floor height", { scaleMPerUnit: 1, floorHeightM: 1.5 },
      { walls: [{ ...wall, thicknessM: 0.4 }], openings: [opening] }],
    ["unsupported saved fields", { scaleMPerUnit: 1, floorHeightM: 3 },
      { walls: [{ ...wall, futureData: "must not be discarded" }], openings: [] }],
    ["case-insensitively duplicate identifiers", { scaleMPerUnit: 1, floorHeightM: 3 },
      { walls: [{ ...wall, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }, { ...wall, id: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" }], openings: [] }],
  ])("rejects historical geometry with invalid %s without replacing the draft", async (_case, current, geometry) => {
    const activeFloor = { ...floor, ...current };
    mocks.detail.mockResolvedValueOnce({
      success: true,
      version: historical({ ...geometry, current: { geometryVersion: 9, ...current } }),
    });
    render(<FloorplanEditor workspace={{ ...workspace, floors: [activeFloor] }} />);
    updateThickness("0.3");
    await loadVersions();
    fireEvent.click(screen.getByRole("button", { name: "Version 4 ansehen" }));
    await screen.findByText(/Version 4 ist für den aktuellen Editor, Maßstab oder die aktuelle Höhe ungeeignet/);
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /als lokalen Entwurf wiederherstellen/ })).not.toBeInTheDocument();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("explains the existing editor limit for openings over 20 m on walls without an explicit height", async () => {
    const activeFloor = { ...floor, floorHeightM: 30 };
    mocks.detail.mockResolvedValue({
      success: true,
      version: historical({
        walls: [wall], openings: [{ ...opening, heightM: 22 }],
        current: { geometryVersion: 9, scaleMPerUnit: 1, floorHeightM: 30 },
      }),
    });
    render(<FloorplanEditor workspace={{ ...workspace, floors: [activeFloor] }} />);
    await loadVersions();
    fireEvent.click(screen.getByRole("button", { name: "Version 4 ansehen" }));
    await screen.findByText(/Editor unterstützt keine Öffnungen über 20 m/);
    expect(screen.queryByRole("button", { name: /als lokalen Entwurf wiederherstellen/ })).not.toBeInTheDocument();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("shows the actual checked values and a refresh path when invalid history meets newer floor data", async () => {
    mocks.detail.mockResolvedValue({
      success: true,
      version: historical({ current: { geometryVersion: 10, scaleMPerUnit: 0.1, floorHeightM: 2 } }),
    });
    render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    await loadVersions();
    fireEvent.click(screen.getByRole("button", { name: "Version 4 ansehen" }));
    await screen.findByText(/Geprüft mit 0.1 m\/Einheit und 2 m Stockwerkhöhe/);
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    fireEvent.click(screen.getByRole("button", { name: "Arbeitsbereich aktualisieren" }));
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /als lokalen Entwurf wiederherstellen/ })).not.toBeInTheDocument();
  });

  it("blocks restoration if the server floor changed and retains an unsubmitted draft during refresh", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    mocks.detail.mockResolvedValue({ success: true, version: historical({ current: { geometryVersion: 10, scaleMPerUnit: 2, floorHeightM: 4 } }) });
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    await previewVersion();
    expect(screen.getByText(/Das angezeigte Stockwerk stimmt nicht mehr/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Version 4 als lokalen Entwurf wiederherstellen" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Arbeitsbereich aktualisieren" }));
    expect(mocks.refresh).toHaveBeenCalledOnce();
    rerender(<FloorplanEditor workspace={{ ...workspace, floors: [{ ...floor, geometryVersion: 10, scaleMPerUnit: 2, floorHeightM: 4 }] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Aktualisierung übernehmen" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
  });

  it("uses the preview's current scale for bounds even when the editor floor is stale", async () => {
    mocks.detail.mockResolvedValue({
      success: true,
      version: historical({ walls: [wall], openings: [], current: { geometryVersion: 10, scaleMPerUnit: 0.01, floorHeightM: 3 } }),
    });
    render(<FloorplanEditor workspace={workspace} />);
    await previewVersion();
    const svg = screen.getByRole("img", { name: "Vorschau der Geometrieversion 4" });
    const [x, y] = svg.getAttribute("viewBox")!.split(" ").map(Number);
    expect(x).toBeLessThan(-20);
    expect(y).toBeLessThan(-20);
    expect(screen.getByRole("button", { name: "Version 4 als lokalen Entwurf wiederherstellen" })).toBeDisabled();
  });

  it("rechecks the latest server context immediately before restoring", async () => {
    mocks.detail.mockResolvedValueOnce({ success: true, version: historical() })
      .mockResolvedValueOnce({ success: true, version: historical({ current: { geometryVersion: 10, scaleMPerUnit: 0.5, floorHeightM: 3 } }) });
    render(<FloorplanEditor workspace={workspace} />);
    await previewVersion();
    acknowledge();
    restore();
    await screen.findByText(/Das Stockwerk wurde inzwischen geändert/);
    expect(screen.getByRole("button", { name: "Version 4 als lokalen Entwurf wiederherstellen" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("requires another review if the saved version changes after its preview", async () => {
    mocks.detail.mockResolvedValueOnce({ success: true, version: historical() })
      .mockResolvedValueOnce({ success: true, version: historical({ walls: [{ ...wall, thicknessM: 0.5 }] }) });
    render(<FloorplanEditor workspace={workspace} />);
    await previewVersion();
    acknowledge();
    restore();
    await screen.findByText(/gespeicherte Version hat sich seit der Vorschau geändert/);
    expect(screen.getByRole("checkbox", { name: /Ich habe die Geometrie/ })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Version 4 als lokalen Entwurf wiederherstellen" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("preserves a restored draft on a save conflict and a subsequent remote refresh", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    mocks.action.mockResolvedValueOnce({ action: "saveGeometry", success: false, error: "Konflikt beim Speichern." });
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    await previewVersion();
    acknowledge();
    restore();
    await waitFor(() => expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4));
    fireEvent.click(screen.getByRole("button", { name: "Geometrie speichern" }));
    await screen.findByText("Konflikt beim Speichern.");
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
    expect(screen.getByText(/Version 9 · Ungespeicherte Geometrie/)).toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
    rerender(<FloorplanEditor workspace={{ ...workspace, floors: [{ ...floor, geometryVersion: 10, walls: [{ ...wall, thicknessM: 0.6 }] }] }} />);
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Aktualisierung übernehmen" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
  });

  it("protects the review acknowledgement when changing floors", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const other = { ...floor, id: secondFloorId, name: "OG" };
    render(<FloorplanEditor workspace={{ ...workspace, floors: [floor, other] }} />);
    await previewVersion();
    acknowledge();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    fireEvent.change(screen.getByLabelText("Stockwerk"), { target: { value: secondFloorId } });
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Stockwerk")).toHaveValue(floorId);
    expect(screen.getByRole("checkbox", { name: /Ich habe die Geometrie/ })).toBeChecked();
  });

  it("does not mistake failed reads for empty history and preserves the previous preview on invalid data", async () => {
    mocks.list.mockResolvedValueOnce({ success: false, error: "Lesen fehlgeschlagen." })
      .mockResolvedValueOnce({ success: true, page: { versions: [summary(4), summary(1)], nextCursor: null } });
    mocks.detail.mockResolvedValueOnce({ success: true, version: historical() })
      .mockResolvedValueOnce({ success: true, version: historical({ version: 1, walls: null }) });
    render(<FloorplanEditor workspace={workspace} />);
    openHistory();
    fireEvent.click(screen.getByRole("button", { name: "Versionen laden" }));
    await screen.findByText("Lesen fehlgeschlagen.");
    expect(screen.queryByText(/keine Geometrieversionen gespeichert/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Versionen laden" }));
    await screen.findByRole("button", { name: "Version 4 ansehen" });
    fireEvent.click(screen.getByRole("button", { name: "Version 4 ansehen" }));
    await screen.findByRole("img", { name: "Vorschau der Geometrieversion 4" });
    acknowledge();
    fireEvent.click(screen.getByRole("button", { name: "Version 1 ansehen" }));
    await screen.findByText(/Version 1 ist für den aktuellen Editor/);
    expect(screen.getByRole("img", { name: "Vorschau der Geometrieversion 4" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Ich habe die Geometrie/ })).toBeChecked();
  });

  it("freezes floor selection during a read and loads the newly selected floor separately", async () => {
    let resolve!: (value: unknown) => void;
    mocks.list.mockReturnValueOnce(new Promise(r => { resolve = r; }))
      .mockResolvedValueOnce({ success: true, page: { versions: [], nextCursor: null } });
    const other = { ...floor, id: secondFloorId, name: "OG" };
    render(<FloorplanEditor workspace={{ ...workspace, floors: [floor, other] }} />);
    openHistory();
    fireEvent.click(screen.getByRole("button", { name: "Versionen laden" }));
    expect(screen.getByLabelText("Stockwerk")).toBeDisabled();
    resolve({ success: true, page: { versions: [summary(4)], nextCursor: null } });
    await screen.findByRole("button", { name: "Version 4 ansehen" });
    await waitFor(() => expect(screen.getByLabelText("Stockwerk")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Stockwerk"), { target: { value: secondFloorId } });
    openHistory();
    fireEvent.click(screen.getByRole("button", { name: "Versionen laden" }));
    await screen.findByText(/Für dieses Stockwerk sind keine Geometrieversionen gespeichert/);
    expect(mocks.list.mock.calls).toEqual([[floorId, null], [secondFloorId, null]]);
  });

  it("does not offer history controls to non-admins", () => {
    render(<FloorplanEditor workspace={{ ...workspace, membership: { ...workspace.membership, role: "employee" } }} />);
    expect(screen.queryByText("Geometrie-Versionshistorie")).not.toBeInTheDocument();
  });
});
