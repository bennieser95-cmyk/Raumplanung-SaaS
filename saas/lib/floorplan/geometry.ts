import type { Floor, Opening, Point, Space, Wall } from "@/lib/workspace/types";

export type Geometry = { version: 1; walls: Wall[]; openings: Opening[] };
export type Bounds = { x: number; y: number; width: number; height: number };
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Untrusted exchange files are data only: never SVG, HTML or executable markup. */
export function parseGeometry(value: unknown, scaleMPerUnit: number): Geometry {
  if (!finite(scaleMPerUnit) || scaleMPerUnit <= 0) throw new Error("Ungültiger Maßstab.");
  if (!value || typeof value !== "object") throw new Error("Geometrieobjekt erwartet.");
  const source = value as Record<string, unknown>;
  if (source.version !== 1 || !Array.isArray(source.walls) || !Array.isArray(source.openings))
    throw new Error("Erwartet: version: 1, walls: [], openings: [].");
  if (source.walls.length > 2000 || source.openings.length > 4000) throw new Error("Zu viele Geometrieobjekte.");
  const ids = new Set<string>();
  const walls: Wall[] = source.walls.map((raw: unknown) => {
    if (!raw || typeof raw !== "object") throw new Error("Ungültige Wand.");
    const w = raw as Wall;
    if (!uuid.test(w.id) || ids.has(w.id)) throw new Error("Wand-IDs müssen eindeutige UUIDs sein.");
    ids.add(w.id);
    if (![w.x1, w.y1, w.x2, w.y2].every(n => finite(n) && Math.abs(n) <= 100000) ||
      Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * scaleMPerUnit < 0.01 ||
      !finite(w.thicknessM) || w.thicknessM < 0.01 || w.thicknessM > 2 ||
      (w.heightM !== null && (!finite(w.heightM) || w.heightM < 0.1 || w.heightM > 20)))
      throw new Error("Wand: endliche Koordinaten, Länge ≥ 1 cm, Stärke 0,01–2 m und Höhe 0,1–20 m erforderlich.");
    return { id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, thicknessM: w.thicknessM, heightM: w.heightM };
  });
  const openings: Opening[] = source.openings.map((raw: unknown) => {
    if (!raw || typeof raw !== "object") throw new Error("Ungültige Öffnung.");
    const o = raw as Opening;
    const wall = walls.find(w => w.id === o.wallId);
    if (!uuid.test(o.id) || ids.has(o.id) || !wall || !["door", "window"].includes(o.kind))
      throw new Error("Öffnung: eindeutige UUID und existierende Wand erforderlich.");
    ids.add(o.id);
    if (![o.offsetM, o.widthM, o.heightM, o.sillHeightM].every(finite) ||
      o.offsetM < 0 || o.widthM < 0.01 || o.heightM < 0.01 || o.sillHeightM < 0 ||
      o.offsetM + o.widthM > Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) * scaleMPerUnit + 1e-8 ||
      o.heightM + o.sillHeightM > (wall.heightM ?? 20))
      throw new Error("Öffnung liegt außerhalb ihrer Wand.");
    return { id: o.id, wallId: o.wallId, kind: o.kind, offsetM: o.offsetM, widthM: o.widthM, heightM: o.heightM, sillHeightM: o.sillHeightM };
  });
  for (const wall of walls) {
    const ordered = openings.filter(o => o.wallId === wall.id).sort((a, b) => a.offsetM - b.offsetM);
    if (ordered.some((o, i) => i > 0 && o.offsetM < ordered[i - 1].offsetM + ordered[i - 1].widthM - 1e-8))
      throw new Error("Öffnungen dürfen sich nicht überschneiden.");
  }
  return { version: 1, walls, openings };
}

export function geometryBounds(floor: Pick<Floor, "walls" | "scaleMPerUnit">, spaces: Pick<Space, "polygon" | "position">[]): Bounds {
  if (!finite(floor.scaleMPerUnit) || floor.scaleMPerUnit <= 0 || !Number.isFinite(20 / floor.scaleMPerUnit))
    throw new Error("Ungültiger Maßstab.");
  const padding = 2 / floor.scaleMPerUnit;
  const points = [...floor.walls.flatMap(w => [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]),
    ...spaces.flatMap(s => s.polygon.length ? s.polygon : [s.position])];
  if (!points.length) return { x: 0, y: 0, width: 20 / floor.scaleMPerUnit, height: 15 / floor.scaleMPerUnit };
  const bounds = points.reduce((b, p) => ({ minX: Math.min(b.minX, p.x), minY: Math.min(b.minY, p.y), maxX: Math.max(b.maxX, p.x), maxY: Math.max(b.maxY, p.y) }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  return { x: bounds.minX - padding, y: bounds.minY - padding, width: bounds.maxX - bounds.minX + 2 * padding, height: bounds.maxY - bounds.minY + 2 * padding };
}

export function openingSegment(wall: Wall, opening: Opening, scale: number): [Point, Point] {
  const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
  const point = (meters: number) => ({
    x: wall.x1 + (wall.x2 - wall.x1) * meters / (length * scale),
    y: wall.y1 + (wall.y2 - wall.y1) * meters / (length * scale),
  });
  return [point(opening.offsetM), point(opening.offsetM + opening.widthM)];
}

export function parseGeometryFile(text: string, scale: number): Geometry {
  if (new TextEncoder().encode(text).byteLength > 1024 * 1024) throw new Error("JSON-Dateien dürfen höchstens 1 MiB groß sein.");
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error("Keine gültige JSON-Datei."); }
  return parseGeometry(parsed, scale);
}

export function overlaps(start: string, end: string, otherStart: string, otherEnd: string): boolean {
  const values = [start, end, otherStart, otherEnd].map(Date.parse);
  return values.every(Number.isFinite) && values[0] < values[1] && values[2] < values[3] && values[0] < values[3] && values[2] < values[1];
}
