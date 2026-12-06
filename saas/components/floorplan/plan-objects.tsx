"use client";

import { openingSegment } from "@/lib/floorplan/geometry";
import type { Floor, Space } from "@/lib/workspace/types";

export type PlanStatus = "free" | "booked" | "own" | "unavailable" | "unchecked";
export const statusStyle: Record<PlanStatus, { color: string; label: string; icon: string }> = {
  free: { color: "#15803d", label: "Frei", icon: "✓" },
  booked: { color: "#c2410c", label: "Belegt", icon: "●" },
  own: { color: "#1d4ed8", label: "Eigene Buchung", icon: "★" },
  unavailable: { color: "#64748b", label: "Nicht verfügbar", icon: "−" },
  unchecked: { color: "#475569", label: "Ungeprüft", icon: "?" },
};

export function PlanObjects({ floor, spaces, status, selected, onSelect, onWall }: {
  floor: Floor; spaces: Space[]; status?: (space: Space) => PlanStatus;
  selected?: string; onSelect?: (id: string) => void; onWall?: (id: string) => void;
}) {
  return <>
    {spaces.map(space => {
      const state = statusStyle[status?.(space) ?? "free"];
      const points = space.polygon.map(p => `${p.x},${p.y}`).join(" ");
      const props = { fill: state.color, fillOpacity: 0.18, stroke: selected === space.id ? "#24659c" : state.color, strokeWidth: (selected === space.id ? 0.13 : 0.06) / floor.scaleMPerUnit };
      return <g key={space.id} data-plan-object role="button" tabIndex={0}
        aria-label={`${space.name}: ${state.label}`} aria-pressed={selected === space.id}
        className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => onSelect?.(space.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect?.(space.id); } }}>
        <title>{space.name}: {state.label}</title>
        {space.polygon.length >= 3 ? <polygon points={points} {...props} /> : <rect x={space.position.x - 0.6 / floor.scaleMPerUnit} y={space.position.y - 0.4 / floor.scaleMPerUnit} width={1.2 / floor.scaleMPerUnit} height={0.8 / floor.scaleMPerUnit} rx={0.08 / floor.scaleMPerUnit} {...props} />}
        <text x={space.position.x} y={space.position.y} textAnchor="middle" dominantBaseline="middle" fontSize={0.25 / floor.scaleMPerUnit} fill="#172033">{state.icon} {space.name}</text>
      </g>;
    })}
    {floor.walls.map(wall => <line key={wall.id} data-plan-object x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2}
      stroke={selected === wall.id ? "#24659c" : "#334155"} strokeWidth={wall.thicknessM / floor.scaleMPerUnit}
      className="focus-visible:outline-2 focus-visible:outline-ring" role={onWall ? "button" : undefined} tabIndex={onWall ? 0 : undefined} aria-label={`Wand ${wall.id.slice(0, 8)}`}
      onClick={() => onWall?.(wall.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onWall?.(wall.id); } }} />)}
    {floor.openings.map(opening => {
      const wall = floor.walls.find(w => w.id === opening.wallId);
      if (!wall) return null;
      const [a, b] = openingSegment(wall, opening, floor.scaleMPerUnit);
      return <g key={opening.id}><title>{opening.kind === "door" ? "Tür" : "Fenster"}</title>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#f8fafc" strokeWidth={(wall.thicknessM + 0.04) / floor.scaleMPerUnit} />
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={opening.kind === "door" ? "#a16207" : "#0284c7"} strokeWidth={0.05 / floor.scaleMPerUnit} strokeDasharray={opening.kind === "door" ? "0.12 0.08" : undefined} />
      </g>;
    })}
  </>;
}
