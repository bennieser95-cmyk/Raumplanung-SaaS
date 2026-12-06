import { parseGeometry, type Geometry } from "@/lib/floorplan/geometry";
import type { Point, Wall } from "@/lib/workspace/types";

export const MAX_DXF_BYTES = 1024 * 1024;
const MAX_PAIRS = 50000;
const MAX_WALLS = 2000;
const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const metadataCodes = new Set([5, 6, 8, 48, 62, 102, 284, 330, 347, 348, 360, 370, 390, 420, 430, 440, 441, 999]);

type Pair = { code: number; value: string };
type Entity = { kind: "LINE" | "LWPOLYLINE"; fields: Pair[] };
type DxfPoint = Point & { rawX: string; rawY: string; exactInteger: boolean };
type Segment = [DxfPoint, DxfPoint];

function dxfPoint(x: number, y: number, rawX: string, rawY: string): DxfPoint {
  return { x, y, rawX, rawY, exactInteger: Number.isSafeInteger(x) && Number.isSafeInteger(y) &&
    rawX === String(x) && rawY === String(y) };
}

function fail(message: string): never { throw new Error(`DXF: ${message}`); }

function numberValue(value: string, context: string): number {
  if (!numberPattern.test(value)) fail(`${context}: ungültige Zahl.`);
  const result = Number(value);
  if (!Number.isFinite(result) || Math.abs(result) > 1e9)
    fail(`${context}: Zahlen müssen endlich und höchstens ±1000000000 sein.`);
  return result;
}

function uniqueNumber(values: Map<number, number>, { code, value }: Pair): void {
  if (values.has(code)) fail(`Gruppencode ${code} ist mehrfach vorhanden.`);
  values.set(code, numberValue(value, `Gruppencode ${code}`));
}

function commonField(pair: Pair, kind: Entity["kind"], values: Map<number, number>): boolean {
  const { code, value } = pair;
  if (code === 100) {
    if (value !== "AcDbEntity" && value !== (kind === "LINE" ? "AcDbLine" : "AcDbPolyline"))
      fail(`Nicht unterstützte DXF-Unterklasse „${value.slice(0, 40)}“.`);
    return true;
  }
  if ([39, 60, 67, 210, 220, 230].includes(code)) {
    uniqueNumber(values, pair);
    return true;
  }
  if (code === 410) {
    if (value !== "Model") fail("Nur Objekte im Modellbereich werden unterstützt.");
    return true;
  }
  return metadataCodes.has(code) || (code >= 1000 && code <= 1071);
}

function validateCommon(values: Map<number, number>): void {
  if ((values.get(39) ?? 0) !== 0) fail("Objekte mit 3D-Dicke werden nicht unterstützt.");
  if ((values.get(60) ?? 0) !== 0) fail("Unsichtbare Objekte werden nicht unterstützt.");
  if ((values.get(67) ?? 0) !== 0) fail("Nur Objekte im Modellbereich werden unterstützt.");
  const extrusion = [210, 220, 230];
  if (extrusion.some(code => values.has(code)) &&
    (!extrusion.every(code => values.has(code)) || values.get(210) !== 0 || values.get(220) !== 0 || values.get(230) !== 1))
    fail("Nur die Extrusionsrichtung (0, 0, 1) wird unterstützt.");
}

function line(entity: Entity): Segment {
  const values = new Map<number, number>();
  const raw = new Map<number, string>();
  for (const pair of entity.fields) {
    if ([10, 20, 30, 11, 21, 31].includes(pair.code)) {
      uniqueNumber(values, pair);
      raw.set(pair.code, pair.value);
    }
    else if (!commonField(pair, entity.kind, values)) fail(`LINE: Gruppencode ${pair.code} wird nicht unterstützt.`);
  }
  validateCommon(values);
  if (![10, 20, 11, 21].every(code => values.has(code))) fail("LINE benötigt Anfangs- und Endpunkt.");
  if ((values.get(30) ?? 0) !== 0 || (values.get(31) ?? 0) !== 0) fail("3D-Linien werden nicht unterstützt.");
  return [
    dxfPoint(values.get(10)!, values.get(20)!, raw.get(10)!, raw.get(20)!),
    dxfPoint(values.get(11)!, values.get(21)!, raw.get(11)!, raw.get(21)!),
  ];
}

