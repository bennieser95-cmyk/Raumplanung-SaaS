// @vitest-environment node
import { describe, expect, it } from "vitest";
import { geometryBounds, openingSegment, overlaps, parseGeometry, parseGeometryFile } from "@/lib/floorplan/geometry";
import { dateInZone, zonedTimeToIso } from "@/lib/floorplan/time";
import { buildScene, triangulate } from "@/lib/three/build-scene";
import type { Floor, Opening, Space, Wall } from "@/lib/workspace/types";

const wall: Wall = { id: "11111111-1111-4111-8111-111111111111", x1: 0, y1: 0, x2: 1000, y2: 0, thicknessM: 0.2, heightM: 3 };
const opening: Opening = { id: "22222222-2222-4222-8222-222222222222", wallId: wall.id, kind: "door", offsetM: 2, widthM: 1, heightM: 2, sillHeightM: 0 };
const floor: Floor = { id: "floor", locationId: "location", name: "EG", sortOrder: 0, scaleMPerUnit: 0.01, floorHeightM: 3, elevationM: 0, geometryVersion: 1, walls: [wall], openings: [opening] };
const geometry = () => ({ version: 1, walls: [{ ...wall }], openings: [{ ...opening }] });

describe("safe geometry exchange and validation", () => {
  it("accepts only validated fields and strips injected markup fields", () => {
    const data = geometry();
    Object.assign(data.walls[0], { html: "<script>alert(1)</script>" });
    expect(parseGeometry(data, 0.01)).toEqual(geometry());
  });
  it("rejects unknown schemas and invalid JSON", () => {
    expect(() => parseGeometry({ version: 2, walls: [], openings: [] }, 1)).toThrow();
    expect(() => parseGeometryFile("<svg onload='alert(1)'/>", 1)).toThrow("JSON");
  });
  it("rejects oversized exchange files before parsing", () => {
    expect(() => parseGeometryFile(" ".repeat(1024 * 1024 + 1), 1)).toThrow("1 MiB");
  });
  it.each([NaN, Infinity, -Infinity])("rejects non-finite coordinates (%s)", value => {
    const data = geometry(); data.walls[0].x1 = value;
    expect(() => parseGeometry(data, 0.01)).toThrow();
  });
  it("rejects zero length walls, duplicate IDs and invalid scale", () => {
    const data = geometry(); data.walls[0].x2 = 0;
    expect(() => parseGeometry(data, 0.01)).toThrow();
    const duplicate = geometry(); duplicate.walls.push({ ...wall });
    expect(() => parseGeometry(duplicate, 0.01)).toThrow("UUID");
    expect(() => parseGeometry(geometry(), 0)).toThrow("Maßstab");
  });
  it("rejects openings outside their wall or above its height", () => {
    const outside = geometry(); outside.openings[0].offsetM = 9.5;
    expect(() => parseGeometry(outside, 0.01)).toThrow("außerhalb");
    const high = geometry(); high.openings[0].sillHeightM = 2;
    expect(() => parseGeometry(high, 0.01)).toThrow("außerhalb");
  });
  it("rejects missing parent walls and overlapping openings", () => {
    const missing = geometry(); missing.openings[0].wallId = "missing";
    expect(() => parseGeometry(missing, 0.01)).toThrow();
    const duplicate = geometry(); duplicate.openings.push({ ...opening, id: "33333333-3333-4333-8333-333333333333", offsetM: 2.5 });
    expect(() => parseGeometry(duplicate, 0.01)).toThrow("überschneiden");
  });
  it("accepts adjacent openings and converts metric offsets into drawing units", () => {
    const adjacent = geometry(); adjacent.openings.push({ ...opening, id: "33333333-3333-4333-8333-333333333333", offsetM: 3 });
    expect(parseGeometry(adjacent, 0.01).openings).toHaveLength(2);
    expect(openingSegment(wall, opening, 0.01)).toEqual([{ x: 200, y: 0 }, { x: 300, y: 0 }]);
  });
  it("derives bounds from actual geometry, including negative coordinates", () => {
    expect(geometryBounds({ walls: [{ ...wall, x1: -50, y1: -20 }], scaleMPerUnit: 1 }, [])).toEqual({ x: -52, y: -22, width: 1054, height: 24 });
    expect(geometryBounds({ walls: [], scaleMPerUnit: 0.01 }, [])).toEqual({ x: 0, y: 0, width: 2000, height: 1500 });
    expect(geometryBounds({ walls: [wall], scaleMPerUnit: 0.01 }, [])).toEqual({ x: -200, y: -200, width: 1400, height: 400 });
    expect(() => geometryBounds({ walls: [], scaleMPerUnit: 0 }, [])).toThrow("Maßstab");
  });
});

