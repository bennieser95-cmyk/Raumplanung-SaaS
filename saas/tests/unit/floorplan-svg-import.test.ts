// @vitest-environment node
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { MAX_SVG_BYTES, parseSvgWallProposal } from "@/lib/floorplan/svg-import";

const svg = (content: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200">${content}</svg>`;
const coordinates = (text: string, scale = 1) =>
  parseSvgWallProposal(text, scale).walls.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]);

describe("restricted SVG wall proposals", () => {
  it("extracts a typical drawing as validated straight wall segments", () => {
    const proposal = parseSvgWallProposal(`<?xml version="1.0" encoding="UTF-8"?>
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100px" height="100px">
        <!-- All geometry becomes a proposal, not wall recognition. -->
        <g style="fill:none;stroke:#333;stroke-width:2">
          <line x1="5" y1="5" x2="15" y2="5" />
          <polyline points="20,5 30,5 30,15" />
          <polygon points="40 5 50 5 50 15" />
          <rect x="60" y="5" width="10" height="10" />
          <path d="M5 30 h10 v10 l-10 0 z M30 30 L40 30 40 40 H30 V30" />
        </g>
      </svg>`, 0.1);
    expect(proposal.openings).toEqual([]);
    expect(proposal.walls.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2])).toEqual([
      [5, 5, 15, 5],
      [20, 5, 30, 5], [30, 5, 30, 15],
      [40, 5, 50, 5], [50, 5, 50, 15], [50, 15, 40, 5],
      [60, 5, 70, 5], [70, 5, 70, 15], [70, 15, 60, 15], [60, 15, 60, 5],
      [5, 30, 15, 30], [15, 30, 15, 40], [15, 40, 5, 40], [5, 40, 5, 30],
      [30, 30, 40, 30], [40, 30, 40, 40], [40, 40, 30, 40], [30, 40, 30, 30],
    ]);
    expect(new Set(proposal.walls.map(wall => wall.id)).size).toBe(18);
    expect(proposal.walls.every(wall => wall.thicknessM === 0.15 && wall.heightM === null)).toBe(true);
  });

  it("composes nested and ordered transforms in SVG coordinate order", () => {
    const result = coordinates(svg(`<g transform="translate(10,20) scale(2 3)">
      <line x1="1" y1="2" x2="3" y2="2" transform="rotate(90)" />
    </g>`))[0];
    [6, 23, 6, 29].forEach((value, index) => expect(result[index]).toBeCloseTo(value));
  });

  it("supports matrices, rotation about a center and both skews", () => {
    const result = coordinates(svg(`
      <line x1="5" y1="5" x2="7" y2="5" transform="rotate(90 5 5)" />
      <line x1="0" y1="0" x2="2" y2="0" transform="matrix(1 0 0 1 -3 4)" />
      <line x1="0" y1="2" x2="2" y2="2" transform="skewX(45)" />
      <line x1="2" y1="0" x2="2" y2="2" transform="skewY(45)" />
    `));
    [[5, 5, 5, 7], [-3, 4, -1, 4], [2, 2, 4, 2], [2, 2, 2, 4]].forEach((expected, row) =>
      expected.forEach((value, column) => expect(result[row][column]).toBeCloseTo(value)));
  });

  it("keeps viewBox user coordinates rather than guessing a viewport scale or origin", () => {
    const result = coordinates(`<svg width="200" height="100" viewBox="-10 -20 100 50">
      <line x1="-10" y1="-20" x2="0" y2="-20" />
    </svg>`);
    expect(result).toEqual([[-10, -20, 0, -20]]);
    expect(coordinates(`<svg width="30px" height="20"><line x1="0" y1="0" x2="30" y2="20" /></svg>`))
      .toEqual([[0, 0, 30, 20]]);
  });

  it("handles implicit line commands, relative subpaths and compact signed numbers", () => {
    expect(coordinates(svg(`<path d="M10 10 20 10 20 20 z m5 0 l5 0 v5 h-5 z M1e1-2 L2e1-2" />`))).toEqual([
      [10, 10, 20, 10], [20, 10, 20, 20], [20, 20, 10, 10],
      [15, 10, 20, 10], [20, 10, 20, 15], [20, 15, 15, 15], [15, 15, 15, 10],
      [10, -2, 20, -2],
    ]);
  });

  it("does not create an extra closing wall when the last vertex is already the first", () => {
    expect(coordinates(svg(`<polygon points="0,0 10,0 10,10 0,0" /><path d="M20 0 L30 0 L30 10 L20 0 Z" />`)))
      .toHaveLength(6);
  });

  it("imports rectangles with a zero corner radius on either axis as straight edges", () => {
    const expected = [[0, 0, 10, 0], [10, 0, 10, 10], [10, 10, 0, 10], [0, 10, 0, 0]];
    for (const radii of ['rx="0" ry="5"', 'rx="5" ry="0"', 'rx="0"', 'ry="0"']) {
      expect(coordinates(svg(`<rect width="10" height="10" ${radii}/>`))).toEqual(expected);
    }
    expect(coordinates(svg(`<g transform="translate(5 7)"><rect width="10" height="10" rx="0" ry="5"/></g>`)))
      .toEqual([[5, 7, 15, 7], [15, 7, 15, 17], [15, 17, 5, 17], [5, 17, 5, 7]]);
  });

  it.each(['rx="5"', 'ry="5"', 'rx="5" ry="5"'])(
    "rejects rounded rectangle radii (%s)",
    radii => {
      expect(() => parseSvgWallProposal(svg(`<rect width="10" height="10" ${radii}/>`), 1)).toThrow("Abgerundete");
    },
  );

  it.each(['rx="-1" ry="0"', 'rx="0" ry="-1"'])(
    "rejects negative rectangle radii even when the other radius is zero (%s)",
    radii => {
      expect(() => parseSvgWallProposal(svg(`<rect width="10" height="10" ${radii}/>`), 1)).toThrow("negativ");
    },
  );

  it("handles long XML whitespace without blocking or weakening style validation", () => {
    const spaces = " \t\r\n".repeat(8192);
    const parseWithinDeadline = (text: string) => runInNewContext("run()", {
      run: () => parseSvgWallProposal(text, 1),
    }, { timeout: 1500 });
    const valid = svg(`<line x2="10" style="${spaces};${spaces}stroke:${spaces}black${spaces};${spaces}"/>`);
    expect(parseWithinDeadline(valid).walls).toHaveLength(1);
    const invalid = svg(`<line x2="10" style="stroke:${spaces}url(https://invalid.example/a)"/>`);
    expect(() => parseWithinDeadline(invalid)).toThrow("Ressourcen");
    const multiline = svg(`<line x2="10" style="stroke:${spaces}black\ninvalid"/>`);
    expect(() => parseWithinDeadline(multiline)).toThrow("CSS-Eigenschaft");
  });

  it.each([
    ["same direction", `<line x2="10"/><line x2="10"/>`],
    ["reverse direction", `<line x2="10"/><line x1="10" x2="0"/>`],
    ["transformed coordinates", `<g transform="translate(5 7)"><line x2="10"/></g><line x1="15" y1="7" x2="5" y2="7"/>`],
    ["path and line", `<path d="M0 0 L10 0"/><line x1="10" x2="0"/>`],
    ["rectangle and line", `<rect width="10" height="10"/><line x1="10" x2="0"/>`],
    ["signed zero", `<line x1="-0" y1="-0" x2="10"/><line x1="10" x2="0"/>`],
  ])("rejects identical wall segments in %s", (_description, content) => {
    expect(() => parseSvgWallProposal(svg(content), 1)).toThrow("Doppeltes Wandsegment");
  });

  it("keeps adjacent and very close but different wall segments", () => {
    expect(coordinates(svg(`<line x2="10"/><line x1="10" x2="20"/><line y1=".000000001" x2="10" y2=".000000001"/>`)))
      .toHaveLength(3);
  });

  it.each([
    ["wide viewBox", `<svg width="1000000000" height="1" viewBox="0 0 1000000000 1"><line x2="100" y1="1.00005" y2="1.00005"/></svg>`],
    ["tall viewBox", `<svg viewBox="0 0 1 1000000000"><line x1="1.00005" x2="1.00005" y2="100"/></svg>`],
    ["negative boundary", `<svg viewBox="0 -1 1000000000 1"><line x2="100" y1="-1.00005" y2="-1.00005"/></svg>`],
    ["tiny height", `<svg viewBox="0 0 100 1e-12"><line x2="100" y1="1.00005e-12" y2="1.00005e-12"/></svg>`],
    ["large offset", `<svg viewBox="0 99998 100 1"><line x2="100" y1="99999.000000005" y2="99999.000000005"/></svg>`],
  ])("rejects segments outside the narrow axis of a %s", (_description, text) => {
    expect(() => parseSvgWallProposal(text, 1)).toThrow("außerhalb");
  });

  it("accepts boundary segments and tolerates transform roundoff on that axis", () => {
    expect(coordinates(`<svg viewBox="0 0 1000000000 1"><line x2="100" y1="1" y2="1"/></svg>`))
      .toEqual([[0, 1, 100, 1]]);
    const rotated = coordinates(`<svg viewBox="0 0 20 20"><line x1="0" y1="10" x2="10" y2="10" transform="rotate(180 5 5)"/></svg>`)[0];
    [10, 0, 0, 0].forEach((value, index) => expect(rotated[index]).toBeCloseTo(value));
  });

  it.each([
    ["<!DOCTYPE svg [<!ENTITY x SYSTEM 'file:///secret'>]><svg/>", "DOCTYPE"],
    ["<?xml-stylesheet href='https://invalid.example/a.css'?>", "XML"],
    [svg("<script>alert(1)</script>"), "script"],
    [svg("<foreignObject />"), "foreignObject"],
    [svg("<image href='https://invalid.example/image.png' />"), "image"],
    [svg("<use href='#other' />"), "use"],
    [svg("<style>line { stroke: red }</style>"), "style"],
    [svg("<line x2='10' onclick='alert(1)' />"), "onclick"],
    [svg("<line x2='10' xlink:href='https://invalid.example/' />"), "xlink:href"],
    [svg("<line x2='10' style='stroke:url(https://invalid.example/a)' />"), "Ressourcen"],
    [svg("<line x2='10' id='a&amp;b' />"), "Entities"],
    [svg("<line x2='10' /><g></svg>"), "verschachtelt"],
    [svg("<line x2='10' x2='20' />"), "Doppeltes Attribut"],
    [svg("<!--Ungültig---><line x2='10' />"), "Kommentar"],
    [svg("<line x2='10' />�"), "UTF-8"],
  ])("rejects unsafe or invalid XML without creating markup (%s)", (input, message) => {
    expect(() => parseSvgWallProposal(input, 1)).toThrow(message);
  });

  it.each([
    ["<circle cx='10' cy='10' r='5' />", "circle"],
    ["<text x='1' y='1'>Raum</text>", "text"],
    ["<rect width='10' height='10' rx='2' />", "Abgerundete"],
    ["<path d='M0 0 C1 1 2 2 3 3' />", "Pfadbefehl"],
    ["<path d='M0 0 A10 10 0 0 0 20 20' />", "Pfadbefehl"],
    ["<line x2='10' stroke-dasharray='1 2' />", "stroke-dasharray"],
    ["<g display='none'><line x2='10' /></g>", "display"],
    ["<line x2='10' style='opacity:0' />", "CSS"],
    ["<line x2='10%' />", "einheitenlose"],
    ["<line x2='10mm' />", "einheitenlose"],
    ["<line x2='10' transform='translate(1px)' />", "Zahlenliste"],
    ["<line x2='10' transform='scale(0)' />", "singuläre"],
    ["<line x2='10' transform='matrix(1 0 2 0 0 0)' />", "singuläre"],
    ["<line x2='10' transform='skewX(90)' />", "nicht definiert"],
    ["<line x2='10' transform='rotate(1turn)' />", "Zahlenliste"],
    ["<line x2='10' transform='translate(1)scale(2)' />", "Trennung"],
    ["<line x1='101' y1='0' x2='102' y2='0' />", "außerhalb"],
    ["<path d='M0 0 L10' />", "unvollständige"],
    ["<path d='M0 0 L10,,10' />", "Komma"],
    ["<polyline points='0-10 10-10' />", "Trennung"],
  ])("rejects unsupported or ambiguous geometry rather than returning a partial proposal (%s)", (content, message) => {
    expect(() => parseSvgWallProposal(svg(`<line x2="10" />${content}`), 1)).toThrow(message);
  });

  it("rejects ambiguous viewport sizing, scaling, clipping and SVG root transforms", () => {
    expect(() => parseSvgWallProposal(`<svg><line x2="10" /></svg>`, 1)).toThrow("viewBox");
    expect(() => parseSvgWallProposal(`<svg width="20mm" height="20"><line x2="10" /></svg>`, 1)).toThrow("einheitenlose");
    expect(() => parseSvgWallProposal(`<svg viewBox="0 0 20 20" preserveAspectRatio="none"><line x2="10" /></svg>`, 1)).toThrow("preserveAspectRatio");
    expect(() => parseSvgWallProposal(`<svg viewBox="0 0 20 20" transform="scale(2)"><line x2="10" /></svg>`, 1)).toThrow("transform");
    expect(() => parseSvgWallProposal(`<svg viewBox="0 0 20 20"><line x1="-1" x2="10" /></svg>`, 1)).toThrow("außerhalb");
  });

  it("uses the existing validator for scale, coordinate range and minimum wall length", () => {
    expect(() => parseSvgWallProposal(svg("<line x2='10' />"), 0)).toThrow("Maßstab");
    expect(() => parseSvgWallProposal(svg("<line x2='1' />"), 0.001)).toThrow("Länge");
    expect(() => parseSvgWallProposal(`<svg viewBox="0 0 200000 100"><line x2="100001" /></svg>`, 1)).toThrow("Koordinaten");
    expect(() => parseSvgWallProposal(svg("<line x2='1e309' />"), 1)).toThrow("endlich");
  });

  it("bounds UTF-8 bytes before parsing, including multibyte input", () => {
    expect(() => parseSvgWallProposal(" ".repeat(MAX_SVG_BYTES + 1), 1)).toThrow("1 MiB");
    expect(() => parseSvgWallProposal("é".repeat(MAX_SVG_BYTES / 2 + 1), 1)).toThrow("1 MiB");
  });

  it("bounds tags, nesting, transform lists and generated walls", () => {
    expect(() => parseSvgWallProposal(svg("<g/>".repeat(5001)), 1)).toThrow("5000");
    expect(() => parseSvgWallProposal(svg("<g>".repeat(32) + "<line x2='10' />" + "</g>".repeat(32)), 1)).toThrow("32");
    const attributes = Array.from({ length: 33 }, (_, index) => `a${index}="1"`).join(" ");
    expect(() => parseSvgWallProposal(svg(`<line ${attributes} />`), 1)).toThrow("32 Attribute");
    expect(() => parseSvgWallProposal(svg(`<g transform="${"translate(1) ".repeat(65)}"><line x2="10"/></g>`), 1)).toThrow("64");
    const points = Array.from({ length: 2002 }, (_, index) => `${index},0`).join(" ");
    expect(() => parseSvgWallProposal(`<svg viewBox="0 -1 3000 2"><polyline points="${points}"/></svg>`, 1)).toThrow("2000");
    expect(() => parseSvgWallProposal(svg(`<path d="${"M0 0 ".repeat(3334)}"/>`), 1)).toThrow("zu viele Zahlen");
  });
});
