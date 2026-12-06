"use client";

import { useId } from "react";
import type { Floor, Point, Space } from "@/lib/workspace/types";
import { openingSegment } from "@/lib/floorplan/geometry";

type PlanState = { color: string; label: string };

// Orthografische Projektion: beide horizontalen Achsen haben denselben Maßstab.
function project(point: Point, height = 0): Point {
  return { x: (point.x - point.y) * 0.8660254, y: (point.x + point.y) * 0.5 - height };
}

function path(points: Point[]) {
  return `M ${points.map(point => `${point.x} ${point.y}`).join(" L ")} Z`;
}

export function SpatialPlan({ floor, spaces, stateFor }: {
  floor: Floor; spaces: Space[]; stateFor: (space: Space) => PlanState;
}) {
  const warningId = useId();
  const scale = floor.scaleMPerUnit;
  const toleranceM = 1e-8;
  let outsideHeight = false, outsideLength = false, missingWall = false;
  for (const opening of floor.openings) {
    const wall = floor.walls.find(item => item.id === opening.wallId);
    if (!wall) {
      missingWall = true;
      continue;
    }
    const wallHeight = wall.heightM ?? floor.floorHeightM;
    const top = opening.sillHeightM + opening.heightM;
    if ([wallHeight, opening.sillHeightM, opening.heightM, top].every(Number.isFinite) &&
      (opening.sillHeightM < -toleranceM || top > wallHeight + toleranceM)) outsideHeight = true;
    const wallLength = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) * scale;
    const end = opening.offsetM + opening.widthM;
    if (scale > 0 && [scale, wallLength, opening.offsetM, opening.widthM, end].every(Number.isFinite) &&
      (opening.offsetM < -toleranceM || end > wallLength + toleranceM)) outsideLength = true;
  }
  const hasWarning = outsideHeight || outsideLength || missingWall;
  const points = [
    ...spaces.flatMap(space => [space.position, ...space.polygon]).map(point => project(point)),
    ...floor.walls.flatMap(wall => {
      const height = (wall.heightM ?? floor.floorHeightM) / scale;
      return [project({ x: wall.x1, y: wall.y1 }), project({ x: wall.x2, y: wall.y2 }),
        project({ x: wall.x1, y: wall.y1 }, height), project({ x: wall.x2, y: wall.y2 }, height)];
    }),
  ];
  const padding = 2 / scale;
  const bounds = points.reduce((result, point) => ({
    minX: Math.min(result.minX, point.x), minY: Math.min(result.minY, point.y),
    maxX: Math.max(result.maxX, point.x), maxY: Math.max(result.maxY, point.y),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  const minX = bounds.minX - padding, minY = bounds.minY - padding;
  const maxX = bounds.maxX + padding, maxY = bounds.maxY + padding;
  const graphic = <svg role="img" aria-label={`Grundriss ${floor.name}, räumliche Ansicht. Die Platzstatus stehen in der folgenden Liste.`}
    aria-describedby={hasWarning ? warningId : undefined}
    viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} className={hasWarning ? "w-full flex-1" : "h-full w-full"}>
    {spaces.map(space => {
      const state = stateFor(space);
      return <g key={space.id}><title>{space.name}: {state.label}</title>
        {space.polygon.length >= 3 && <polygon points={space.polygon.map(point => { const p = project(point); return `${p.x},${p.y}`; }).join(" ")} fill={state.color} fillOpacity=".18" stroke={state.color} strokeWidth={0.06 / scale} />}
      </g>;
    })}
    {[...floor.walls].sort((a, b) => a.x1 + a.y1 + a.x2 + a.y2 - b.x1 - b.y1 - b.x2 - b.y2).map(wall => {
      const a = { x: wall.x1, y: wall.y1 }, b = { x: wall.x2, y: wall.y2 };
      const height = (wall.heightM ?? floor.floorHeightM) / scale;
      const outline = path([project(a), project(b), project(b, height), project(a, height)]);
      const holes = floor.openings.filter(opening => opening.wallId === wall.id).flatMap(opening => {
        const [start, end] = openingSegment(wall, opening, scale);
        const bottom = opening.sillHeightM / scale, top = Math.min((opening.sillHeightM + opening.heightM) / scale, height);
        if (bottom >= top) return [];
        return [path([project(start, bottom), project(end, bottom), project(end, top), project(start, top)])];
      });
      return <path key={wall.id} d={[outline, ...holes].join(" ")} fillRule="evenodd" fill="#d4e5ee" stroke="#7999ab" strokeWidth={0.035 / scale} />;
    })}
    {spaces.map(space => {
      const state = stateFor(space), position = project(space.position);
      return <g key={space.id}><title>{space.name}: {state.label}</title>
        <circle cx={position.x} cy={position.y} r={0.12 / scale} fill={state.color} />
      </g>;
    })}
  </svg>;
  if (!hasWarning) return graphic;
  return <div className="flex h-full w-full flex-col">
    <div id={warningId} role="status" className="border-b bg-background px-4 py-3 text-sm">
      <p>Hinweis zur Geometrie: Die räumliche Darstellung kann fehlerhaft oder unvollständig sein.</p>
      {outsideHeight && <p>Mindestens eine Öffnung ragt über die Wandhöhe hinaus oder reicht unter die Wand.</p>}
      {outsideLength && <p>Mindestens eine Öffnung ragt seitlich über ihre Wand hinaus.</p>}
      {missingWall && <p>Mindestens einer Öffnung fehlt die zugehörige Wand.</p>}
      <p>Bitte die Geometrie im Editor prüfen.</p>
    </div>
    {graphic}
  </div>;
}
