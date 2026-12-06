import { parseGeometry, type Geometry } from "@/lib/floorplan/geometry";
import type { Point, Wall } from "@/lib/workspace/types";

export const MAX_SVG_BYTES = 1024 * 1024;
const MAX_NODES = 5000;
const MAX_DEPTH = 32;
const MAX_WALLS = 2000;
const MAX_ATTRIBUTES = 32;
const MAX_TOKENS = 10000;
const MAX_TRANSFORMS = 64;
const MAX_NUMBER = 1e9;
const MAX_TRANSFORM_NUMBER = 1e6;
const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const lengthPattern = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?:px)?$/;
const namePattern = /^[A-Za-z_][A-Za-z0-9_.:-]*/;
const whitespace = (char: string | undefined) => char === " " || char === "\t" || char === "\n" || char === "\r";
function trim(value: string): string {
  let start = 0, end = value.length;
  while (start < end && whitespace(value[start])) start++;
  while (end > start && whitespace(value[end - 1])) end--;
  return value.slice(start, end);
}
const short = (value: string) => value.slice(0, 40);

type Matrix = [number, number, number, number, number, number];
type Token = string | number;
type Attributes = Map<string, string>;
type Frame = { name: string; matrix: Matrix };
type Viewport = { x: number; y: number; width: number; height: number };
const identity: Matrix = [1, 0, 0, 1, 0, 0];

function fail(message: string): never { throw new Error(`SVG: ${message}`); }

function numberValue(value: string, context: string): number {
  const result = Number(value);
  if (!Number.isFinite(result) || Math.abs(result) > MAX_NUMBER)
    fail(`${context}: Zahlen müssen endlich und höchstens ±${MAX_NUMBER} sein.`);
  return result;
}

function length(value: string, context: string): number {
  const match = lengthPattern.exec(trim(value));
  if (!match) fail(`${context}: nur einheitenlose Zahlen oder px sind erlaubt.`);
  return numberValue(match[1], context);
}

function tokens(value: string, commands: boolean, context: string): Token[] {
  const result: Token[] = [];
  let index = 0, previous: "number" | "command" | null = null, comma = false;
  while (index < value.length) {
    const before = index;
    while (whitespace(value[index])) index++;
    const spaced = index > before;
    if (index === value.length) break;
    const char = value[index];
    if (char === ",") {
      if (previous !== "number" || comma) fail(`${context}: ungültiges Komma.`);
      comma = true; index++;
      continue;
    }
    if (/[A-Za-z]/.test(char)) {
      if (!commands || comma) fail(`${context}: ungültige Zahlenliste.`);
      if (!/[MmLlHhVvZz]/.test(char))
        fail(`Pfadbefehl „${char}“ wird nicht unterstützt; nur M, L, H, V und Z sind erlaubt.`);
      result.push(char); index++; previous = "command";
    } else {
      const match = numberPattern.exec(value.slice(index));
      if (!match) fail(`${context}: ungültige Zahl oder unbekanntes Zeichen.`);
      if (previous === "number" && !spaced && !comma && (!commands || !/[+\-.]/.test(char)))
        fail(`${context}: Zahlen benötigen eine Trennung.`);
      result.push(numberValue(match[0], context));
      index += match[0].length; previous = "number"; comma = false;
    }
    if (result.length > MAX_TOKENS) fail(`${context}: zu viele Zahlen oder Pfadbefehle.`);
  }
  if (comma) fail(`${context}: nach einem Komma fehlt eine Zahl.`);
  return result;
}

function numbers(value: string, context: string): number[] {
  return tokens(value, false, context) as number[];
}

