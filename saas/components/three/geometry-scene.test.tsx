import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceData } from "@/lib/workspace/types";
import { FloorplanView } from "@/components/floorplan/floorplan-view";

vi.mock("next/dynamic", async () => {
  const { default: GeometryScene } = await import("./geometry-scene");
  return { default: () => GeometryScene };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: vi.fn() }));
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
  spaces: [{ id: "desk", floorId: "floor", zoneId: null, name: "Fenster", kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 2, y: 3 }, amenities: [] }],
  bookings: [{ id: "busy", spaceId: "desk", userId: null, bookedBy: null, startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T09:00:00Z", status: "confirmed", title: "", checkedInAt: null, isOwn: false }],
  occupancyWindow: { startsAt: "2026-07-15T07:00:00Z", endsAt: "2026-07-15T15:00:00Z" },
  blackouts: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};

let resize: () => void;
const disconnect = vi.fn();
const gl = {
  ARRAY_BUFFER: 1, STATIC_DRAW: 2, FLOAT: 3, VERTEX_SHADER: 4, FRAGMENT_SHADER: 5,
  COMPILE_STATUS: 6, LINK_STATUS: 7, DEPTH_TEST: 8, COLOR_BUFFER_BIT: 16, DEPTH_BUFFER_BIT: 32, TRIANGLES: 9,
  createBuffer: vi.fn<() => WebGLBuffer | null>(() => ({} as WebGLBuffer)),
  bindBuffer: vi.fn(), bufferData: vi.fn<(target: number, data: Float32Array, usage: number) => void>(), getAttribLocation: vi.fn(() => 0),
  enableVertexAttribArray: vi.fn(), vertexAttribPointer: vi.fn(), deleteBuffer: vi.fn(),
  createShader: vi.fn(() => ({})), shaderSource: vi.fn(), compileShader: vi.fn(), getShaderParameter: vi.fn(() => true),
  createProgram: vi.fn(() => ({})), attachShader: vi.fn(), linkProgram: vi.fn(), getProgramParameter: vi.fn(() => true),
  useProgram: vi.fn(), enable: vi.fn(), viewport: vi.fn(), clearColor: vi.fn(), clear: vi.fn(), drawArrays: vi.fn(),
  deleteShader: vi.fn(), deleteProgram: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(gl as unknown as WebGLRenderingContext);
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() { disconnect(); }
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("3D-Grundriss", () => {
  it("übernimmt Statusänderungen und bewahrt Auswahl und Status beim Wechsel zwischen 2D und 3D", () => {
    const { rerender } = render(<FloorplanView workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "Fenster: Belegt" }));
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    expect(screen.getByRole("button", { name: "3D" })).toHaveAttribute("aria-pressed", "true");
    const bookedColors = gl.bufferData.mock.calls[1][1];
    expect(bookedColors[0]).toBeGreaterThan(bookedColors[1]);
    expect(bookedColors[1]).toBeGreaterThan(bookedColors[2]);

    rerender(<FloorplanView workspace={{ ...workspace, bookings: [] }} />);
    const freeColors = gl.bufferData.mock.calls[gl.bufferData.mock.calls.length - 1][1];
    expect(freeColors[1]).toBeGreaterThan(freeColors[2]);
    expect(freeColors[2]).toBeGreaterThan(freeColors[0]);
    expect(screen.getByRole("button", { name: "Platz buchen" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "2D" }));
    expect(screen.getByRole("button", { name: "2D" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Fenster: Frei" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("Bis"), { target: { value: "17:01" } });
    expect(screen.getByRole("button", { name: "Fenster: Ungeprüft" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    const uncheckedColors = gl.bufferData.mock.calls[gl.bufferData.mock.calls.length - 1][1];
    expect(uncheckedColors[2]).toBeGreaterThan(uncheckedColors[1]);
    expect(uncheckedColors[1]).toBeGreaterThan(uncheckedColors[0]);
    expect(screen.getByRole("button", { name: "Platz buchen" })).toBeDisabled();
  });

  it("aktualisiert die 3D-Geometrie bei geänderten gespeicherten Wänden", () => {
    const { rerender } = render(<FloorplanView workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    expect(gl.drawArrays).toHaveBeenLastCalledWith(gl.TRIANGLES, 0, 36);
    const wall = { id: "00000000-0000-4000-8000-000000000001", x1: 0, y1: 0, x2: 4, y2: 0, thicknessM: 0.2, heightM: 3 };
    rerender(<FloorplanView workspace={{ ...workspace, floors: [{ ...workspace.floors[0], walls: [wall] }] }} />);
    expect(gl.drawArrays).toHaveBeenLastCalledWith(gl.TRIANGLES, 0, 72);
    const vertices = gl.bufferData.mock.calls[gl.bufferData.mock.calls.length - 2][1];
    rerender(<FloorplanView workspace={{ ...workspace, floors: [{ ...workspace.floors[0], walls: [{ ...wall, x2: 8 }] }] }} />);
    expect(gl.bufferData.mock.calls[gl.bufferData.mock.calls.length - 2][1]).not.toEqual(vertices);
  });

  it("meldet GPU-Fehler bei Größenänderung und ermöglicht die Rückkehr zur 2D-Ansicht", () => {
    render(<FloorplanView workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    const partialBuffer = {} as WebGLBuffer;
    gl.createBuffer.mockReturnValueOnce(partialBuffer).mockReturnValueOnce(null);
    expect(() => act(() => resize())).not.toThrow();
    expect(screen.getByRole("alert")).toHaveTextContent("Bitte 2D verwenden");
    expect(screen.getByLabelText(/Geometriebasierter 3D-Grundriss/, { selector: "canvas" })).not.toBeVisible();
    expect(disconnect).toHaveBeenCalled();
    expect(gl.deleteBuffer).toHaveBeenCalledWith(partialBuffer);
    fireEvent.click(screen.getByRole("button", { name: "2D" }));
    expect(screen.getByRole("button", { name: "Fenster: Belegt" })).toBeInTheDocument();
  });

  it("gibt einen begonnenen Buffer bei fehlgeschlagenem Upload wieder frei", () => {
    render(<FloorplanView workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    const partialBuffer = {} as WebGLBuffer;
    gl.createBuffer.mockReturnValueOnce(partialBuffer);
    gl.bufferData.mockImplementationOnce(() => { throw new Error("Upload fehlgeschlagen"); });
    expect(() => act(() => resize())).not.toThrow();
    expect(gl.deleteBuffer).toHaveBeenCalledWith(partialBuffer);
    expect(screen.getByRole("alert")).toHaveTextContent("Bitte 2D verwenden");
  });

  it("bietet bei fehlendem WebGL die Rückkehr zum unveränderten 2D-Status", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValueOnce(null);
    render(<FloorplanView workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    expect(screen.getByRole("alert")).toHaveTextContent("WebGL ist auf diesem Gerät nicht verfügbar");
    fireEvent.click(screen.getByRole("button", { name: "2D" }));
    expect(screen.getByRole("button", { name: "Fenster: Belegt" })).toBeInTheDocument();
  });

  it("behält die Fehlermeldung nach Kontextverlust auch bei Bedienung und Größenänderung", () => {
    render(<FloorplanView workspace={workspace} />);
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    const canvas = screen.getByLabelText(/Geometriebasierter 3D-Grundriss/, { selector: "canvas" });
    const event = new Event("webglcontextlost", { cancelable: true });
    fireEvent(canvas, event);
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByRole("alert")).toHaveTextContent("WebGL-Kontext wurde unterbrochen");
    const draws = gl.drawArrays.mock.calls.length;
    act(() => resize());
    fireEvent.click(screen.getByRole("button", { name: "Nach links drehen" }));
    expect(screen.getByRole("alert")).toHaveTextContent("WebGL-Kontext wurde unterbrochen");
    expect(canvas).not.toBeVisible();
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws);

    fireEvent.click(screen.getByRole("button", { name: "2D" }));
    expect(screen.getByRole("button", { name: "Fenster: Belegt" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(gl.drawArrays.mock.calls.length).toBeGreaterThan(draws);
  });

  it("fängt eine Ausnahme beim Erstellen des WebGL-Kontexts ab und erhält die 2D-Ansicht", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementationOnce(() => {
      throw new Error("context creation failed");
    });
    render(<FloorplanView workspace={workspace} />);
    expect(() => fireEvent.click(screen.getByRole("button", { name: "3D" }))).not.toThrow();
    expect(screen.getByRole("alert")).toHaveTextContent("WebGL ist auf diesem Gerät nicht verfügbar");
    expect(screen.getByLabelText(/Geometriebasierter 3D-Grundriss/, { selector: "canvas" })).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "2D" }));
    expect(screen.getByRole("button", { name: "Fenster: Belegt" })).toBeInTheDocument();
  });
});
