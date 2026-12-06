import { geometryBounds, parseGeometry } from "@/lib/floorplan/geometry";
import type { Floor, Point, Space } from "@/lib/workspace/types";

export type Mesh = { vertices: number[]; color: [number, number, number]; spaceId?: string };
export type Scene = { meshes: Mesh[]; center: [number, number, number]; radius: number };
type Vec3 = [number, number, number];

function box(cx: number, cy: number, cz: number, length: number, height: number, depth: number, angle: number, color: Mesh["color"], spaceId?: string): Mesh {
  const c = Math.cos(angle), s = Math.sin(angle);
  const points: Vec3[] = [];
  for (const y of [-height / 2, height / 2])
    for (const z of [-depth / 2, depth / 2])
      for (const x of [-length / 2, length / 2]) points.push([cx + x * c - z * s, cy + y, cz + x * s + z * c]);
  const faces = [[0, 1, 3, 0, 3, 2], [4, 6, 7, 4, 7, 5], [0, 4, 5, 0, 5, 1], [2, 3, 7, 2, 7, 6], [0, 2, 6, 0, 6, 4], [1, 5, 7, 1, 7, 3]];
  return { vertices: faces.flatMap(face => face.flatMap(i => points[i])), color, spaceId };
}

function cross(a: Point, b: Point, c: Point) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }

/** Ear clipping supports concave single contours. Holes/self-intersections are rejected. */
export function triangulate(polygon: Point[]): Point[][] {
  if (polygon.length < 3 || polygon.length > 256 || polygon.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    throw new Error("Ungültige Raumkontur.");
  const points = polygon.slice();
  if (points.length > 3 && points[0].x === points[points.length - 1].x && points[0].y === points[points.length - 1].y) points.pop();
  const onSegment = (a: Point, b: Point, p: Point) => Math.abs(cross(a, b, p)) < 1e-9 &&
    p.x >= Math.min(a.x, b.x) - 1e-9 && p.x <= Math.max(a.x, b.x) + 1e-9 &&
    p.y >= Math.min(a.y, b.y) - 1e-9 && p.y <= Math.max(a.y, b.y) + 1e-9;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9) throw new Error("Doppelte Konturpunkte.");
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const c = points[j], d = points[(j + 1) % points.length];
      if ((cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) ||
        onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b))
        throw new Error("Raumkontur überschneidet sich selbst.");
    }
  }
  const area = points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p.x * q.y - q.x * p.y; }, 0);
  if (Math.abs(area) < 1e-8) throw new Error("Raumkontur hat keine Fläche.");
  if (area < 0) points.reverse();
  const result: Point[][] = [];
  while (points.length > 3) {
    let found = false;
    for (let i = 0; i < points.length; i++) {
      const a = points[(i + points.length - 1) % points.length], b = points[i], c = points[(i + 1) % points.length];
      if (cross(a, b, c) <= 1e-9) continue;
      if (points.some(p => p !== a && p !== b && p !== c && cross(a, b, p) >= -1e-9 && cross(b, c, p) >= -1e-9 && cross(c, a, p) >= -1e-9)) continue;
      result.push([a, b, c]); points.splice(i, 1); found = true; break;
    }
    if (!found) throw new Error("Raumkontur kann nicht trianguliert werden (Selbstüberschneidung oder doppelte Punkte).");
  }
  result.push(points);
  return result;
}

/** Deterministic, metric scene generation; no DOM, network, GPU or demo geometry. */
export function buildScene(floor: Floor, spaces: Space[], colors: Record<string, Mesh["color"]> = {}): Scene {
  const geometry = parseGeometry({ version: 1, walls: floor.walls, openings: floor.openings }, floor.scaleMPerUnit);
  if (!Number.isFinite(floor.floorHeightM) || floor.floorHeightM <= 0 || floor.floorHeightM > 20 || spaces.length > 2000)
    throw new Error("Ungültige oder zu große Szene.");
  if (spaces.reduce((sum, space) => sum + space.polygon.length, 0) > 50000 ||
    spaces.some(space => ![space.position.x, space.position.y, ...space.polygon.flatMap(p => [p.x, p.y])].every(value => Number.isFinite(value) && Math.abs(value) <= 100000)))
    throw new Error("Raumkonturen sind ungültig oder zu groß.");
  const scale = floor.scaleMPerUnit;
  const bounds = geometryBounds(floor, spaces);
  const meshes: Mesh[] = [];
  for (const wall of geometry.walls) {
    const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) * scale;
    const height = wall.heightM ?? floor.floorHeightM;
    const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
    const openings = geometry.openings.filter(o => o.wallId === wall.id).sort((a, b) => a.offsetM - b.offsetM);
    function segment(start: number, end: number, bottom: number, top: number, color: Mesh["color"] = [0.53, 0.59, 0.68]) {
      if (end - start < 1e-8 || top - bottom < 1e-8) return;
      const distance = (start + end) / 2;
      meshes.push(box(wall.x1 * scale + Math.cos(angle) * distance, (bottom + top) / 2, wall.y1 * scale + Math.sin(angle) * distance,
        end - start, top - bottom, wall.thicknessM, angle, color));
    }
    let offset = 0;
    for (const opening of openings) {
      if (opening.sillHeightM + opening.heightM > height + 1e-8) throw new Error("Öffnung überschreitet die Wandhöhe.");
      segment(offset, opening.offsetM, 0, height);
      segment(opening.offsetM, opening.offsetM + opening.widthM, 0, opening.sillHeightM);
      segment(opening.offsetM, opening.offsetM + opening.widthM, opening.sillHeightM + opening.heightM, height);
      offset = opening.offsetM + opening.widthM;
    }
    segment(offset, length, 0, height);
  }
  for (const space of spaces) {
    const color = colors[space.id] ?? [0.08, 0.5, 0.25];
    if (space.polygon.length >= 3) {
      const triangles = triangulate(space.polygon);
      meshes.push({ vertices: triangles.flatMap(triangle => triangle.flatMap(p => [p.x * scale, 0.02, p.y * scale])), color, spaceId: space.id });
    }
    meshes.push(box(space.position.x * scale, 0.04, space.position.y * scale, 0.2, 0.08, 0.2, 0, color, space.id));
  }
  if (!meshes.length) {
    return { meshes, center: [(bounds.x + bounds.width / 2) * scale, floor.floorHeightM / 3, (bounds.y + bounds.height / 2) * scale], radius: Math.max(bounds.width * scale, bounds.height * scale, floor.floorHeightM) * 0.8 };
  }
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.vertices.length; i += 3) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], mesh.vertices[i + axis]);
        max[axis] = Math.max(max[axis], mesh.vertices[i + axis]);
      }
    }
  }
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(0.1, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.55);
  return { meshes, center, radius };
}
