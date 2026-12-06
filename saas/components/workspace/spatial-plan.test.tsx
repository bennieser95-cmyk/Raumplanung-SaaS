import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Floor, Space } from "@/lib/workspace/types";
import { SpatialPlan } from "./spatial-plan";

const floor: Floor = {
  id: "floor", locationId: "location", name: "EG", sortOrder: 0, scaleMPerUnit: 1,
  floorHeightM: 3, elevationM: 0, geometryVersion: 0,
  walls: [{ id: "wall", x1: 0, y1: 0, x2: 10, y2: 0, thicknessM: 0.2, heightM: 3 }],
  openings: [{ id: "door", wallId: "wall", kind: "door", offsetM: 2, widthM: 1, heightM: 2, sillHeightM: 0 }],
};
const space: Space = {
  id: "desk", floorId: "floor", zoneId: null, name: "Platz A", kind: "desk", capacity: 1,
  status: "active", polygon: [{ x: 2, y: -3 }, { x: 4, y: -3 }, { x: 3, y: -1 }],
  position: { x: 3, y: -2 }, amenities: [],
};

describe("Räumlicher Grundriss", () => {
  it("zeichnet Statuspunkte auch bei Überdeckung durch eine Wand sichtbar darüber", () => {
    render(<SpatialPlan floor={floor} spaces={[space]} stateFor={() => ({ color: "#b65a19", label: "Belegt" })} />);

    const graphic = screen.getByRole("img", { name: /Grundriss EG, räumliche Ansicht/ });
    const polygon = graphic.querySelector("polygon");
    const wall = graphic.querySelector("path");
    const marker = graphic.querySelector("circle");
    expect(polygon).not.toBeNull();
    expect(wall).toHaveAttribute("fill-rule", "evenodd");
    expect(wall?.getAttribute("d")?.match(/M /g)).toHaveLength(2);
    expect(marker).toHaveAttribute("cx", String(5 * 0.8660254));
    expect(marker).toHaveAttribute("cy", "0.5");
    expect(marker).toHaveAttribute("fill", "#b65a19");
    expect(marker?.parentElement?.querySelector("title")).toHaveTextContent("Platz A: Belegt");
    expect(polygon!.compareDocumentPosition(wall!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(wall!.compareDocumentPosition(marker!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("begrenzt Öffnungen auf die aktuelle Wandhöhe, ohne darüber zusätzliche Flächen zu zeichnen", () => {
    const changedFloor: Floor = {
      ...floor,
      floorHeightM: 2,
      walls: [{ ...floor.walls[0], heightM: null }],
      openings: [
        { ...floor.openings[0], kind: "window", sillHeightM: 1, heightM: 2 },
        { ...floor.openings[0], id: "higher", offsetM: 4, sillHeightM: 2, heightM: 1 },
      ],
    };
    render(<SpatialPlan floor={changedFloor} spaces={[space]} stateFor={() => ({ color: "#b65a19", label: "Belegt" })} />);

    const graphic = screen.getByRole("img", { name: /Grundriss EG, räumliche Ansicht/ });
    const warning = screen.getByRole("status");
    expect(warning).toHaveTextContent("Mindestens eine Öffnung ragt über die Wandhöhe hinaus oder reicht unter die Wand.");
    expect(warning).not.toHaveTextContent("ragt seitlich");
    expect(graphic).toHaveAccessibleDescription(/Mindestens eine Öffnung ragt über die Wandhöhe hinaus/);
    const subpaths = graphic.querySelector("path")!.getAttribute("d")!.split("M ").slice(1);
    expect(subpaths).toHaveLength(2);
    const coordinates = subpaths[1].match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    expect(coordinates[1]).toBeCloseTo(0); // sill at one metre
    expect(coordinates[3]).toBeCloseTo(0.5);
    expect(coordinates[5]).toBeCloseTo(-0.5); // top clipped at two metres
    expect(coordinates[7]).toBeCloseTo(-1);
    expect(graphic.querySelector("circle")).toHaveAttribute("fill", "#b65a19");
  });

  it("verwendet bei abweichendem Maßstab die explizite Wandhöhe als Öffnungsgrenze", () => {
    const changedFloor: Floor = {
      ...floor,
      scaleMPerUnit: 0.5,
      floorHeightM: 10,
      walls: [{ ...floor.walls[0], heightM: 2 }],
      openings: [{ ...floor.openings[0], kind: "window", sillHeightM: 1, heightM: 2 }],
    };
    render(<SpatialPlan floor={changedFloor} spaces={[]} stateFor={() => ({ color: "#b65a19", label: "Belegt" })} />);

    const wall = screen.getByRole("img").querySelector("path")!;
    const opening = wall.getAttribute("d")!.split("M ")[2];
    const coordinates = opening.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    expect(coordinates[1]).toBeCloseTo(0);
    expect(coordinates[3]).toBeCloseTo(1);
    expect(coordinates[5]).toBeCloseTo(-1);
    expect(coordinates[7]).toBeCloseTo(-2);
  });

  it("warnt bei seitlichem Überstand mit dem tatsächlichen Maßstab und erhält den Statuspunkt", () => {
    const changedFloor: Floor = {
      ...floor,
      scaleMPerUnit: 0.5,
      openings: [{ ...floor.openings[0], offsetM: 4.5, widthM: 1 }],
    };
    const { rerender } = render(<SpatialPlan floor={changedFloor} spaces={[space]} stateFor={() => ({ color: "#b65a19", label: "Belegt" })} />);

    expect(screen.getByRole("status")).toHaveTextContent("Mindestens eine Öffnung ragt seitlich über ihre Wand hinaus.");
    expect(screen.getByRole("status")).not.toHaveTextContent("ragt über die Wandhöhe hinaus");
    expect(screen.getByRole("img").querySelector("circle")).toHaveAttribute("fill", "#b65a19");

    rerender(<SpatialPlan floor={{ ...changedFloor, openings: [{ ...changedFloor.openings[0], offsetM: 4 }] }} spaces={[space]} stateFor={() => ({ color: "#b65a19", label: "Belegt" })} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("img")).not.toHaveAttribute("aria-describedby");
  });

  it("meldet fehlende Wände und links oder unten überstehende Öffnungen", () => {
    const changedFloor: Floor = {
      ...floor,
      openings: [
        { ...floor.openings[0], offsetM: -0.5, sillHeightM: -0.5 },
        { ...floor.openings[0], id: "missing", wallId: "unknown" },
      ],
    };
    render(<SpatialPlan floor={changedFloor} spaces={[]} stateFor={() => ({ color: "#b65a19", label: "Belegt" })} />);

    const warning = screen.getByRole("status");
    expect(warning).toHaveTextContent("ragt über die Wandhöhe hinaus oder reicht unter die Wand");
    expect(warning).toHaveTextContent("ragt seitlich");
    expect(warning).toHaveTextContent("fehlt die zugehörige Wand");
  });

  it("warnt nicht bei gültigen Öffnungen an Wandkanten und Rundungsabweichungen", () => {
    const changedFloor: Floor = {
      ...floor,
      walls: [{ ...floor.walls[0], x2: 0.3, heightM: 0.3 }],
      openings: [{ ...floor.openings[0], offsetM: 0.1, widthM: 0.2, sillHeightM: 0.1, heightM: 0.2 }],
    };
    render(<SpatialPlan floor={changedFloor} spaces={[]} stateFor={() => ({ color: "#b65a19", label: "Belegt" })} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