function polyline(entity: Entity): { vertices: DxfPoint[]; closed: boolean } {
  const values = new Map<number, number>(), vertices: DxfPoint[] = [];
  let current: { x: number; y?: number; rawX: string; rawY?: string; extras: Set<number> } | undefined;
  function finishVertex() {
    if (!current) return;
    if (current.y === undefined) fail("LWPOLYLINE: Y-Koordinate fehlt.");
    vertices.push(dxfPoint(current.x, current.y, current.rawX, current.rawY!));
  }
  for (const pair of entity.fields) {
    const { code, value } = pair;
    if (code === 10) {
      finishVertex();
      current = { x: numberValue(value, "LWPOLYLINE X"), rawX: value, extras: new Set() };
      if (vertices.length >= MAX_WALLS + 1) fail("Zu viele Polylinienpunkte.");
    } else if (code === 20) {
      if (!current || current.y !== undefined) fail("LWPOLYLINE: ungültige Reihenfolge der Punkte.");
      current.y = numberValue(value, "LWPOLYLINE Y");
      current.rawY = value;
    } else if ([40, 41, 42, 91].includes(code)) {
      if (!current || current.extras.has(code)) fail("LWPOLYLINE: ungültige Punktattribute.");
      current.extras.add(code);
      const n = numberValue(value, `LWPOLYLINE ${code}`);
      if (code !== 91 && n !== 0) fail("Gebogene oder breite Polylinien werden nicht unterstützt.");
      if (code === 91 && (!Number.isInteger(n) || n < 0)) fail("Ungültige Punktkennung.");
    } else if ([38, 43, 70, 90].includes(code)) uniqueNumber(values, pair);
    else if (!commonField(pair, entity.kind, values)) fail(`LWPOLYLINE: Gruppencode ${code} wird nicht unterstützt.`);
  }
  finishVertex();
  validateCommon(values);
  if ((values.get(38) ?? 0) !== 0 || (values.get(43) ?? 0) !== 0)
    fail("Polylinien mit Höhenlage oder Breite werden nicht unterstützt.");
  const count = values.get(90), flags = values.get(70) ?? 0;
  if (!Number.isInteger(count) || count !== vertices.length || vertices.length < 2)
    fail("LWPOLYLINE: Punktanzahl stimmt nicht.");
  if (![0, 1, 128, 129].includes(flags))
    fail("LWPOLYLINE: nicht unterstützte Flags.");
  return { vertices, closed: (flags & 1) !== 0 };
}

// Exact decimal arithmetic avoids treating a real separation as floating-point noise.
// The bound limits work on hostile input; exceeding it is reported, not rounded.
const MAX_EXACT_DIGITS = 512;
function exactCoordinates(points: DxfPoint[]): bigint[] {
  const parsed = points.flatMap(point => [point.rawX, point.rawY]).map(raw => {
    const [mantissa, exponent = "0"] = raw.toLowerCase().split("e");
    const sign = mantissa.startsWith("-") ? "-" : "";
    const unsigned = mantissa.replace(/^[+-]/, "");
    const [whole, fraction = ""] = unsigned.split(".");
    let digits = (whole + fraction).replace(/^0+/, "");
    if (!digits) return { coefficient: BigInt(0), exponent: 0 };
    let trailing = 0;
    while (digits[digits.length - trailing - 1] === "0") trailing++;
    if (trailing) digits = digits.slice(0, -trailing);
    const power = Number(exponent) - fraction.length + trailing;
    if (digits.length > MAX_EXACT_DIGITS || !Number.isSafeInteger(power))
      fail("Koordinatenpräzision für eine sichere Überlappungsprüfung zu hoch.");
    return { coefficient: BigInt(sign + digits), exponent: power };
  });
  const nonzero = parsed.filter(value => value.coefficient !== BigInt(0));
  const minExponent = Math.min(...nonzero.map(value => value.exponent), 0);
  return parsed.map(value => {
    if (value.coefficient === BigInt(0)) return BigInt(0);
    const shift = value.exponent - minExponent;
    if (shift > MAX_EXACT_DIGITS)
      fail("Koordinatenpräzision für eine sichere Überlappungsprüfung zu hoch.");
    return value.coefficient * BigInt(10) ** BigInt(shift);
  });
}