function multiply(left: Matrix, right: Matrix): Matrix {
  const [a, b, c, d, e, f] = left, [g, h, i, j, k, l] = right;
  const result: Matrix = [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
  if (!result.every(Number.isFinite)) fail("Transformation ergibt nicht-endliche Werte.");
  const max = Math.max(...result.slice(0, 4).map(Math.abs));
  if (max === 0 || Math.abs((result[0] / max) * (result[3] / max) - (result[1] / max) * (result[2] / max)) < 1e-12)
    fail("Nicht invertierbare oder nahezu singuläre Transformation wird nicht unterstützt.");
  return result;
}

function transforms(value: string): Matrix {
  let index = 0, count = 0, result = identity, needsTransform = false;
  while (index < value.length) {
    const before = index;
    while (whitespace(value[index])) index++;
    const spaced = index > before;
    if (index === value.length) break;
    if (value[index] === ",") {
      if (!count || needsTransform) fail("Ungültiges Komma in transform.");
      needsTransform = true; index++;
      continue;
    }
    if (count && !needsTransform && !spaced) fail("Transformationen benötigen eine Trennung.");
    const match = /^[A-Za-z]+/.exec(value.slice(index));
    if (!match) fail("Ungültige transform-Liste.");
    const name = match[0]; index += name.length;
    while (whitespace(value[index])) index++;
    if (value[index] !== "(") fail(`Transformation „${short(name)}“ benötigt Klammern.`);
    const end = value.indexOf(")", ++index);
    if (end < 0) fail("Transformation hat keine schließende Klammer.");
    const args = numbers(value.slice(index, end), `Transformation ${short(name)}`);
    if (args.some(n => Math.abs(n) > MAX_TRANSFORM_NUMBER))
      fail(`Transformationswerte dürfen höchstens ±${MAX_TRANSFORM_NUMBER} betragen.`);
    index = end + 1; count++; needsTransform = false;
    if (count > MAX_TRANSFORMS) fail(`Mehr als ${MAX_TRANSFORMS} Transformationen pro Element sind nicht erlaubt.`);
    let matrix: Matrix;
    if (name === "matrix" && args.length === 6) {
      matrix = args as Matrix;
    } else if (name === "translate" && (args.length === 1 || args.length === 2)) {
      matrix = [1, 0, 0, 1, args[0], args[1] ?? 0];
    } else if (name === "scale" && (args.length === 1 || args.length === 2)) {
      matrix = [args[0], 0, 0, args[1] ?? args[0], 0, 0];
    } else if (name === "rotate" && (args.length === 1 || args.length === 3)) {
      const angle = args[0] * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
      matrix = [cos, sin, -sin, cos, 0, 0];
      if (args.length === 3) {
        matrix = multiply(multiply([1, 0, 0, 1, args[1], args[2]], matrix), [1, 0, 0, 1, -args[1], -args[2]]);
      }
    } else if ((name === "skewX" || name === "skewY") && args.length === 1) {
      const angle = args[0] * Math.PI / 180;
      if (Math.abs(Math.cos(angle)) < 1e-12) fail(`${name} ist bei diesem Winkel nicht definiert.`);
      const skew = Math.tan(angle);
      matrix = name === "skewX" ? [1, 0, skew, 1, 0, 0] : [1, skew, 0, 1, 0, 0];
    } else {
      fail(`Transformation „${short(name)}“ oder ihre Parameter werden nicht unterstützt.`);
    }
    result = multiply(result, matrix);
  }
  if (!count || needsTransform) fail("Leere oder unvollständige transform-Liste.");
  return result;
}

const presentation = new Set(["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "fill-rule"]);
const colors = new Set(["none", "black", "white", "red", "green", "blue", "gray", "grey", "silver", "yellow", "orange", "brown", "teal", "purple", "navy", "lime", "aqua", "maroon", "olive", "fuchsia"]);

function checkPresentation(name: string, raw: string): void {
  const value = trim(raw);
  if (name === "fill" || name === "stroke") {
    const rgb = /^rgb\([ \t\r\n]*(\d{1,3}%?)[ \t\r\n]*,[ \t\r\n]*(\d{1,3}%?)[ \t\r\n]*,[ \t\r\n]*(\d{1,3}%?)[ \t\r\n]*\)$/i.exec(value);
    const validRgb = rgb && rgb.slice(1).every(component => Number(component.replace("%", "")) <= (component.endsWith("%") ? 100 : 255));
    if (!colors.has(value.toLowerCase()) && !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) && !validRgb)
      fail(`${name}: nur einfache statische Farben ohne Ressourcenreferenzen sind erlaubt.`);
  } else if (name === "stroke-width") {
    if (length(value, name) < 0) fail("stroke-width darf nicht negativ sein.");
  } else if (name === "stroke-miterlimit") {
    if (!lengthPattern.test(value) || value.endsWith("px") || numberValue(value, name) < 1)
      fail("stroke-miterlimit muss eine Zahl ab 1 sein.");
  } else if (name === "stroke-linecap" && !["butt", "round", "square"].includes(value)) {
    fail("Nicht unterstütztes stroke-linecap.");
  } else if (name === "stroke-linejoin" && !["miter", "round", "bevel"].includes(value)) {
    fail("Nicht unterstütztes stroke-linejoin.");
  } else if (name === "fill-rule" && !["nonzero", "evenodd"].includes(value)) {
    fail("Nicht unterstütztes fill-rule.");
  }
}

function checkAttributes(name: string, attrs: Attributes, specific: string[]): void {
  const allowed = new Set(["id", "style", ...presentation, ...specific]);
  for (const [attribute, value] of attrs) {
    if (!allowed.has(attribute)) fail(`Attribut „${short(attribute)}“ an <${short(name)}> wird nicht unterstützt.`);
    if (attribute === "id" && value.length > 256) fail("SVG-ID ist zu lang.");
    if (presentation.has(attribute)) checkPresentation(attribute, value);
    if (attribute === "style") {
      const seen = new Set<string>();
      for (const item of value.split(";")) {
        const declaration = trim(item);
        if (!declaration) continue;
        const colon = declaration.indexOf(":");
        const property = colon < 0 ? "" : trim(declaration.slice(0, colon));
        const propertyValue = colon < 0 ? "" : trim(declaration.slice(colon + 1));
        if (!/^[a-z-]+$/.test(property) || !propertyValue || /[\r\n\u2028\u2029]/.test(propertyValue) ||
          !presentation.has(property) || seen.has(property))
          fail("style enthält eine nicht unterstützte, doppelte oder unsichere CSS-Eigenschaft.");
        seen.add(property);
        checkPresentation(property, propertyValue);
      }
    }
  }
}

function readName(text: string, index: number): [string, number] {
  const match = namePattern.exec(text.slice(index));
  if (!match) fail("Ungültiger XML-Element- oder Attributname.");
  return [match[0], index + match[0].length];
}

function tag(text: string, start: number): { name: string; attrs: Attributes; closing: boolean; empty: boolean; end: number } {
  let index = start + 1;
  const closing = text[index] === "/";
  if (closing) index++;
  const [name, afterName] = readName(text, index);
  index = afterName;
  const attrs: Attributes = new Map();
  while (index < text.length) {
    const before = index;
    while (whitespace(text[index])) index++;
    const spaced = index > before;
    if (text[index] === ">") return { name, attrs, closing, empty: false, end: index + 1 };
    if (!closing && text[index] === "/" && text[index + 1] === ">")
      return { name, attrs, closing, empty: true, end: index + 2 };
    if (closing || !spaced) fail(`Ungültiges XML-Tag <${short(name)}>.`);
    const [attribute, afterAttribute] = readName(text, index);
    index = afterAttribute;
    while (whitespace(text[index])) index++;
    if (text[index++] !== "=") fail(`Attribut „${short(attribute)}“ benötigt einen Wert.`);
    while (whitespace(text[index])) index++;
    const quote = text[index++];
    if (quote !== '"' && quote !== "'") fail(`Attribut „${short(attribute)}“ benötigt Anführungszeichen.`);
    const end = text.indexOf(quote, index);
    if (end < 0) fail(`Attribut „${short(attribute)}“ ist nicht abgeschlossen.`);
    const value = text.slice(index, end);
    if (value.includes("<") || value.includes("&")) fail("XML-Entities und Markup in Attributen sind nicht erlaubt.");
    if (attrs.has(attribute)) fail(`Doppeltes Attribut „${short(attribute)}“.`);
    attrs.set(attribute, value); index = end + 1;
    if (attrs.size > MAX_ATTRIBUTES) fail(`Mehr als ${MAX_ATTRIBUTES} Attribute pro Element sind nicht erlaubt.`);
  }
  return fail(`XML-Tag <${short(name)}> ist nicht abgeschlossen.`);
}

function validateXmlCharacters(text: string): void {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 0xfffd || code === 0xfffe || code === 0xffff)
      fail("Ungültige Zeichen oder ungültige UTF-8-Kodierung.");
    if (code >= 0xd800 && code <= 0xdbff) {
      const low = text.charCodeAt(++index);
      if (!(low >= 0xdc00 && low <= 0xdfff)) fail("Ungültiges Unicode-Zeichen.");
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      fail("Ungültiges Unicode-Zeichen.");
    }
  }
}

