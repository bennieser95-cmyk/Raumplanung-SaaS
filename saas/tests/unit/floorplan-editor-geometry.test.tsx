import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FloorplanEditor } from "@/components/floorplan/floorplan-editor";
import type { WorkspaceData } from "@/lib/workspace/types";

const mocks = vi.hoisted(() => ({ action: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: mocks.action }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
const wallId = "11111111-1111-4111-8111-111111111111";
const workspace: WorkspaceData = {
  currentUser: { id: "user", email: "test@example.invalid", displayName: "Admin" },
  membership: { id: "member", userId: "user", role: "admin", active: true },
  organization: { id: "org", slug: "org", name: "Test", defaultTimezone: "Europe/Berlin" },
  locations: [{ id: "location", name: "Büro", address: "", timezone: "Europe/Berlin" }],
  floors: [{
    id: "floor", locationId: "location", name: "EG", sortOrder: 0, scaleMPerUnit: 1,
    floorHeightM: 3, elevationM: 0, geometryVersion: 7,
    walls: [{ id: wallId, x1: 0, y1: 0, x2: 10, y2: 0, thicknessM: 0.15, heightM: 3 }],
    openings: [],
  }],
  zones: [], spaces: [], bookings: [], blackouts: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};
function updateThickness(value: string) {
  fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
  fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Wand übernehmen" }));
}
beforeEach(() => {
  mocks.action.mockReset(); mocks.refresh.mockReset(); vi.restoreAllMocks();
  mocks.action.mockResolvedValue({ action: "saveGeometry", success: true });
});

describe("editor geometry persistence", () => {
  function refreshedFloor(changes: Partial<WorkspaceData["floors"][number]>): WorkspaceData {
    return { ...workspace, floors: [{ ...workspace.floors[0], ...changes }] };
  }
  it("adopts a remote revision when there is no draft", () => {
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    rerender(<FloorplanEditor workspace={refreshedFloor({ geometryVersion: 8, walls: [{ ...workspace.floors[0].walls[0], thicknessM: 0.4 }] })} />);
    expect(screen.getByText(/Version 8/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("adopts a remote scale and height without a draft", () => {
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    rerender(<FloorplanEditor workspace={refreshedFloor({ scaleMPerUnit: 2, floorHeightM: 4 })} />);
    expect(screen.getByText(/Maßstab 2 m\/Einheit/)).toBeInTheDocument();
    expect(screen.getByLabelText("Stockwerkhöhe (m)")).toHaveValue(4);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("preserves geometry and undo history on refresh and requires confirmation to discard", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    updateThickness("0.35");
    const remote = refreshedFloor({ geometryVersion: 8, walls: [{ ...workspace.floors[0].walls[0], thicknessM: 0.5 }] });
    rerender(<FloorplanEditor workspace={remote} />);
    expect(screen.getByRole("alert")).toHaveTextContent("lokalen Eingaben bleiben erhalten");
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Geometrie-JSON herunterladen" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    fireEvent.click(screen.getByRole("button", { name: "Aktualisierung übernehmen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Aktualisierung übernehmen" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(/Version 8/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.5);
    expect(screen.getByRole("button", { name: "Rückgängig" })).toBeDisabled();
  });
  it("preserves uncommitted form values when scale or height changes", () => {
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    rerender(<FloorplanEditor workspace={refreshedFloor({ scaleMPerUnit: 2, floorHeightM: 4 })} />);
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByText(/Maßstab 1 m\/Einheit/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
  it("preserves an undone draft for redo during a remote refresh", () => {
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    rerender(<FloorplanEditor workspace={refreshedFloor({ geometryVersion: 8 })} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
  });
  it("preserves a new space form while the floor changes", () => {
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "Platz/Raum numerisch anlegen" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Mein Platz" } });
    rerender(<FloorplanEditor workspace={refreshedFloor({ scaleMPerUnit: 2 })} />);
    expect(screen.getByLabelText("Name")).toHaveValue("Mein Platz");
    expect(screen.getByRole("button", { name: "Platz/Raum separat speichern" })).toBeDisabled();
  });
  it("preserves a separately edited floor form on a geometry refresh", () => {
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    const input = screen.getByLabelText("Stockwerkname");
    fireEvent.change(input, { target: { value: "Mein Entwurf" } });
    rerender(<FloorplanEditor workspace={refreshedFloor({ geometryVersion: 8 })} />);
    expect(input).toHaveValue("Mein Entwurf");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const details = input.closest("details")!;
    details.open = true;
    expect(screen.getByRole("button", { name: "Stockwerk separat speichern" })).toBeDisabled();
  });
  it.each([
    ["changed", "failed"],
    ["removed", "failed"],
    ["changed", "rejected"],
    ["removed", "rejected"],
  ])("keeps a %s floor frozen during a save and releases it after a %s response", async (floorChange, outcome) => {
    let resolve!: (value: { action: string; success: boolean }) => void;
    let reject!: (error: Error) => void;
    mocks.action.mockReturnValue(new Promise((res, rej) => { resolve = res; reject = rej; }));
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Geometrie speichern" }));
    const remote = floorChange === "changed" ? refreshedFloor({ geometryVersion: 8 }) : { ...workspace, floors: [] };
    rerender(<FloorplanEditor workspace={remote} />);
    expect(screen.getByRole("button", { name: "Aktualisierung übernehmen" })).toBeDisabled();
    expect(screen.getByLabelText("Stockwerk")).toBeDisabled();
    await act(async () => {
      if (outcome === "failed") resolve({ action: "saveGeometry", success: false });
      else reject(new Error("offline"));
    });
    expect(screen.getByRole("button", { name: "Aktualisierung übernehmen" })).toBeEnabled();
    expect(screen.getByLabelText("Stockwerk")).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent(outcome === "failed" ? "Speichern fehlgeschlagen" : "Verbindung fehlgeschlagen");
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
  });
  it("retains a draft if its floor disappears and lets the user discard it", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    rerender(<FloorplanEditor workspace={{ ...workspace, floors: [] }} />);
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aktualisierung übernehmen" }));
    expect(screen.getByText(/Bitte zuerst/)).toBeInTheDocument();
  });
  it("does not roll back a successful save while waiting for refreshed data", async () => {
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Geometrie speichern" }));
    await waitFor(() => expect(screen.getByText(/Version 8/)).toBeInTheDocument());
    rerender(<FloorplanEditor workspace={{ ...workspace }} />);
    expect(screen.getByText(/Version 8/)).toBeInTheDocument();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    rerender(<FloorplanEditor workspace={refreshedFloor({ geometryVersion: 8, walls: [{ ...workspace.floors[0].walls[0], thicknessM: 0.3 }] })} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
  });
  it("supports undo/redo of edits and submits the actual revision and geometry", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const save = screen.getByRole("button", { name: "Geometrie speichern" });
    expect(save).toBeDisabled();
    updateThickness("0.3");
    expect(save).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    fireEvent.click(save);
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const form: FormData = mocks.action.mock.calls[0][0];
    expect(form.get("action")).toBe("saveGeometry");
    expect(form.get("geometryVersion")).toBe("7");
    expect(form.get("floorId")).toBe("floor");
    expect(JSON.parse(String(form.get("walls")))[0].thicknessM).toBe(0.3);
    await waitFor(() => expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled());
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("Geometrie in der Datenbank gespeichert.");
  });
  it("preserves the redo branch and the new wall draft when a replacement edit is cancelled", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.4" } });
    fireEvent.click(screen.getByRole("button", { name: "Wand übernehmen" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toContain("Wiederholen-Schritte");
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
    expect(screen.getByRole("button", { name: "Wiederholen" })).toBeEnabled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.4" } });
    fireEvent.click(screen.getByRole("button", { name: "Wand übernehmen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
    expect(screen.getByRole("button", { name: "Wiederholen" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.15);
  });
  it("does not clear selection drafts when creating a wall is cancelled at the redo warning", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    fireEvent.change(screen.getByLabelText("Breite (m)"), { target: { value: "0.7" } });
    fireEvent.click(screen.getByRole("button", { name: "Wand numerisch anlegen" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toContain("Wiederholen-Schritte");
    expect(screen.getByLabelText("Wand auswählen")).toHaveValue(wallId);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.7);
    expect(screen.getByRole("button", { name: "Wiederholen" })).toBeEnabled();
  });
  it("retains the first drawing point when replacing a redo branch is cancelled", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const points = [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 1 }];
    vi.stubGlobal("DOMPoint", class { matrixTransform() { return points.shift(); } });
    try {
      render(<FloorplanEditor workspace={workspace} />);
      updateThickness("0.3");
      fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
      fireEvent.click(screen.getByRole("button", { name: "Wand: zwei Punkte" }));
      const canvas = screen.getByRole("group", { name: "Interaktiver zweidimensionaler Grundriss" });
      Object.defineProperty(canvas, "setPointerCapture", { value: vi.fn() });
      Object.defineProperty(canvas, "getScreenCTM", { value: () => ({ inverse: () => ({}) }) });
      const point = () => { fireEvent.pointerDown(canvas); fireEvent.pointerUp(canvas); };
      point();
      expect(screen.getByText(/Startpunkt \(1, 1\)/)).toBeInTheDocument();
      point();
      expect(confirm.mock.calls[0][0]).toContain("Wiederholen-Schritte");
      expect(screen.getByText(/Startpunkt \(1, 1\)/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Wiederholen" })).toBeEnabled();
      confirm.mockReturnValue(true);
      point();
      expect(screen.queryByText(/Startpunkt \(1, 1\)/)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Wiederholen" })).toBeDisabled();
      expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(3);
    } finally { vi.unstubAllGlobals(); }
  });
  it("preserves a wall's first point when reselecting its tool or cancelling a tool change", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const points = [{ x: 1, y: 1 }, { x: 4, y: 1 }];
    vi.stubGlobal("DOMPoint", class { matrixTransform() { return points.shift(); } });
    try {
      render(<FloorplanEditor workspace={workspace} />);
      const wallTool = screen.getByRole("button", { name: "Wand: zwei Punkte" });
      const selectTool = screen.getByRole("button", { name: "Auswählen" });
      fireEvent.click(wallTool);
      const canvas = screen.getByRole("group", { name: "Interaktiver zweidimensionaler Grundriss" });
      Object.defineProperty(canvas, "setPointerCapture", { value: vi.fn() });
      Object.defineProperty(canvas, "getScreenCTM", { value: () => ({ inverse: () => ({}) }) });
      const point = () => { fireEvent.pointerDown(canvas); fireEvent.pointerUp(canvas); };
      point();
      fireEvent.click(wallTool);
      expect(confirm).not.toHaveBeenCalled();
      expect(screen.getByText(/Startpunkt \(1, 1\)/)).toBeInTheDocument();
      fireEvent.click(selectTool);
      expect(confirm).toHaveBeenCalledOnce();
      expect(wallTool).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText(/Startpunkt \(1, 1\)/)).toBeInTheDocument();
      point();
      expect(screen.queryByText(/Startpunkt \(1, 1\)/)).not.toBeInTheDocument();
      expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(3);
    } finally { vi.unstubAllGlobals(); }
  });
  it("discards the first point only after confirming a tool change", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.stubGlobal("DOMPoint", class { matrixTransform() { return { x: 1, y: 1 }; } });
    try {
      render(<FloorplanEditor workspace={workspace} />);
      fireEvent.click(screen.getByRole("button", { name: "Wand: zwei Punkte" }));
      const canvas = screen.getByRole("group", { name: "Interaktiver zweidimensionaler Grundriss" });
      Object.defineProperty(canvas, "setPointerCapture", { value: vi.fn() });
      Object.defineProperty(canvas, "getScreenCTM", { value: () => ({ inverse: () => ({}) }) });
      fireEvent.pointerDown(canvas); fireEvent.pointerUp(canvas);
      const spaceTool = screen.getByRole("button", { name: "Platz/Raum: Position" });
      fireEvent.click(spaceTool);
      expect(confirm).toHaveBeenCalledOnce();
      expect(spaceTool).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText(/Startpunkt \(1, 1\)/)).not.toBeInTheDocument();
      expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(2);
    } finally { vi.unstubAllGlobals(); }
  });
  it("preserves wall and opening form drafts until an undo or redo is confirmed", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    fireEvent.change(screen.getByLabelText("Breite (m)"), { target: { value: "0.7" } });

    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.7);

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.15);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.9);

    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.4" } });
    confirm.mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    expect(confirm).toHaveBeenCalledTimes(4);
  });
  it("keeps an unrelated wall draft when undo changes a different wall", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const otherId = "22222222-2222-4222-8222-222222222222";
    const secondWall = { ...workspace.floors[0].walls[0], id: otherId, y1: 5, y2: 5 };
    const twoWalls = { ...workspace, floors: [{ ...workspace.floors[0], walls: [...workspace.floors[0].walls, secondWall] }] };
    render(<FloorplanEditor workspace={twoWalls} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: otherId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.3" } });
    fireEvent.click(screen.getByRole("button", { name: "Wand übernehmen" }));
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.4" } });
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
    expect(screen.getByRole("button", { name: "Wiederholen" })).toBeEnabled();
  });
  it("requires confirmation before deleting a wall with unsubmitted form edits", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    fireEvent.change(screen.getByLabelText("Breite (m)"), { target: { value: "0.7" } });
    fireEvent.click(screen.getByRole("button", { name: "Wand löschen" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.7);

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Wand löschen" }));
    expect(screen.queryByLabelText("Stärke (m)")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.9);
  });
  it("does not carry a discarded opening draft to another wall", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const otherId = "22222222-2222-4222-8222-222222222222";
    const secondWall = { ...workspace.floors[0].walls[0], id: otherId, y1: 5, y2: 5 };
    const twoWalls = { ...workspace, floors: [{ ...workspace.floors[0], walls: [...workspace.floors[0].walls, secondWall] }] };
    render(<FloorplanEditor workspace={twoWalls} />);
    const select = screen.getByLabelText("Wand auswählen");
    fireEvent.change(select, { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Breite (m)"), { target: { value: "0.7" } });
    fireEvent.change(select, { target: { value: otherId } });
    expect(select).toHaveValue(wallId);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.7);
    confirm.mockReturnValue(true);
    fireEvent.change(select, { target: { value: otherId } });
    expect(select).toHaveValue(otherId);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.9);
  });
  it("clears a discarded new-space form even when choosing the same point again", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    const create = screen.getByRole("button", { name: "Platz/Raum numerisch anlegen" });
    fireEvent.click(create);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Mein Entwurf" } });
    fireEvent.click(create);
    expect(screen.getByLabelText("Name")).toHaveValue("Mein Entwurf");
    confirm.mockReturnValue(true);
    fireEvent.click(create);
    expect(screen.getByLabelText("Name")).toHaveValue("");
  });
  it("keeps edits after a rejected stale revision and never claims success", async () => {
    mocks.action.mockResolvedValue({ action: "saveGeometry", success: false, error: "Geometrie wurde zwischenzeitlich geändert." });
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.25");
    fireEvent.click(screen.getByRole("button", { name: "Geometrie speichern" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("zwischenzeitlich"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeEnabled());
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.25);
  });
  it("reports network failure and retains the unsaved draft", async () => {
    mocks.action.mockRejectedValue(new Error("offline"));
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.2");
    fireEvent.click(screen.getByRole("button", { name: "Geometrie speichern" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("nicht bestätigt"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeEnabled());
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("does not submit invalid wall dimensions", () => {
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("-1");
    expect(screen.getByRole("status")).toHaveTextContent("Stärke");
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });
  it("requires explicit import confirmation and leaves database saving separate", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const input = screen.getByLabelText("JSON-Datei als Vorschlag lesen");
    const file = new File(["{}"], "floor.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify({ version: 1, walls: [], openings: [] }) });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Noch nichts übernommen"));
    expect(mocks.action).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    const details = input.closest("details")!;
    details.open = true;
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeEnabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });
  it.each([
    ["JSON", "floor.json", JSON.stringify({ version: 1, walls: [], openings: [] })],
    ["SVG", "floor.svg", '<svg viewBox="0 0 20 20"><line x1="0" y1="0" x2="10" y2="0"/></svg>'],
    ["DXF", "floor.dxf", ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "10", "0", "20", "0", "11", "10", "21", "0", "0", "ENDSEC", "0", "EOF"].join("\n")],
  ])("warns before discarding redo when accepting a %s proposal", async (format, name, text) => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    updateThickness("0.3");
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    fireEvent.change(screen.getByLabelText("Stockwerkname"), { target: { value: "Entwurf" } });
    const input = screen.getByLabelText(format === "JSON" ? "JSON-Datei als Vorschlag lesen" : `${format}-Datei als Wandvorschlag lesen`);
    input.closest("details")!.open = true;
    const file = new File([text], name);
    Object.defineProperty(file, "text", { value: async () => text });
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByText(`Vorschlag aus „${name}“:`, { exact: false });
    if (format !== "JSON") fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));

    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toContain("Wiederholen-Schritte werden verworfen");
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.15);
    expect(screen.getByLabelText("Stockwerkname")).toHaveValue("Entwurf");
    expect(screen.getByText(`Vorschlag aus „${name}“:`, { exact: false })).toBeInTheDocument();
    if (format !== "JSON") expect(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ })).toBeChecked();
    expect(mocks.action).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Wiederholen" }));
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.3);
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    fireEvent.change(screen.getByLabelText("Breite (m)"), { target: { value: "0.7" } });
    confirm.mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));
    expect(confirm.mock.lastCall?.[0]).toContain("Wiederholen-Schritte werden verworfen");
    expect(confirm.mock.lastCall?.[0]).toContain("Nicht übernommene Wand- oder Öffnungseingaben");
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.7);
    expect(screen.getByText(`Vorschlag aus „${name}“:`, { exact: false })).toBeInTheDocument();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));
    expect(screen.queryByText(`Vorschlag aus „${name}“:`, { exact: false })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Wiederholen" })).toBeDisabled();
    expect(screen.getByLabelText("Stockwerkname")).toHaveValue("Entwurf");
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.15);
    expect(mocks.action).not.toHaveBeenCalled();
  });
});

describe("local SVG wall proposals", () => {
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20">
    <line id="untrusted-id" x1="0" y1="0" x2="10" y2="0"/>
    <line x1="10" y1="0" x2="20" y2="0"/>
  </svg>`;
  function fileWithText(text: string, name = "plan.svg") {
    const file = new File([text], name, { type: "image/svg+xml" });
    const read = vi.fn(async () => text);
    Object.defineProperty(file, "text", { value: read });
    return { file, read };
  }
  function openImport() {
    const input = screen.getByLabelText("SVG-Datei als Wandvorschlag lesen");
    input.closest("details")!.open = true;
    return input;
  }

  it("shows a safe preview and requires a scale acknowledgement before replacing geometry", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const input = openImport(), { file, read } = fileWithText(drawing);
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Noch nichts übernommen"));
    expect(read).toHaveBeenCalledOnce();
    const preview = screen.getByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" });
    expect(preview.querySelectorAll("line")).toHaveLength(2);
    expect(preview.querySelector("#untrusted-id")).toBeNull();
    expect(screen.getByText(/Maßstab von 1 m\/Einheit wurde nicht aus der Datei ermittelt/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Vorschlag bestätigen" })).toBeDisabled();
    expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(2);
    expect(mocks.action).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));
    expect(screen.queryByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeEnabled();
    expect(mocks.action).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
    expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(2);
  });

  it("preserves wall and opening drafts until discarding them is confirmed", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.35" } });
    fireEvent.change(screen.getByLabelText("Breite (m)"), { target: { value: "0.8" } });
    const input = openImport();
    fireEvent.change(input, { target: { files: [fileWithText(drawing).file] } });
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));

    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.35);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.8);
    expect(screen.getByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" })).toBeInTheDocument();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Stärke (m)")).not.toBeInTheDocument();
    const wallSelect = screen.getByLabelText("Wand auswählen") as HTMLSelectElement;
    fireEvent.change(wallSelect, { target: { value: wallSelect.options[1].value } });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Breite (m)")).toHaveValue(0.9);
  });

  it("keeps a form draft if a JSON proposal fails final floor-height validation", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<FloorplanEditor workspace={workspace} />);
    fireEvent.change(screen.getByLabelText("Wand auswählen"), { target: { value: wallId } });
    fireEvent.change(screen.getByLabelText("Stärke (m)"), { target: { value: "0.4" } });
    const geometry = {
      version: 1,
      walls: [{ ...workspace.floors[0].walls[0], heightM: null }],
      openings: [{ id: "22222222-2222-4222-8222-222222222222", wallId, kind: "door", offsetM: 0, widthM: 1, heightM: 4, sillHeightM: 0 }],
    };
    const file = new File(["{}"], "floor.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify(geometry) });
    const input = screen.getByLabelText("JSON-Datei als Vorschlag lesen");
    input.closest("details")!.open = true;
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Noch nichts übernommen"));
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));

    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("Öffnung überschreitet die Wandhöhe");
    expect(screen.getByLabelText("Stärke (m)")).toHaveValue(0.4);
    expect(screen.getByText(/Vorschlag aus „floor.json“/)).toBeInTheDocument();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("keeps an unrelated space draft when replacing the wall geometry", async () => {
    const confirm = vi.spyOn(window, "confirm");
    render(<FloorplanEditor workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "Platz/Raum numerisch anlegen" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Mein Raum" } });
    const input = openImport();
    fireEvent.change(input, { target: { files: [fileWithText(drawing).file] } });
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));

    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Name")).toHaveValue("Mein Raum");
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeEnabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("discards a proposal without changing the existing floor", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const input = openImport();
    fireEvent.change(input, { target: { files: [fileWithText(drawing).file] } });
    await waitFor(() => expect(screen.getByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    expect(screen.queryByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("does not execute or insert malicious input or initiate requests", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      render(<FloorplanEditor workspace={workspace} />);
      const input = openImport();
      const external = `<svg viewBox="0 0 20 20"><image id="external" href="https://invalid.example/a.png"/></svg>`;
      fireEvent.change(input, { target: { files: [fileWithText(external).file] } });
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("image"));
      expect(document.getElementById("external")).toBeNull();
      const malicious = `<svg viewBox="0 0 20 20"><script id="injected">alert(1)</script><line x2="10"/></svg>`;
      fireEvent.change(input, { target: { files: [fileWithText(malicious).file] } });
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("script"));
      expect(document.getElementById("injected")).toBeNull();
      expect(alert).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(mocks.action).not.toHaveBeenCalled();
      expect(screen.queryByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" })).not.toBeInTheDocument();
    } finally { vi.unstubAllGlobals(); }
  });

  it("rejects oversized files before reading them", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const input = openImport(), { file, read } = fileWithText(drawing);
    Object.defineProperty(file, "size", { value: 1024 * 1024 + 1 });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("1 MiB"));
    expect(read).not.toHaveBeenCalled();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("retains a pending import and blocks saving during a remote floor conflict", async () => {
    let finish!: (value: string) => void;
    const file = new File(["pending"], "plan.svg", { type: "image/svg+xml" });
    Object.defineProperty(file, "text", { value: () => new Promise<string>(resolve => { finish = resolve; }) });
    const { rerender } = render(<FloorplanEditor workspace={workspace} />);
    const input = openImport();
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByLabelText("Stockwerk")).toBeDisabled();
    rerender(<FloorplanEditor workspace={{ ...workspace, floors: [{ ...workspace.floors[0], geometryVersion: 8 }] }} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aktualisierung übernehmen" })).toBeDisabled();
    finish(drawing);
    await waitFor(() => expect(screen.getByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" })).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent("lokalen Eingaben bleiben erhalten");
    fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));
    fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));
    expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("requires a fresh acknowledgement for every imported SVG", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const input = openImport();
    fireEvent.change(input, { target: { files: [fileWithText(drawing).file] } });
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));
    expect(screen.getByRole("button", { name: "Vorschlag bestätigen" })).toBeEnabled();
    fireEvent.change(input, { target: { files: [fileWithText(drawing, "other.svg").file] } });
    await waitFor(() => expect(screen.getByText(/Vorschlag aus „other.svg“/)).toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Vorschlag bestätigen" })).toBeDisabled();
  });

  it("keeps the previous named proposal if a subsequent file is invalid", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const input = openImport();
    fireEvent.change(input, { target: { files: [fileWithText(drawing).file] } });
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));
    fireEvent.change(input, { target: { files: [fileWithText(`<svg viewBox="0 0 20 20"><circle r="5"/></svg>`, "other.svg").file] } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("vorherige Vorschlag bleibt erhalten"));
    expect(screen.getByText(/Vorschlag aus „plan.svg“/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "SVG-Wandvorschlag vor Übernahme" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Vorschlag bestätigen" })).toBeDisabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });
});

describe("local DXF wall proposals", () => {
  const drawing = [
    "0", "SECTION", "2", "ENTITIES",
    "0", "LINE", "10", "0", "20", "0", "11", "10", "21", "0",
    "0", "LWPOLYLINE", "90", "3", "70", "0", "10", "10", "20", "0",
    "10", "10", "20", "10", "10", "20", "20", "10",
    "0", "ENDSEC", "0", "EOF",
  ].join("\n");
  function dxfFile(text: string, name = "plan.dxf") {
    const file = new File([text], name, { type: "application/dxf" });
    const read = vi.fn(async () => text);
    Object.defineProperty(file, "text", { value: read });
    return { file, read };
  }
  function openImport() {
    const input = screen.getByLabelText("DXF-Datei als Wandvorschlag lesen");
    input.closest("details")!.open = true;
    return input;
  }

  it("previews local DXF geometry and requires acknowledgement before replacing the draft", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    try {
      render(<FloorplanEditor workspace={workspace} />);
      const { file, read } = dxfFile(drawing);
      fireEvent.change(openImport(), { target: { files: [file] } });
      await waitFor(() => expect(screen.getByRole("img", { name: "DXF-Wandvorschlag vor Übernahme" })).toBeInTheDocument());
      const preview = screen.getByRole("img", { name: "DXF-Wandvorschlag vor Übernahme" });
      expect(preview.querySelectorAll("line")).toHaveLength(3);
      expect(preview.querySelectorAll("line")[1]).toHaveAttribute("y2", "-10");
      expect(screen.getByText(/Y-Achse wird für den Editor umgekehrt/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Vorschlag bestätigen" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeDisabled();
      expect(read).toHaveBeenCalledOnce();
      expect(fetch).not.toHaveBeenCalled();
      expect(mocks.action).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));
      fireEvent.click(screen.getByRole("button", { name: "Vorschlag bestätigen" }));
      expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(4);
      expect(screen.getByRole("button", { name: "Geometrie speichern" })).toBeEnabled();
      expect(mocks.action).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Rückgängig" }));
      expect(screen.getByLabelText("Wand auswählen").querySelectorAll("option")).toHaveLength(2);
    } finally { vi.unstubAllGlobals(); }
  });

  it("keeps the previous proposal and requires fresh confirmation when a DXF is rejected", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const input = openImport();
    fireEvent.change(input, { target: { files: [dxfFile(drawing).file] } });
    await waitFor(() => expect(screen.getByRole("img", { name: "DXF-Wandvorschlag vor Übernahme" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ }));
    fireEvent.change(input, { target: { files: [dxfFile("0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n0\nENDSEC\n0\nEOF\n", "other.dxf").file] } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("CIRCLE"));
    expect(screen.getByText(/Vorschlag aus „plan.dxf“/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Wandvorschlag und den Maßstab geprüft/ })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Vorschlag bestätigen" })).toBeDisabled();
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("rejects oversized DXF files before reading them", async () => {
    render(<FloorplanEditor workspace={workspace} />);
    const { file, read } = dxfFile(drawing);
    Object.defineProperty(file, "size", { value: 1024 * 1024 + 1 });
    fireEvent.change(openImport(), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("1 MiB"));
    expect(read).not.toHaveBeenCalled();
    expect(mocks.action).not.toHaveBeenCalled();
  });
});