function exactOverlap([ax, ay, bx, by, cx, cy, dx, dy]: bigint[]): boolean {
  const vx = bx - ax, vy = by - ay;
  const zero = BigInt(0);
  if ((vx === zero && vy === zero) || (cx === dx && cy === dy)) return false;
  if (vx * (cy - ay) !== vy * (cx - ax) || vx * (dy - ay) !== vy * (dx - ax)) return false;
  const [a1, b1, c1, d1] = vx !== zero ? [ax, bx, cx, dx] : [ay, by, cy, dy];
  const min = (x: bigint, y: bigint) => x < y ? x : y;
  const max = (x: bigint, y: bigint) => x > y ? x : y;
  return max(min(a1, b1), min(c1, d1)) < min(max(a1, b1), max(c1, d1));
}

function definitelyNonCollinear(a: DxfPoint, b: DxfPoint, c: DxfPoint, d: DxfPoint): boolean {
  if (!a.exactInteger || !b.exactInteger || !c.exactInteger || !d.exactInteger) return false;
  const vx = b.x - a.x, vy = b.y - a.y;
  const left = vx * (c.y - a.y), right = vy * (c.x - a.x);
  return Number.isSafeInteger(vx) && Number.isSafeInteger(vy) &&
    Number.isSafeInteger(c.x - a.x) && Number.isSafeInteger(c.y - a.y) &&
    Number.isSafeInteger(left) && Number.isSafeInteger(right) && left !== right;
}

function binaryCoordinates(points: Point[]): bigint[] {
  // Compare the actual IEEE-754 values exactly to detect geometry lost on conversion.
  const buffer = new DataView(new ArrayBuffer(8));
  const parts = points.flatMap(point => [point.x, point.y]).map(value => {
    buffer.setFloat64(0, value);
    const high = buffer.getUint32(0), low = buffer.getUint32(4);
    const exponent = (high >>> 20) & 0x7ff;
    let coefficient = (BigInt(high & 0xfffff) << BigInt(32)) | BigInt(low);
    if (exponent !== 0) coefficient |= BigInt(1) << BigInt(52);
    if (high >>> 31) coefficient = -coefficient;
    return { coefficient, exponent: exponent === 0 ? -1074 : exponent - 1075 };
  });
  const nonzero = parts.filter(part => part.coefficient !== BigInt(0));
  const minExponent = Math.min(...nonzero.map(part => part.exponent), 0);
  return parts.map(part => part.coefficient === BigInt(0)
    ? BigInt(0) : part.coefficient << BigInt(part.exponent - minExponent));
}