function viewport(attrs: Attributes): Viewport {
  checkAttributes("svg", attrs, ["xmlns", "version", "viewBox", "width", "height", "preserveAspectRatio"]);
  if (attrs.has("xmlns") && attrs.get("xmlns") !== "http://www.w3.org/2000/svg") fail("Unbekannter SVG-Namensraum.");
  if (attrs.has("version") && !["1.1", "2", "2.0"].includes(attrs.get("version")!)) fail("Nicht unterstützte SVG-Version.");
  const aspect = attrs.get("preserveAspectRatio");
  if (aspect !== undefined && !/^x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:[ \t\r\n]+meet)?$/.test(trim(aspect)))
    fail("preserveAspectRatio unterstützt nur proportionale meet-Ausrichtung, nicht none oder slice.");
  const width = attrs.has("width") ? length(attrs.get("width")!, "SVG-Breite") : undefined;
  const height = attrs.has("height") ? length(attrs.get("height")!, "SVG-Höhe") : undefined;
  if ((width !== undefined && width <= 0) || (height !== undefined && height <= 0))
    fail("SVG-Breite und -Höhe müssen positiv sein.");
  if (attrs.has("viewBox")) {
    const values = numbers(attrs.get("viewBox")!, "viewBox");
    if (values.length !== 4 || values[2] <= 0 || values[3] <= 0) fail("viewBox benötigt x, y und positive Breite und Höhe.");
    return { x: values[0], y: values[1], width: values[2], height: values[3] };
  }
  if (width === undefined || height === undefined) fail("Eine viewBox oder numerische width und height sind erforderlich.");
  return { x: 0, y: 0, width, height };
}

