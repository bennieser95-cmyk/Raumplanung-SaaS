// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAX_DXF_BYTES, parseDxfWallProposal } from "@/lib/floorplan/dxf-import";

type Pair = [number, string | number];
const text = (pairs: Pair[]) => pairs.map(([code, value]) => `${code}\n${value}\n`).join("");
const dxf = (entities: Pair[]) => text([
  [0, "SECTION"], [2, "HEADER"], [9, "$INSUNITS"], [70, 4], [0, "ENDSEC"],
  [0, "SECTION"], [2, "ENTITIES"], ...entities, [0, "ENDSEC"], [0, "EOF"],
]);
const line = (x1: string | number, y1: string | number, x2: string | number, y2: string | number, extra: Pair[] = []): Pair[] =>
  [[0, "LINE"], [100, "AcDbEntity"], [8, "Walls"], [100, "AcDbLine"], [10, x1], [20, y1], [11, x2], [21, y2], ...extra];
const polyline = (points: [number, number][], closed = false, extra: Pair[] = []): Pair[] =>
  [[0, "LWPOLYLINE"], [100, "AcDbPolyline"], [90, points.length], [70, closed ? 1 : 0],
    ...points.flatMap(([x, y]): Pair[] => [[10, x], [20, y]]), ...extra];
const coordinates = (content: string, scale = 1) =>
  parseDxfWallProposal(content, scale).walls.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]);