describe("half-open availability and location timezone", () => {
  const start = "2026-11-27T09:00:00Z", end = "2026-11-27T10:00:00Z";
  it("treats touching endpoints as non-overlapping", () => {
    expect(overlaps(start, end, end, "2026-11-27T11:00:00Z")).toBe(false);
    expect(overlaps(start, end, "2026-11-27T08:00:00Z", start)).toBe(false);
  });
  it("detects partial, enclosed and enclosing ranges", () => {
    expect(overlaps(start, end, "2026-11-27T09:30:00Z", "2026-11-27T11:00:00Z")).toBe(true);
    expect(overlaps(start, end, "2026-11-27T09:15:00Z", "2026-11-27T09:45:00Z")).toBe(true);
    expect(overlaps(start, end, "2026-11-27T08:00:00Z", "2026-11-27T11:00:00Z")).toBe(true);
  });
  it("rejects reversed, invalid and empty periods", () => {
    expect(overlaps(end, start, start, end)).toBe(false);
    expect(overlaps("invalid", end, start, end)).toBe(false);
    expect(overlaps(start, start, start, end)).toBe(false);
  });
  it("resolves summer and winter inputs independently of browser timezone", () => {
    expect(zonedTimeToIso("2026-07-01", "09:00", "Europe/Berlin")).toBe("2026-07-01T07:00:00.000Z");
    expect(zonedTimeToIso("2026-11-27", "09:00", "Europe/Berlin")).toBe("2026-11-27T08:00:00.000Z");
    expect(zonedTimeToIso("2026-11-27", "09:00", "Asia/Kolkata")).toBe("2026-11-27T03:30:00.000Z");
  });
  it("rejects non-existent and ambiguous DST times rather than silently shifting them", () => {
    expect(() => zonedTimeToIso("2026-03-29", "02:30", "Europe/Berlin")).toThrow("existiert");
    expect(() => zonedTimeToIso("2026-10-25", "02:30", "Europe/Berlin")).toThrow("doppeldeutig");
  });
  it("handles 23/25 hour transition days and location calendar date", () => {
    const hours = (day: string) => (Date.parse(zonedTimeToIso(day, "23:59", "Europe/Berlin")) - Date.parse(zonedTimeToIso(day, "00:00", "Europe/Berlin"))) / 3600000;
    expect(hours("2026-03-29")).toBeCloseTo(23 - 1 / 60);
    expect(hours("2026-10-25")).toBeCloseTo(25 - 1 / 60);
    expect(dateInZone("Europe/Berlin", new Date("2026-11-26T23:30:00Z"))).toBe("2026-11-27");
    expect(() => zonedTimeToIso("2026-02-31", "09:00", "Europe/Berlin")).toThrow("Ungültiges");
  });
});

describe("deterministic metric 3D geometry", () => {
  const range = (vertices: number[], axis: number) => {
    const values = vertices.filter((_, i) => i % 3 === axis);
    return [Math.min(...values), Math.max(...values)];
  };
  const volume = (vertices: number[]) => {
    const dimension = (axis: number) => {
      const [min, max] = range(vertices, axis);
      return max - min;
    };
    return dimension(0) * dimension(1) * dimension(2);
  };
  it("cuts out the actual door volume instead of drawing a solid wall", () => {
    const scene = buildScene(floor, []);
    const wallVolume = scene.meshes.reduce((sum, mesh) => sum + volume(mesh.vertices), 0);
    expect(wallVolume).toBeCloseTo(10 * 3 * 0.2 - 1 * 2 * 0.2);
    expect(scene.meshes.map(mesh => [range(mesh.vertices, 0), range(mesh.vertices, 1)])).toEqual([
      [[0, 2], [0, 3]], [[2, 3], [2, 3]], [[3, 10], [0, 3]],
    ]);
    expect(scene).toEqual(buildScene(floor, []));
  });
  it("leaves sill and lintel around window holes", () => {
    const scene = buildScene({ ...floor, openings: [{ ...opening, kind: "window", heightM: 1, sillHeightM: 1 }] }, []);
    expect(scene.meshes.reduce((sum, mesh) => sum + volume(mesh.vertices), 0)).toBeCloseTo(6 - 0.2);
    expect(scene.meshes.map(mesh => [range(mesh.vertices, 0), range(mesh.vertices, 1)])).toEqual([
      [[0, 2], [0, 3]], [[2, 3], [0, 1]], [[2, 3], [2, 3]], [[3, 10], [0, 3]],
    ]);
  });
  it("applies default floor height and rejects oversized openings", () => {
    const input = { ...floor, walls: [{ ...wall, heightM: null }], floorHeightM: 1.5 };
    expect(() => buildScene(input, [])).toThrow("Wandhöhe");
  });
  it("triangulates concave polygons without filling the missing corner", () => {
    const contour = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 3 }, { x: 0, y: 3 }];
    const triangles = triangulate(contour);
    const area = triangles.reduce((sum, [a, b, c]) => sum + Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2, 0);
    expect(area).toBe(5);
    expect(triangles).toHaveLength(4);
    expect(triangulate([...contour].reverse())).toHaveLength(4);
  });
  it("rejects self-intersecting or degenerate room contours", () => {
    expect(() => triangulate([{ x: 0, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }, { x: 3, y: 0 }])).toThrow();
    expect(() => triangulate([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }])).toThrow();
  });
  it("places a small status-colored position marker at the saved metric coordinates", () => {
    const space: Space = { id: "desk", floorId: floor.id, zoneId: null, name: "Desk", kind: "desk", capacity: 1, status: "active", position: { x: 500, y: 200 }, polygon: [], amenities: [] };
    const scene = buildScene(floor, [space], { desk: [1, 0, 0] });
    const markers = scene.meshes.filter(mesh => mesh.spaceId === space.id);
    expect(markers).toHaveLength(1);
    expect(markers[0].color).toEqual([1, 0, 0]);
    const [minX, maxX] = range(markers[0].vertices, 0);
    const [minZ, maxZ] = range(markers[0].vertices, 2);
    expect((minX + maxX) / 2).toBeCloseTo(5);
    expect((minZ + maxZ) / 2).toBeCloseTo(2);
    expect(maxX - minX).toBeLessThanOrEqual(0.25);
    expect(maxZ - minZ).toBeLessThanOrEqual(0.25);
  });
});
