import { describe, expect, it } from "vitest";
import type { Floor, Space } from "@/lib/workspace/types";
import { buildScene, type Scene } from "./build-scene";

const floor: Floor = {
  id: "floor", locationId: "location", name: "EG", sortOrder: 0,
  scaleMPerUnit: 1, floorHeightM: 3, elevationM: 0, geometryVersion: 0, walls: [], openings: [],
};
const space: Space = {
  id: "space", floorId: "floor", zoneId: null, name: "Platz",
  kind: "desk", capacity: 1, status: "active", polygon: [], position: { x: 4, y: 7 }, amenities: [],
};

function expectFramed(scene: Scene) {
  for (const mesh of scene.meshes) {
    for (let i = 0; i < mesh.vertices.length; i += 3) {
      const [x, y, z] = mesh.vertices.slice(i, i + 3).map((value, axis) => value - scene.center[axis]);
      for (const angle of [-0.55, 0, Math.PI / 2]) {
        for (const tilt of [0.15, 0.7, 1.5]) {
          const rx = x * Math.cos(angle) - z * Math.sin(angle);
          const rz = x * Math.sin(angle) + z * Math.cos(angle);
          const vertical = y * Math.cos(tilt) - rz * Math.sin(tilt);
          expect(Math.abs(rx)).toBeLessThan(scene.radius);
          expect(Math.abs(vertical)).toBeLessThan(scene.radius);
        }
      }
    }
  }
}

describe("Räumliche Darstellung", () => {
  it("zeichnet ohne gespeicherte Geometrie weder Bodenplatte noch erfundene Möbel", () => {
    expect(buildScene(floor, []).meshes).toHaveLength(0);
    const meshes = buildScene(floor, [space]).meshes;
    expect(meshes).toHaveLength(1);
    expect(meshes[0].spaceId).toBe(space.id);
  });

  it("übernimmt gespeicherte Raumkonturen zusätzlich zur Positionsmarkierung", () => {
    const meshes = buildScene(floor, [{ ...space, polygon: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }] }]).meshes;
    expect(meshes).toHaveLength(2);
    expect(meshes[0].vertices).toEqual([0, 0.02, 0, 4, 0.02, 0, 0, 0.02, 3]);
  });

  it("rahmt eine höhere gespeicherte Wand auch beim Drehen und Neigen ein", () => {
    const scene = buildScene({
      ...floor,
      walls: [{ id: "00000000-0000-4000-8000-000000000001", x1: 0, y1: 0, x2: 1, y2: 0, thicknessM: 0.2, heightM: 20 }],
    }, []);
    expect(scene.center[1]).toBe(10);
    expectFramed(scene);
  });

  it("rahmt die gespeicherte Position auch außerhalb des Platzumrisses ein", () => {
    const scene = buildScene(floor, [{
      ...space, position: { x: 50, y: 30 }, polygon: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }],
    }]);
    expect(scene.meshes).toHaveLength(2);
    expectFramed(scene);
  });
});