function point(matrix: Matrix, value: Point): Point {
  const result = { x: matrix[0] * value.x + matrix[2] * value.y + matrix[4], y: matrix[1] * value.x + matrix[3] * value.y + matrix[5] };
  if (!Number.isFinite(result.x) || !Number.isFinite(result.y)) fail("Transformation ergibt nicht-endliche Koordinaten.");
  return result;
}

function axisTolerance(origin: number, extent: number): number {
  // Large offsets must not make rounding slack significant relative to the axis extent.
  return Math.min(256 * Number.EPSILON * Math.max(Math.abs(origin), Math.abs(origin + extent), extent), extent * 1e-12);
}

function paths(data: string, add: (from: Point, to: Point) => void): void {
  const values = tokens(data, true, "Pfad");
  let index = 0, command: string | null = null, current = { x: 0, y: 0 }, start = current, started = false, segments = 0;
  while (index < values.length) {
    if (typeof values[index] === "string") {
      command = values[index++] as string;
      if (command.toLowerCase() === "z") {
        if (!started) fail("Pfad muss mit M beginnen.");
        if (current.x !== start.x || current.y !== start.y) { add(current, start); segments++; }
        current = start; command = null;
        continue;
      }
    }
    if (!command) fail("Pfad benötigt einen Befehl.");
    const kind: string = command.toLowerCase();
    const relative: boolean = command === kind;
    if (!started && kind !== "m") fail("Pfad muss mit M beginnen.");
    const count = kind === "m" || kind === "l" ? 2 : 1;
    const args = values.slice(index, index + count);
    if (args.length !== count || args.some(value => typeof value !== "number"))
      fail(`Pfadbefehl ${command} hat unvollständige Koordinaten.`);
    index += count;
    const [first, second] = args as number[];
    let next: Point;
    if (kind === "h") next = { x: relative ? current.x + first : first, y: current.y };
    else if (kind === "v") next = { x: current.x, y: relative ? current.y + first : first };
    else next = { x: relative ? current.x + first : first, y: relative ? current.y + second : second };
    if (kind === "m") { current = next; start = next; started = true; command = relative ? "l" : "L"; }
    else { add(current, next); segments++; current = next; }
  }
  if (!segments) fail("Pfad enthält keine geradlinigen Segmente.");
}