/** Reads a restricted ASCII/UTF-8 DXF as data; no file content is rendered or uploaded. */
export function parseDxfWallProposal(text: string, scaleMPerUnit: number): Geometry {
  if (text.length > MAX_DXF_BYTES || new TextEncoder().encode(text).byteLength > MAX_DXF_BYTES)
    fail("Dateien dürfen höchstens 1 MiB groß sein.");
  if (!Number.isFinite(scaleMPerUnit) || scaleMPerUnit <= 0) fail("Ungültiger Maßstab.");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/.test(text))
    fail("Nur ASCII/UTF-8-Textdateien ohne Steuerzeichen werden unterstützt.");
  const lines = text.split(/\r\n|\n|\r/);
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  if (lines.length % 2 !== 0) fail("Gruppencodes und Werte müssen paarweise vorliegen.");
  if (lines.length / 2 > MAX_PAIRS) fail(`Mehr als ${MAX_PAIRS} Gruppencode-Paare sind nicht erlaubt.`);
  const pairs: Pair[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const code = lines[i].trim();
    if (!/^\d{1,4}$/.test(code) || Number(code) > 1071) fail("Ungültiger DXF-Gruppencode.");
    pairs.push({ code: Number(code), value: lines[i + 1].trim() });
  }
  let section: string | null = null, entity: Entity | null = null, sawEntities = false, sawEof = false;
  const walls: Wall[] = [], segments: Segment[] = [];
  function add(from: DxfPoint, to: DxfPoint) {
    if (walls.length >= MAX_WALLS) fail(`Mehr als ${MAX_WALLS} Wandsegmente sind nicht erlaubt.`);
    // DXF uses an upward Y axis; SVG/editor coordinates increase downwards.
    const a = { x: from.x, y: -from.y }, b = { x: to.x, y: -to.y };
    for (const [c, d] of segments) {
      if (Math.max(from.x, to.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(from.x, to.x) ||
          Math.max(from.y, to.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(from.y, to.y)) continue;
      if (definitelyNonCollinear(from, to, c, d)) continue;
      const coordinates = exactCoordinates([from, to, c, d]);
      const exact = exactOverlap(coordinates);
      const duplicate = (from.x === c.x && from.y === c.y && to.x === d.x && to.y === d.y) ||
        (from.x === d.x && from.y === d.y && to.x === c.x && to.y === c.y);
      if (duplicate) {
        const [fx, fy, tx, ty, cx, cy, dx, dy] = coordinates;
        if ((fx === cx && fy === cy && tx === dx && ty === dy) ||
            (fx === dx && fy === dy && tx === cx && ty === cy))
          fail("Doppeltes Wandsegment erkannt (auch in Gegenrichtung).");
        fail("Wandsegmente sind mit der verfügbaren Zahlengenauigkeit nicht unterscheidbar.");
      }
      if (exact) fail("Überlappende Wandsegmente werden nicht unterstützt.");
      if (exactOverlap(binaryCoordinates([from, to, c, d])))
        fail("Wandsegmente sind mit der verfügbaren Zahlengenauigkeit nicht unterscheidbar.");
    }
    segments.push([from, to]);
    walls.push({ id: crypto.randomUUID(), x1: a.x, y1: a.y, x2: b.x, y2: b.y, thicknessM: 0.15, heightM: null });
  }
  function finishEntity() {
    if (!entity) return;
    if (entity.kind === "LINE") {
      const [from, to] = line(entity);
      add(from, to);
    } else {
      const { vertices, closed } = polyline(entity);
      for (let i = 1; i < vertices.length; i++) add(vertices[i - 1], vertices[i]);
      const first = vertices[0], last = vertices[vertices.length - 1];
      if (closed) {
        if (first.x !== last.x || first.y !== last.y) add(last, first);
        else {
          const [fx, fy, lx, ly] = exactCoordinates([first, last]);
          if (fx !== lx || fy !== ly) fail("Polylinienpunkte sind mit der verfügbaren Zahlengenauigkeit nicht unterscheidbar.");
        }
      }
    }
    entity = null;
  }
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i];
    if (sawEof) fail("Unerwartete Daten nach EOF.");
    if (pair.code === 999) continue;
    if (pair.code === 0 && pair.value === "SECTION") {
      if (section || pairs[i + 1]?.code !== 2 || !pairs[i + 1].value) fail("Ungültiger SECTION-Anfang.");
      section = pairs[++i].value;
      if (section === "ENTITIES") {
        if (sawEntities) fail("Mehrere ENTITIES-Abschnitte werden nicht unterstützt.");
        sawEntities = true;
      }
    } else if (pair.code === 0 && pair.value === "ENDSEC") {
      if (!section) fail("ENDSEC ohne SECTION.");
      if (section === "ENTITIES") finishEntity();
      section = null;
    } else if (pair.code === 0 && pair.value === "EOF") {
      if (section) fail("SECTION wurde vor EOF nicht abgeschlossen.");
      sawEof = true;
    } else if (section === "ENTITIES") {
      if (pair.code === 0) {
        finishEntity();
        if (pair.value !== "LINE" && pair.value !== "LWPOLYLINE")
          fail(`Objekttyp „${pair.value.slice(0, 40)}“ wird nicht unterstützt; nur LINE und LWPOLYLINE sind erlaubt.`);
        entity = { kind: pair.value, fields: [] };
      } else {
        if (!entity) fail("ENTITIES enthält Daten ohne Objekt.");
        entity.fields.push(pair);
      }
    } else if (!section) fail("Unerwartete Daten außerhalb eines SECTION-Abschnitts.");
  }
  if (section || !sawEntities || !sawEof) fail("Vollständiger ENTITIES-Abschnitt und EOF sind erforderlich.");
  if (!walls.length) fail("Keine unterstützten Wandsegmente gefunden.");
  return parseGeometry({ version: 1, walls, openings: [] }, scaleMPerUnit);
}