describe("restricted local DXF wall proposals", () => {
  it("extracts LINE and open/closed LWPOLYLINE segments and reverses the CAD Y axis", () => {
    const proposal = parseDxfWallProposal(dxf([
      ...line(-5, 2, 0, 2, [[30, 0], [31, 0], [210, 0], [220, 0], [230, 1]]),
      ...polyline([[0, 0], [4, 0], [4, 3]], true),
      ...polyline([[8, -2], [9, -2], [9, -3]]),
    ]), 0.1);
    expect(proposal.walls.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2])).toEqual([
      [-5, -2, 0, -2],
      [0, -0, 4, -0], [4, -0, 4, -3], [4, -3, 0, -0],
      [8, 2, 9, 2], [9, 2, 9, 3],
    ]);
    expect(new Set(proposal.walls.map(wall => wall.id)).size).toBe(6);
    expect(proposal.walls.every(wall => wall.thicknessM === 0.15 && wall.heightM === null)).toBe(true);
    expect(proposal.openings).toEqual([]);
  });

  it("does not add an extra closing wall when the first point is repeated", () => {
    expect(coordinates(dxf(polyline([[0, 0], [2, 0], [0, 2], [0, 0]], true)))).toHaveLength(3);
  });

  it("accepts CRLF, zero widths and the documented polyline flag", () => {
    const content = dxf([
      [0, "LWPOLYLINE"], [90, 2], [70, 128], [38, 0], [43, 0],
      [10, 0], [20, 0], [40, 0], [41, 0], [42, 0], [91, 1],
      [10, 10], [20, 0],
    ]).replace(/\n/g, "\r\n");
    expect(coordinates(content)).toHaveLength(1);
  });

  it.each([
    ["identical", [...line(0, 0, 10, 0), ...line(0, 0, 10, 0)]],
    ["reversed", [...line(0, 0, 10, 0), ...line(10, 0, 0, 0)]],
    ["a polyline and a line", [...polyline([[0, 0], [10, 0]]), ...line(10, 0, 0, 0)]],
  ])("rejects %s segments instead of overlapping walls", (_description, entities) => {
    expect(() => parseDxfWallProposal(dxf(entities), 1)).toThrow("Doppeltes Wandsegment");
  });

  it.each([
    ["partial overlap", [...line(0, 0, 10, 0), ...line(15, 0, 5, 0)]],
    ["contained segment", [...line(0, 0, 0, 10), ...polyline([[0, 2], [0, 8]])]],
    ["diagonal overlap", [...polyline([[0, 0], [10, 10]]), ...line(5, 5, 15, 15)]],
    ["decimal diagonal overlap", [...line(0.1, 0.2, 1.1, 1.2), ...line(0.3, 0.4, 0.8, 0.9)]],
    ["decimal polyline overlap", [...polyline([[0.1, 0.2], [1.1, 1.2]]), ...line(0.8, 0.9, 0.3, 0.4)]],
    ["small decimal coordinates", [...line("1e-6", "2e-6", "11e-6", "12e-6"), ...line("8e-6", "9e-6", "3e-6", "4e-6")]],
    ["large translated coordinates", [...line(99990.1, 99990.2, 99991.1, 99991.2), ...line(99990.3, 99990.4, 99990.8, 99990.9)]],
  ])("rejects %s instead of overlapping walls", (_description, entities) => {
    expect(() => parseDxfWallProposal(dxf(entities), 10000)).toThrow("Überlappende Wandsegmente");
  });

  it("accepts very close but distinct diagonal lines without changing their coordinates", () => {
    const entities = [...line(0.1, 0.2, 1.1, 1.2), ...line(0.3, 0.400000000001, 0.8, 0.900000000001)];
    expect(coordinates(dxf(entities))).toEqual([
      [0.1, -0.2, 1.1, -1.2], [0.3, -0.400000000001, 0.8, -0.900000000001],
    ]);
  });

  it.each([
    ["small", [...line("1e-6", "2e-6", "11e-6", "12e-6"), ...line("3e-6", "4.000000001e-6", "8e-6", "9.000000001e-6")], 10000],
    ["large", [...line(99990.1, 99990.2, 99991.1, 99991.2), ...line(99990.3, 99990.400001, 99990.8, 99990.900001)], 1],
  ])("accepts close, distinct lines at %s coordinates", (_name, entities, scale) => {
    expect(coordinates(dxf(entities), scale)).toHaveLength(2);
  });

  it("accepts representably distinct lines a single floating-point step apart in either order", () => {
    const first = line(0, 0, 1, 1);
    const second = line(0.25, 0.25000000000000006, 0.75, 0.7500000000000001);
    expect(coordinates(dxf([...first, ...second]))).toHaveLength(2);
    expect(coordinates(dxf([...second, ...first]))).toHaveLength(2);
  });

  it("allows decimal segments meeting at an endpoint, including reversed directions", () => {
    expect(coordinates(dxf([
      ...line(0.1, 0.2, 1.1, 1.2), ...line(2.1, 2.2, 1.1, 1.2),
    ]))).toHaveLength(2);
  });

  it("reports when distinct decimal segments collapse to the same floating-point geometry", () => {
    expect(() => parseDxfWallProposal(dxf([
      ...line(0, 1, 10, 1), ...line(0, "1.00000000000000001", 10, "1.00000000000000001"),
    ]), 1)).toThrow("nicht unterscheidbar");
    expect(() => parseDxfWallProposal(dxf([
      ...line(0, 0, 10, 10), ...line(2, "2.00000000000000001", 8, "8.00000000000000001"),
    ]), 1)).toThrow("nicht unterscheidbar");
  });

  it("reports excessive precision rather than guessing collinearity", () => {
    expect(() => parseDxfWallProposal(dxf([
      ...line(0, 0, 10, 0), ...line(2, "1e-1000000", 8, "1e-1000000"),
    ]), 1)).toThrow("Koordinatenpräzision");
  });

  it("allows segments that meet at an endpoint, cross, or run in parallel", () => {
    expect(coordinates(dxf([
      ...line(0, 0, 10, 0), ...line(10, 0, 20, 0),
      ...line(5, -5, 5, 5), ...line(0, 1, 10, 1),
    ]))).toHaveLength(4);
  });

  it.each(["ARC", "CIRCLE", "INSERT", "TEXT", "POLYLINE", "SPLINE"])(
    "rejects unsupported %s instead of silently importing a partial floor",
    kind => expect(() => parseDxfWallProposal(dxf([...line(0, 0, 10, 0), [0, kind]]), 1)).toThrow(kind),
  );

  it.each([
    ["curved vertices", polyline([[0, 0], [10, 0]], false, [[42, 0.5]]), "Gebogene"],
    ["segment width", polyline([[0, 0], [10, 0]], false, [[40, 0.2]]), "breite"],
    ["constant width", polyline([[0, 0], [10, 0]], false, [[43, 0.2]]), "Breite"],
    ["elevation", polyline([[0, 0], [10, 0]], false, [[38, 1]]), "Höhenlage"],
    ["3D line", line(0, 0, 10, 0, [[31, 1]]), "3D-Linien"],
    ["extrusion", line(0, 0, 10, 0, [[210, 0], [220, 1], [230, 0]]), "Extrusionsrichtung"],
    ["incomplete extrusion", line(0, 0, 10, 0, [[230, 1]]), "Extrusionsrichtung"],
    ["thickness", line(0, 0, 10, 0, [[39, 1]]), "3D-Dicke"],
    ["paper space", line(0, 0, 10, 0, [[67, 1]]), "Modellbereich"],
    ["hidden entity", line(0, 0, 10, 0, [[60, 1]]), "Unsichtbare"],
    ["unsupported group", line(0, 0, 10, 0, [[12, 1]]), "Gruppencode 12"],
  ])("rejects %s", (_description, entities, message) => {
    expect(() => parseDxfWallProposal(dxf(entities), 1)).toThrow(message);
  });

  it.each([
    ["missing coordinate", [[0, "LINE"], [10, 0], [20, 0], [11, 10]] as Pair[]],
    ["duplicate coordinate", line(0, 0, 10, 0, [[10, 3]])],
    ["invalid number", [[0, "LINE"], [10, "NaN"], [20, 0], [11, 10], [21, 0]] as Pair[]],
    ["wrong vertex count", [[0, "LWPOLYLINE"], [90, 3], [10, 0], [20, 0], [10, 10], [20, 0]] as Pair[]],
    ["missing Y", [[0, "LWPOLYLINE"], [90, 2], [10, 0], [10, 10], [20, 0]] as Pair[]],
    ["unsupported flags", [[0, "LWPOLYLINE"], [90, 2], [70, 2], [10, 0], [20, 0], [10, 10], [20, 0]] as Pair[]],
    ["large unsupported flags", [[0, "LWPOLYLINE"], [90, 2], [70, 4294967296], [10, 0], [20, 0], [10, 10], [20, 0]] as Pair[]],
    ["zero length", line(1, 1, 1, 1)],
    ["out-of-bounds coordinates", line(0, 0, 100001, 0)],
  ])("rejects %s", (_description, entities) => {
    expect(() => parseDxfWallProposal(dxf(entities), 1)).toThrow();
  });

  it("rejects incomplete or ambiguous sections, invalid encoding and binary input", () => {
    expect(() => parseDxfWallProposal(text([[0, "SECTION"], [2, "ENTITIES"], ...line(0, 0, 10, 0)]), 1)).toThrow("ENTITIES");
    expect(() => parseDxfWallProposal(dxf([]), 1)).toThrow("Keine unterstützten");
    expect(() => parseDxfWallProposal(`${dxf(line(0, 0, 10, 0))}0\nEOF\n`, 1)).toThrow("nach EOF");
    expect(() => parseDxfWallProposal("AutoCAD Binary DXF\0", 1)).toThrow("ASCII/UTF-8");
    expect(() => parseDxfWallProposal(`${dxf(line(0, 0, 10, 0))}\uFFFD`, 1)).toThrow("ASCII/UTF-8");
    expect(() => parseDxfWallProposal("0\nSECTION\n2", 1)).toThrow("paarweise");
  });

  it("enforces file size, segment count and the existing floor scale", () => {
    const basic = dxf(line(0, 0, 1, 0));
    const eof = "0\nEOF\n", prefix = basic.slice(0, -eof.length);
    const padding = "x".repeat(MAX_DXF_BYTES - prefix.length - `999\n\n${eof}`.length);
    const atSizeLimit = `${prefix}999\n${padding}\n${eof}`;
    expect(new TextEncoder().encode(atSizeLimit).byteLength).toBe(MAX_DXF_BYTES);
    expect(parseDxfWallProposal(atSizeLimit, 1).walls).toHaveLength(1);
    expect(() => parseDxfWallProposal(" ".repeat(MAX_DXF_BYTES + 1), 1)).toThrow("1 MiB");
    const tooMany = Array.from({ length: 2001 }, (_, index) => line(index, 0, index + 1, 0)).flat();
    expect(parseDxfWallProposal(dxf(tooMany.slice(0, 2000 * line(0, 0, 1, 0).length)), 1).walls).toHaveLength(2000);
    expect(() => parseDxfWallProposal(dxf(tooMany), 1)).toThrow("2000 Wandsegmente");
    const basePairs = basic.trimEnd().split("\n").length / 2;
    const comments = "999\nx\n".repeat(50000 - basePairs);
    expect(parseDxfWallProposal(comments + basic, 1).walls).toHaveLength(1);
    expect(() => parseDxfWallProposal(`999\nx\n${comments}${basic}`, 1)).toThrow("50000 Gruppencode");
    expect(() => parseDxfWallProposal(dxf(line(0, 0, 1, 0)), 0)).toThrow("Maßstab");
    expect(() => parseDxfWallProposal(dxf(line(0, 0, 0.001, 0)), 1)).toThrow("Länge");
  });
});