function element(name: string, attrs: Attributes, parent: Matrix, add: (from: Point, to: Point, matrix: Matrix) => void): Matrix {
  const geometryAttributes: Record<string, string[]> = {
    g: [], line: ["x1", "y1", "x2", "y2"], polyline: ["points"], polygon: ["points"],
    rect: ["x", "y", "width", "height", "rx", "ry"], path: ["d"],
  };
  if (!Object.hasOwn(geometryAttributes, name)) fail(`Element <${short(name)}> wird nicht unterstützt.`);
  checkAttributes(name, attrs, ["transform", ...geometryAttributes[name]]);
  const matrix = attrs.has("transform") ? multiply(parent, transforms(attrs.get("transform")!)) : parent;
  const edge = (from: Point, to: Point) => add(from, to, matrix);
  const coordinate = (attribute: string, fallback = 0) => attrs.has(attribute) ? length(attrs.get(attribute)!, attribute) : fallback;
  if (name === "line") {
    edge({ x: coordinate("x1"), y: coordinate("y1") }, { x: coordinate("x2"), y: coordinate("y2") });
  } else if (name === "rect") {
    if (!attrs.has("width") || !attrs.has("height")) fail("rect benötigt width und height.");
    const rx = attrs.has("rx") ? coordinate("rx") : undefined;
    const ry = attrs.has("ry") ? coordinate("ry") : undefined;
    if ((rx !== undefined && rx < 0) || (ry !== undefined && ry < 0)) fail("rect-Radien dürfen nicht negativ sein.");
    if ((rx ?? ry ?? 0) !== 0 && (ry ?? rx ?? 0) !== 0) fail("Abgerundete Rechtecke werden nicht unterstützt.");
    const x = coordinate("x"), y = coordinate("y"), width = coordinate("width"), height = coordinate("height");
    if (width <= 0 || height <= 0) fail("rect benötigt positive Breite und Höhe.");
    const vertices = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
    vertices.forEach((vertex, index) => edge(vertex, vertices[(index + 1) % vertices.length]));
  } else if (name === "polyline" || name === "polygon") {
    if (!attrs.has("points")) fail(`${name} benötigt points.`);
    const values = numbers(attrs.get("points")!, `${name} points`);
    if (values.length % 2 !== 0 || values.length < (name === "polygon" ? 6 : 4))
      fail(`${name} benötigt vollständige Koordinatenpaare.`);
    const vertices: Point[] = [];
    for (let index = 0; index < values.length; index += 2) vertices.push({ x: values[index], y: values[index + 1] });
    for (let index = 1; index < vertices.length; index++) edge(vertices[index - 1], vertices[index]);
    const last = vertices[vertices.length - 1], first = vertices[0];
    if (name === "polygon" && (last.x !== first.x || last.y !== first.y)) edge(last, first);
  } else if (name === "path") {
    if (!attrs.has("d")) fail("path benötigt d.");
    paths(attrs.get("d")!, edge);
  }
  return matrix;
}

