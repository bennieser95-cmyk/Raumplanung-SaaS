"use client";

import { useRef, useState } from "react";
import type { PointerEvent, ReactNode } from "react";
import type { Bounds } from "@/lib/floorplan/geometry";

export function PlanCanvas({ bounds, children, onPoint }: {
  bounds: Bounds; children: ReactNode; onPoint?: (x: number, y: number) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const ref = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  const width = bounds.width / zoom, height = bounds.height / zoom;
  function down(event: PointerEvent<SVGSVGElement>) {
    if ((event.target as Element).closest("[data-plan-object]")) return;
    drag.current = { x: event.clientX, y: event.clientY, px: pan.x, py: pan.y, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    const d = drag.current, svg = ref.current;
    if (!d || !svg) return;
    if (Math.hypot(event.clientX - d.x, event.clientY - d.y) > 4) d.moved = true;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    setPan({ x: d.px - (event.clientX - d.x) / matrix.a, y: d.py - (event.clientY - d.y) / matrix.d });
  }
  function up(event: PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || !onPoint) return;
    const matrix = ref.current?.getScreenCTM()?.inverse();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
    onPoint(point.x, point.y);
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <button type="button" className="min-h-11 rounded-lg border bg-card px-3 py-1" aria-label="Vergrößern" onClick={() => setZoom(z => Math.min(8, z * 1.25))}>Zoom +</button>
      <button type="button" className="min-h-11 rounded-lg border bg-card px-3 py-1" aria-label="Verkleinern" onClick={() => setZoom(z => Math.max(0.25, z / 1.25))}>Zoom −</button>
      <button type="button" className="min-h-11 rounded-lg border bg-card px-3 py-1" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Ansicht zurücksetzen</button>
      <span className="self-center text-sm text-muted-foreground">{Math.round(zoom * 100)} % · Freie Fläche ziehen zum Verschieben</span>
    </div>
    <svg ref={ref} role="group" aria-label="Interaktiver zweidimensionaler Grundriss" className="h-[55vh] min-h-80 w-full touch-none rounded-xl border bg-[#edf5fa]"
      viewBox={`${bounds.x + pan.x} ${bounds.y + pan.y} ${width} ${height}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}>
      {children}
    </svg>
  </div>;
}
