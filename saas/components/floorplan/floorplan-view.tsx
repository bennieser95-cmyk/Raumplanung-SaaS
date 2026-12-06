"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { workspaceAction } from "@/lib/workspace/actions";
import type { Space, WorkspaceData } from "@/lib/workspace/types";
import { geometryBounds } from "@/lib/floorplan/geometry";
import { isOccupancyPeriodCovered, spaceAvailability } from "@/lib/workspace/availability";
import { dateInZone, zonedTimeToIso } from "@/lib/floorplan/time";
import { PlanCanvas } from "./plan-canvas";
import { PlanObjects, statusStyle, type PlanStatus } from "./plan-objects";

const GeometryScene = dynamic(() => import("@/components/three/geometry-scene"), { ssr: false, loading: () => <p>3D wird geladen …</p> });
const fieldClass = "min-h-11 rounded-lg border border-input bg-card px-3 py-2 text-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground";

export function FloorplanView({ workspace }: { workspace: WorkspaceData }) {
  const router = useRouter();
  const [floorId, setFloorId] = useState(workspace.floors[0]?.id ?? "");
  const [date, setDate] = useState(() => dateInZone(workspace.organization.defaultTimezone));
  const [from, setFrom] = useState("09:00"), [to, setTo] = useState("17:00");
  const [zoneId, setZoneId] = useState(""), [amenity, setAmenity] = useState("");
  const [selected, setSelected] = useState(""), [mode, setMode] = useState<"2d" | "3d">("2d");
  const [message, setMessage] = useState(""), [pending, startTransition] = useTransition();
  const [invalidatedSnapshot, setInvalidatedSnapshot] = useState<WorkspaceData | null>(null);
  const floor = workspace.floors.find(f => f.id === floorId);
  const allSpaces = workspace.spaces.filter(s => s.floorId === floorId);
  const spaces = allSpaces.filter(s => (!zoneId || s.zoneId === zoneId) && (!amenity || s.amenities.includes(amenity)));
  const space = spaces.find(s => s.id === selected);
  const timezone = workspace.locations.find(l => l.id === floor?.locationId)?.timezone ?? workspace.organization.defaultTimezone;
  const period = useMemo(() => {
    try {
      const start = zonedTimeToIso(date, from, timezone), end = zonedTimeToIso(date, to, timezone);
      if (start >= end) throw new Error("Bitte einen Zeitraum mit Ende nach Beginn wählen.");
      return { start, end, error: "" };
    } catch (error) { return { start: "", end: "", error: error instanceof Error ? error.message : "Ungültiger Zeitraum." }; }
  }, [date, from, to, timezone]);
  const valid = !period.error, startIso = period.start, endIso = period.end;
  const occupancyWindow = invalidatedSnapshot === workspace ? null : workspace.occupancyWindow;
  const checked = valid && isOccupancyPeriodCovered(occupancyWindow, startIso, endIso);
  function status(s: Space): PlanStatus {
    if (!valid) return "unchecked";
    const availability = spaceAvailability(s, startIso, endIso, workspace.bookings, workspace.blackouts, workspace.floors, workspace.zones, occupancyWindow);
    return availability === "available" ? "free" : availability;
  }
  function book() {
    if (!space || !valid || pending || status(space) !== "free") return;
    setMessage("");
    const data = new FormData();
    data.set("action", "book"); data.set("spaceId", space.id); data.set("startsAt", startIso); data.set("endsAt", endIso);
    startTransition(async () => {
      try {
        const result = await workspaceAction(data);
        setMessage(result.success ? "Buchung gespeichert." : result.error ?? "Buchung fehlgeschlagen.");
        if (result.success) { setInvalidatedSnapshot(workspace); router.refresh(); }
      } catch { setMessage("Buchung konnte nicht gespeichert werden. Bitte erneut versuchen."); }
    });
  }
  if (!floor) return <div className="rounded-xl border bg-card p-6"><h2 className="font-semibold">Noch kein Stockwerk vorhanden</h2><p>Ein Administrator muss unter Verwaltung einen Standort und ein Stockwerk anlegen.</p></div>;
  return <section className="space-y-5">
    <div className="flex flex-wrap gap-3 rounded-xl border bg-card p-4">
      <label className="grid gap-1 text-sm">Stockwerk<select className={fieldClass} value={floorId} onChange={e => { setFloorId(e.target.value); setZoneId(""); setSelected(""); }}>{
        workspace.floors.map(f => <option key={f.id} value={f.id}>{workspace.locations.find(l => l.id === f.locationId)?.name} · {f.name}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Datum<input className={fieldClass} type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Von<input className={fieldClass} type="time" value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Bis<input className={fieldClass} type="time" value={to} onChange={e => setTo(e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Zone<select className={fieldClass} value={zoneId} onChange={e => setZoneId(e.target.value)}><option value="">Alle Zonen</option>{workspace.zones.filter(z => z.floorId === floorId).map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Ausstattung<select className={fieldClass} value={amenity} onChange={e => setAmenity(e.target.value)}><option value="">Alle</option>{[...new Set(allSpaces.flatMap(s => s.amenities))].sort().map(a => <option key={a}>{a}</option>)}</select></label>
    </div>
    <p className="text-sm text-muted-foreground">Zeiten in der Standort-Zeitzone {timezone}. Belegung wird regelmäßig und bei Fensterfokus aktualisiert; vor jeder Buchung prüft der Server erneut.</p>
    {!valid && <p role="alert" className="text-destructive">{period.error}</p>}
    {valid && !checked && <p role={occupancyWindow || invalidatedSnapshot === workspace ? "status" : "alert"} className="text-sm">
      {invalidatedSnapshot === workspace ? "Belegungsdaten werden aktualisiert." : "Für diesen Zeitraum liegen keine vollständigen Belegungsdaten vor; die Verfügbarkeit ist ungeprüft."}{" "}
      <Link href="/buchen" className="text-primary underline">Zeitraum in der Buchungssuche prüfen</Link>
    </p>}
    {checked && spaces.some(s => status(s) === "unchecked") && <p role="alert" className="text-destructive">Für einige Plätze fehlen vollständige Belegungsdaten. Ihre Verfügbarkeit ist ungeprüft.</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-4 text-sm" aria-label="Legende">{Object.entries(statusStyle).map(([key, value]) => <span key={key} style={{ color: value.color }}>{value.icon} {value.label}</span>)}</div>
      <div className="flex gap-2"><button type="button" className={fieldClass} aria-pressed={mode === "2d"} onClick={() => setMode("2d")}>2D</button><button type="button" className={fieldClass} aria-pressed={mode === "3d"} onClick={() => setMode("3d")}>3D</button><button type="button" className={fieldClass} onClick={() => router.refresh()}>Aktualisieren</button></div>
    </div>
    {mode === "2d" ? <PlanCanvas key={floor.id} bounds={geometryBounds(floor, allSpaces)}><PlanObjects floor={floor} spaces={spaces} status={status} selected={selected} onSelect={setSelected} /></PlanCanvas> :
      <GeometryScene floor={floor} spaces={spaces} status={status} />}
    {!floor.walls.length && !allSpaces.length && <p>Für dieses Stockwerk ist noch keine Geometrie gespeichert. Ein Administrator kann sie im Editor anlegen.</p>}
    <div className="grid gap-4 md:grid-cols-2">
      <div className="rounded-xl border bg-card p-4"><h2 className="mb-3 font-semibold">Plätze und Räume ({spaces.length})</h2>
        <div className="max-h-64 space-y-2 overflow-auto">{spaces.map(s => { const state = statusStyle[status(s)]; return <button type="button" key={s.id} className={`flex w-full justify-between gap-3 rounded border p-3 text-left ${selected === s.id ? "border-primary" : ""}`} onClick={() => setSelected(s.id)}><span>{s.name}</span><span style={{ color: state.color }}>{state.icon} {state.label}</span></button>; })}</div>
      </div>
      <div className="rounded-xl border bg-card p-4"><h2 className="font-semibold">{space?.name ?? "Platz auswählen"}</h2>
        {space && <div className="mt-3 space-y-3"><p>{space.kind === "meeting_room" ? "Besprechungsraum" : space.kind === "phone_booth" ? "Telefonkabine" : "Arbeitsplatz"} · {space.capacity} Personen</p><p>{space.amenities.join(" · ") || "Keine Ausstattung hinterlegt"}</p><p style={{ color: statusStyle[status(space)].color }}>{statusStyle[status(space)].icon} {statusStyle[status(space)].label}</p>
          <button type="button" className="rounded bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50" disabled={pending || !valid || status(space) !== "free"} onClick={book}>{pending ? "Wird gespeichert …" : "Platz buchen"}</button></div>}
        <p role="status" aria-live="polite" className="mt-3 text-sm">{message}</p>
      </div>
    </div>
  </section>;
}