/** Parses a deliberately restricted XML/SVG subset as data, without creating a DOM or loading resources. */
export function parseSvgWallProposal(text: string, scaleMPerUnit: number): Geometry {
  if (text.length > MAX_SVG_BYTES || new TextEncoder().encode(text).byteLength > MAX_SVG_BYTES)
    fail("Dateien dürfen höchstens 1 MiB groß sein.");
  if (!Number.isFinite(scaleMPerUnit) || scaleMPerUnit <= 0) fail("Ungültiger Maßstab.");
  validateXmlCharacters(text);
  let index = text.charCodeAt(0) === 0xfeff ? 1 : 0, nodes = 0, rootSeen = false, rootClosed = false;
  const stack: Frame[] = [], walls: Wall[] = [], segments = new Set<string>();
  let bounds: Viewport | null = null;
  if (text.startsWith("<?xml", index)) {
    const end = text.indexOf("?>", index);
    if (end < 0 || !/^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"1\.0"|'1\.0')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"[Uu][Tt][Ff]-8"|'[Uu][Tt][Ff]-8'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)'))?[ \t\r\n]*\?>$/.test(text.slice(index, end + 2)))
      fail("Nur XML 1.0 mit UTF-8 wird unterstützt.");
    index = end + 2;
  }
  const add = (from: Point, to: Point, matrix: Matrix) => {
    if (walls.length >= MAX_WALLS) fail(`Mehr als ${MAX_WALLS} Wandsegmente sind nicht erlaubt.`);
    const a = point(matrix, from), b = point(matrix, to), box = bounds!;
    const toleranceX = axisTolerance(box.x, box.width), toleranceY = axisTolerance(box.y, box.height);
    const inside = (p: Point) => p.x >= box.x - toleranceX && p.x <= box.x + box.width + toleranceX && p.y >= box.y - toleranceY && p.y <= box.y + box.height + toleranceY;
    if (!inside(a) || !inside(b)) fail("Geometrie außerhalb der viewBox bzw. des SVG-Ausschnitts wird nicht unterstützt.");
    const forward = [a.x, a.y, b.x, b.y].join(","), reverse = [b.x, b.y, a.x, a.y].join(",");
    if (segments.has(forward) || segments.has(reverse)) fail("Doppeltes Wandsegment erkannt (auch in Gegenrichtung). Bitte identische SVG-Kanten entfernen.");
    segments.add(forward);
    walls.push({ id: crypto.randomUUID(), x1: a.x, y1: a.y, x2: b.x, y2: b.y, thicknessM: 0.15, heightM: null });
  };
  while (index < text.length) {
    while (whitespace(text[index])) index++;
    if (index === text.length) break;
    if (++nodes > MAX_NODES) fail(`Mehr als ${MAX_NODES} XML-Knoten sind nicht erlaubt.`);
    if (text.startsWith("<!--", index)) {
      const end = text.indexOf("-->", index + 4);
      const comment = text.slice(index + 4, end);
      if (end < 0 || comment.includes("--") || comment.endsWith("-")) fail("Ungültiger XML-Kommentar.");
      index = end + 3; continue;
    }
    if (text.startsWith("<!", index) || text.startsWith("<?", index))
      fail("DOCTYPE, Entities, CDATA und Verarbeitungsanweisungen sind nicht erlaubt.");
    if (text[index] !== "<") fail("Text und andere Inhalte außerhalb der unterstützten Vektorelemente sind nicht erlaubt.");
    const parsed = tag(text, index); index = parsed.end;
    if (parsed.closing) {
      if (!stack.length || stack[stack.length - 1].name !== parsed.name) fail("XML-Tags sind nicht korrekt verschachtelt.");
      stack.pop();
      if (!stack.length) rootClosed = true;
      continue;
    }
    if (rootClosed || (rootSeen && !stack.length)) fail("Genau ein SVG-Wurzelelement ist erforderlich.");
    if (stack.length + 1 > MAX_DEPTH) fail(`SVG-Verschachtelung ist auf ${MAX_DEPTH} Ebenen begrenzt.`);
    let matrix = identity;
    if (!stack.length) {
      if (parsed.name !== "svg" || rootSeen) fail("Ein svg-Wurzelelement ist erforderlich.");
      rootSeen = true; bounds = viewport(parsed.attrs);
    } else {
      const parent = stack[stack.length - 1];
      if (parent.name !== "svg" && parent.name !== "g") fail("Vektorelemente dürfen keine Kindelemente enthalten.");
      matrix = element(parsed.name, parsed.attrs, parent.matrix, add);
    }
    if (!parsed.empty) stack.push({ name: parsed.name, matrix });
    else if (!stack.length) rootClosed = true;
  }
  if (!rootSeen || !rootClosed || stack.length) fail("SVG ist leer oder XML-Tags sind nicht abgeschlossen.");
  if (!walls.length) fail("Keine unterstützten Wandsegmente gefunden.");
  return parseGeometry({ version: 1, walls, openings: [] }, scaleMPerUnit);
}
