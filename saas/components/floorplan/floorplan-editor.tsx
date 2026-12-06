"use client";

import { useEffect, useLayoutEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MAX_DXF_BYTES, parseDxfWallProposal } from "@/lib/floorplan/dxf-import";
import { geometryBounds, parseGeometry, parseGeometryFile, type Geometry } from "@/lib/floorplan/geometry";
import { MAX_SVG_BYTES, parseSvgWallProposal } from "@/lib/floorplan/svg-import";
import { workspaceAction } from "@/lib/workspace/actions";
import type { Floor, Point, WorkspaceData } from "@/lib/workspace/types";
import { FloorplanGeometryHistory } from "./floorplan-geometry-history";
import { PlanCanvas } from "./plan-canvas";
import { PlanObjects } from "./plan-objects";

const field = "w-full rounded-md border bg-background px-3 py-2";
const button = "rounded-md border px-3 py-2 disabled:opacity-40";
type History = { entries: Geometry[]; index: number };
type Proposal = { source: "json" | "svg" | "dxf"; fileName: string; geometry: Geometry };
function snapshot(floor: Floor): Geometry { return { version: 1, walls: floor.walls, openings: floor.openings }; }

export function FloorplanEditor({ workspace }: { workspace: WorkspaceData }) {
  const [applied, setApplied] = useState(workspace);
  const [floorId, setFloorId] = useState(workspace.floors[0]?.id ?? "");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const floor = applied.floors.find(f => f.id === floorId);
  const incoming = workspace.floors.find(f => f.id === floorId);
  const stale = !!floor && !!incoming && incoming.geometryVersion < floor.geometryVersion;
  const changed = !!floor && !stale && (!incoming || incoming.geometryVersion !== floor.geometryVersion ||
    incoming.scaleMPerUnit !== floor.scaleMPerUnit || incoming.floorHeightM !== floor.floorHeightM);
  const conflict = dirty && changed;

  function applyWorkspace() {
    setApplied(workspace);
    if (!incoming) setFloorId(workspace.floors[0]?.id ?? "");
    setRevision(r => r + 1);
    setDirty(false);
  }
  if (!dirty && !stale && applied !== workspace) {
    setApplied(workspace);
    if (changed || (!floor && workspace.floors.length > 0)) {
      if (!incoming) setFloorId(workspace.floors[0]?.id ?? "");
      setRevision(r => r + 1);
    }
  }

  if (!floor) return <p className="rounded-xl border p-6">Bitte zuerst in der Verwaltung einen Standort und ein Stockwerk anlegen.</p>;
  return <div className="space-y-4">
    <label className="grid max-w-md gap-1 text-sm">Stockwerk<select className={field} disabled={busy} value={floorId} onChange={e => { if (!dirty || window.confirm("Ungespeicherte Eingaben verwerfen und Stockwerk wechseln?")) { setFloorId(e.target.value); setDirty(false); } }}>{applied.floors.map(f => <option key={f.id} value={f.id}>{applied.locations.find(l => l.id === f.locationId)?.name} · {f.name}</option>)}</select></label>
    {conflict && <div role="alert" className="space-y-2 rounded-xl border border-amber-500 p-4">
      <p>Das Stockwerk wurde zwischenzeitlich geändert oder entfernt. Ihre lokalen Eingaben bleiben erhalten; Speichern ist bis zur Übernahme der Aktualisierung gesperrt. Geometrie kann zuvor als JSON exportiert werden.</p>
      <button type="button" disabled={busy} className={button} onClick={() => { if (window.confirm("Aktualisierung übernehmen und alle lokalen Eingaben verwerfen?")) applyWorkspace(); }}>Aktualisierung übernehmen</button>
    </div>}
    <EditorFloor key={`${floor.id}-${revision}`} floor={floor} workspace={applied} conflict={conflict} onDirty={setDirty} onBusy={setBusy} onSaved={(geometry, version) => setApplied(current => ({
      ...current, floors: current.floors.map(f => f.id === floor.id ? { ...f, ...geometry, geometryVersion: version } : f),
    }))} />
  </div>;
}

function EditorFloor({ floor, workspace, conflict, onDirty, onBusy, onSaved }: { floor: Floor; workspace: WorkspaceData; conflict: boolean; onDirty: (dirty: boolean) => void; onBusy: (busy: boolean) => void; onSaved: (geometry: Geometry, version: number) => void }) {
  const router = useRouter();
  const [history, setHistory] = useState<History>({ entries: [snapshot(floor)], index: 0 });
  const geometry = history.entries[history.index];
  const [saved, setSaved] = useState(JSON.stringify(geometry));
  const [version, setVersion] = useState(floor.geometryVersion);
  const dirty = saved !== JSON.stringify(geometry);
  const [tool, setTool] = useState<"select" | "wall" | "space">("select");
  const [first, setFirst] = useState<Point | null>(null), [selected, setSelected] = useState("");
  const [message, setMessage] = useState(""), [pending, startTransition] = useTransition();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [vectorConfirmed, setVectorConfirmed] = useState(false);
  const spaces = workspace.spaces.filter(s => s.floorId === floor.id);
  const selectedWall = geometry.walls.find(w => w.id === selected);
  const selectedSpace = spaces.find(s => s.id === selected);
  const [spacePoint, setSpacePoint] = useState<Point | null>(null);
  const [forms, setForms] = useState<Record<string, boolean>>({});
  const [formRevision, setFormRevision] = useState(0);
  const [reading, setReading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyReview, setHistoryReview] = useState(false);
  const unsavedRedo = history.entries.slice(history.index + 1).some(entry => JSON.stringify(entry) !== saved);
  const hasDraft = dirty || unsavedRedo || Object.values(forms).some(Boolean) || !!first || !!spacePoint || !!proposal || reading || pending || historyLoading || historyReview;
  useLayoutEffect(() => { onDirty(hasDraft); }, [hasDraft, onDirty]);
  useLayoutEffect(() => { onBusy(pending || reading || historyLoading); }, [pending, reading, historyLoading, onBusy]);
  useEffect(() => {
    if (!hasDraft) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasDraft]);
  function markForm(name: string, value: boolean) { setForms(current => ({ ...current, [name]: value })); }
  function clearSelectionDraft() {
    const hasSelectionDraft = forms.wall || forms.opening || forms.space || spacePoint;
    if (hasSelectionDraft && !window.confirm("Nicht übernommene Eingaben verwerfen?")) return false;
    if (hasSelectionDraft) setFormRevision(current => current + 1);
    setForms(current => ({ ...current, wall: false, opening: false, space: false }));
    return true;
  }
  function selectItem(id: string) {
    if ((id !== selected || spacePoint) && !clearSelectionDraft()) return;
    setSelected(id); setSpacePoint(null);
  }
  function commit(next: Geometry, options?: { redoConfirmed?: boolean; beforeCommit?: () => boolean }) {
    try {
      const validated = parseGeometry(next, floor.scaleMPerUnit);
      if (validated.openings.some(o => o.heightM + o.sillHeightM > (validated.walls.find(w => w.id === o.wallId)?.heightM ?? floor.floorHeightM)))
        throw new Error("Öffnung überschreitet die Wandhöhe.");
      if (!options?.redoConfirmed && history.index < history.entries.length - 1 &&
        !window.confirm("Vorhandene Wiederholen-Schritte werden verworfen. Fortfahren?")) return false;
      if (options?.beforeCommit && !options.beforeCommit()) return false;
      setHistory(h => { const entries = [...h.entries.slice(0, h.index + 1), validated].slice(-100); return { entries, index: entries.length - 1 }; });
      setMessage("");
      return true;
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ungültige Geometrie."); return false; }
  }
  function changeHistory(step: -1 | 1) {
    const nextIndex = history.index + step;
    const next = history.entries[nextIndex];
    if (!next) return;
    const nextWall = next.walls.find(wall => wall.id === selected);
    const resetsWall = selectedWall && JSON.stringify(selectedWall) !== JSON.stringify(nextWall);
    const discardWallDraft = resetsWall && (forms.wall || forms.opening);
    if (discardWallDraft && !window.confirm("Nicht übernommene Wand- oder Öffnungseingaben verwerfen?")) return;
    setHistory(current => ({ ...current, index: nextIndex }));
    if (discardWallDraft) {
      setForms(current => ({ ...current, wall: false, opening: false }));
      setFormRevision(current => current + 1);
    }
  }
  function deleteWall() {
    const discardWallDraft = forms.wall || forms.opening;
    if (discardWallDraft && !window.confirm("Nicht übernommene Wand- oder Öffnungseingaben verwerfen?")) return;
    if (commit({ ...geometry, walls: geometry.walls.filter(w => w.id !== selected), openings: geometry.openings.filter(o => o.wallId !== selected) }) && discardWallDraft) {
      setForms(current => ({ ...current, wall: false, opening: false }));
    }
  }
  function point(x: number, y: number) {
    const p = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    if (tool === "wall") {
      if (!first) { setFirst(p); return; }
      if (commit({ ...geometry, walls: [...geometry.walls, { id: crypto.randomUUID(), x1: first.x, y1: first.y, x2: p.x, y2: p.y, thicknessM: 0.15, heightM: null }] })) setFirst(null);
    } else if (tool === "space" && clearSelectionDraft()) { setSpacePoint(p); setSelected(""); }
  }
  function action(data: FormData, success: string, done?: () => void) {
    if (conflict) return;
    setMessage("");
    startTransition(async () => {
      try {
        const result = await workspaceAction(data);
        setMessage(result.success ? success : result.error ?? "Speichern fehlgeschlagen.");
        if (result.success) { done?.(); router.refresh(); }
      } catch { setMessage("Verbindung fehlgeschlagen. Änderungen wurden nicht bestätigt; bitte erneut versuchen."); }
    });
  }
  function saveGeometry() {
    const data = new FormData();
    data.set("action", "saveGeometry"); data.set("floorId", floor.id); data.set("geometryVersion", String(version));
    data.set("walls", JSON.stringify(geometry.walls)); data.set("openings", JSON.stringify(geometry.openings));
    action(data, "Geometrie in der Datenbank gespeichert.", () => { setSaved(JSON.stringify(geometry)); setVersion(version + 1); onSaved(geometry, version + 1); });
  }
  async function importFile(file?: File) {
    if (!file) return;
    setReading(true);
    setVectorConfirmed(false);
    try {
      const name = file.name.toLowerCase();
      const source = name.endsWith(".json") ? "json" : name.endsWith(".svg") ? "svg" : name.endsWith(".dxf") ? "dxf" : null;
      if (!source) throw new Error("Nur Geometrie-JSON und die dokumentierten SVG- und DXF-Teilumfänge werden unterstützt. PDF und Rasterbilder werden nicht verarbeitet.");
      if (file.size > (source === "dxf" ? MAX_DXF_BYTES : MAX_SVG_BYTES)) throw new Error("Datei zu groß (maximal 1 MiB).");
      const text = await file.text();
      const geometry = source === "svg" ? parseSvgWallProposal(text, floor.scaleMPerUnit) :
        source === "dxf" ? parseDxfWallProposal(text, floor.scaleMPerUnit) : parseGeometryFile(text, floor.scaleMPerUnit);
      setProposal({ source, fileName: file.name.slice(0, 128), geometry });
      setMessage("Import geprüft. Noch nichts übernommen oder hochgeladen. Vorschlag ausdrücklich bestätigen.");
    } catch (error) { setMessage(`${error instanceof Error ? error.message : "Import fehlgeschlagen."}${proposal ? " Der vorherige Vorschlag bleibt erhalten." : ""}`); }
    finally { setReading(false); }
  }
  function acceptProposal() {
    if (!proposal) return;
    const discardWallDraft = Boolean(forms.wall || forms.opening);
    const discardRedo = history.index < history.entries.length - 1;
    if (discardWallDraft || discardRedo) {
      const warnings = [
        "Vorschlag übernehmen?",
        discardRedo ? "Vorhandene Wiederholen-Schritte werden verworfen." : "",
        discardWallDraft ? "Nicht übernommene Wand- oder Öffnungseingaben werden verworfen." : "",
      ].filter(Boolean).join(" ");
      if (!window.confirm(warnings)) return;
    }
    if (!commit(proposal.geometry, { redoConfirmed: discardRedo })) return;
    if (discardWallDraft) {
      setForms(current => ({ ...current, wall: false, opening: false }));
      setSelected("");
    }
    setProposal(null);
    setVectorConfirmed(false);
  }
  function restoreHistory(next: Geometry, sourceVersion: number) {
    const nextWall = next.walls.find(wall => wall.id === selected);
    const discardWallDraft = Boolean(selectedWall && JSON.stringify(selectedWall) !== JSON.stringify(nextWall) && (forms.wall || forms.opening));
    const discardRedo = history.index < history.entries.length - 1;
    if (dirty || discardWallDraft || discardRedo) {
      const warnings = [
        `Version ${sourceVersion} als lokalen Entwurf übernehmen?`,
        dirty ? "Der bisherige Geometrieentwurf bleibt über Rückgängig erreichbar." : "",
        discardRedo ? "Vorhandene Wiederholen-Schritte werden verworfen." : "",
        discardWallDraft ? "Nicht übernommene Wand- oder Öffnungseingaben werden verworfen." : "",
      ].filter(Boolean).join(" ");
      if (!window.confirm(warnings)) return false;
    }
    if (!commit(next, { redoConfirmed: discardRedo })) return false;
    if (discardWallDraft) {
      setForms(current => ({ ...current, wall: false, opening: false }));
      setFormRevision(current => current + 1);
    }
    setMessage(`Version ${sourceVersion} als lokalen Entwurf wiederhergestellt. Noch nicht in der Datenbank gespeichert.`);
    return true;
  }
  function exportFile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(geometry, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `grundriss-${floor.id}.json`; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const proposalBounds = proposal && proposal.source !== "json" ? geometryBounds({ walls: proposal.geometry.walls, scaleMPerUnit: floor.scaleMPerUnit }, []) : null;
  return <fieldset disabled={pending || reading || historyLoading} className="min-w-0 space-y-4">
    <div className="flex flex-wrap gap-2 rounded-xl border bg-card p-4">
      {([["select", "Auswählen"], ["wall", "Wand: zwei Punkte"], ["space", "Platz/Raum: Position"]] as const).map(([id, label]) => <button key={id} type="button" className={button} aria-pressed={tool === id} disabled={pending} onClick={() => {
        if (id === tool) return;
        if (first && !window.confirm("Gewählten Wandstartpunkt verwerfen und Werkzeug wechseln?")) return;
        setTool(id); setFirst(null);
      }}>{label}</button>)}
      <button type="button" className={button} disabled={pending || history.index === 0} onClick={() => changeHistory(-1)}>Rückgängig</button>
      <button type="button" className={button} disabled={pending || history.index >= history.entries.length - 1} onClick={() => changeHistory(1)}>Wiederholen</button>
      <button type="button" className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-40" disabled={pending || conflict || !dirty} onClick={saveGeometry}>{pending ? "Wird gespeichert …" : "Geometrie speichern"}</button>
    </div>
    <p className="text-sm text-muted-foreground">Version {version} · {dirty ? "Ungespeicherte Geometrie" : "Geometrie gespeichert"} · Maßstab {floor.scaleMPerUnit} m/Einheit · Raster 0,1 Einheiten. Undo/Redo gilt für Wände und Öffnungen. Plätze und Maßstab werden separat gespeichert.</p>
    {first && <p role="status">Startpunkt ({first.x}, {first.y}) gewählt. Endpunkt auf freier Fläche antippen. <button className="underline" onClick={() => setFirst(null)}>Abbrechen</button></p>}
    <p role="status" aria-live="polite" className="text-sm">{message}</p>
    <PlanCanvas bounds={geometryBounds({ walls: geometry.walls, scaleMPerUnit: floor.scaleMPerUnit }, spaces)} onPoint={pending || reading || historyLoading ? undefined : point}>
      <PlanObjects floor={{ ...floor, ...geometry }} spaces={spaces} selected={selected}
        onSelect={pending || reading || historyLoading ? undefined : selectItem} onWall={pending || reading || historyLoading ? undefined : selectItem} />
      {first && <circle cx={first.x} cy={first.y} r={0.15} fill="#7c3aed" />}
      {spacePoint && <circle cx={spacePoint.x} cy={spacePoint.y} r={0.2} fill="#7c3aed" />}
    </PlanCanvas>
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4 rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Wände und Öffnungen</h2>
        <p className="text-sm">Wand auswählen oder mit zwei Punkten zeichnen. Türen/Fenster schneiden in 3D echte Öffnungen aus.</p>
        <button type="button" className={button} disabled={pending} onClick={() => {
          const wall = { id: crypto.randomUUID(), x1: 0, y1: 0, x2: 3 / floor.scaleMPerUnit, y2: 0, thicknessM: 0.15, heightM: null };
          if (commit({ ...geometry, walls: [...geometry.walls, wall] }, { beforeCommit: clearSelectionDraft })) setSelected(wall.id);
        }}>Wand numerisch anlegen</button>
        <label className="grid gap-1 text-sm">Wand auswählen<select className={field} value={selectedWall?.id ?? ""} onChange={e => selectItem(e.target.value)}><option value="">Keine</option>{geometry.walls.map((w, i) => <option key={w.id} value={w.id}>Wand {i + 1} ({w.x1}, {w.y1}) → ({w.x2}, {w.y2})</option>)}</select></label>
        {selectedWall && <>
          <form key={`${JSON.stringify(selectedWall)}-${formRevision}`} className="grid grid-cols-2 gap-3" onChange={() => markForm("wall", true)} onSubmit={e => {
            e.preventDefault(); const f = new FormData(e.currentTarget);
            if (commit({ ...geometry, walls: geometry.walls.map(w => w.id === selected ? { ...w, x1: Number(f.get("x1")), y1: Number(f.get("y1")), x2: Number(f.get("x2")), y2: Number(f.get("y2")), thicknessM: Number(f.get("thicknessM")), heightM: Number(f.get("heightM")) } : w) })) markForm("wall", false);
          }}>
            {(["x1", "y1", "x2", "y2", "thicknessM", "heightM"] as const).map(key => <label key={key} className="grid gap-1 text-sm">{({ x1: "Start X", y1: "Start Y", x2: "Ende X", y2: "Ende Y", thicknessM: "Stärke (m)", heightM: "Höhe (m)" })[key]}<input className={field} name={key} type="number" step="any" required defaultValue={selectedWall[key] ?? floor.floorHeightM} /></label>)}
            <button disabled={pending} className={button}>Wand übernehmen</button>
            <button type="button" disabled={pending} className={button} onClick={deleteWall}>Wand löschen</button>
          </form>
          <form key={`${selectedWall.id}-${formRevision}`} className="grid grid-cols-2 gap-3 border-t pt-4" onChange={() => markForm("opening", true)} onSubmit={e => {
            e.preventDefault(); const f = new FormData(e.currentTarget);
            if (commit({ ...geometry, openings: [...geometry.openings, { id: crypto.randomUUID(), wallId: selectedWall.id, kind: f.get("kind") === "window" ? "window" : "door", offsetM: Number(f.get("offset")), widthM: Number(f.get("width")), heightM: Number(f.get("height")), sillHeightM: Number(f.get("sill")) }] })) { e.currentTarget.reset(); markForm("opening", false); }
          }}>
            <label className="grid gap-1 text-sm">Öffnung<select className={field} name="kind"><option value="door">Tür</option><option value="window">Fenster</option></select></label>
            {[["offset", "Abstand vom Wandstart (m)", 0], ["width", "Breite (m)", 0.9], ["height", "Öffnungshöhe (m)", 2], ["sill", "Brüstung (m)", 0]].map(([name, label, value]) => <label key={String(name)} className="grid gap-1 text-sm">{label}<input className={field} name={String(name)} type="number" step="any" min="0" required defaultValue={value} /></label>)}
            <button disabled={pending} className={button}>Öffnung hinzufügen</button>
          </form>
          {geometry.openings.filter(o => o.wallId === selected).map(o => <div key={o.id} className="flex items-center justify-between gap-2 text-sm"><span>{o.kind === "door" ? "Tür" : "Fenster"} · {o.offsetM} m · {o.widthM} × {o.heightM} m</span><button type="button" className={button} disabled={pending} onClick={() => commit({ ...geometry, openings: geometry.openings.filter(x => x.id !== o.id) })}>Entfernen</button></div>)}
        </>}
      </div>
      <div className="space-y-4 rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Platz oder Raum</h2>
        <button type="button" className={button} disabled={pending} onClick={() => { if (clearSelectionDraft()) { setSelected(""); setSpacePoint({ x: 0, y: 0 }); } }}>Platz/Raum numerisch anlegen</button>
        {!selectedSpace && !spacePoint ? <p className="text-sm">Vorhandenen Platz auswählen oder „Platz/Raum: Position“ aktivieren und freie Fläche antippen.</p> :
          <form key={`${selectedSpace?.id ?? `${spacePoint?.x}-${spacePoint?.y}`}-${formRevision}`} className="grid grid-cols-2 gap-3" onChange={() => markForm("space", true)} onSubmit={e => {
            e.preventDefault(); const data = new FormData(e.currentTarget);
            const x = Number(data.get("x")), y = Number(data.get("y")), width = Number(data.get("width")), height = Number(data.get("height"));
            if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) { setMessage("Ungültige Raum-/Platzabmessungen."); return; }
            data.set("action", "saveSpace"); data.set("floorId", floor.id);
            if (selectedSpace) data.set("id", selectedSpace.id);
            data.set("position", JSON.stringify({ x, y }));
            const polygon = selectedSpace && !data.has("rectangle") ? selectedSpace.polygon.map(p => ({ x: p.x + x - selectedSpace.position.x, y: p.y + y - selectedSpace.position.y })) :
              [{ x: x - width / 2, y: y - height / 2 }, { x: x + width / 2, y: y - height / 2 }, { x: x + width / 2, y: y + height / 2 }, { x: x - width / 2, y: y + height / 2 }];
            data.set("polygon", JSON.stringify(polygon));
            data.set("amenities", JSON.stringify(String(data.get("amenityText") ?? "").split(",").map(a => a.trim()).filter(Boolean)));
            action(data, "Platz/Raum in der Datenbank gespeichert.", () => { markForm("space", false); setSpacePoint(null); setSelected(""); });
          }}>
            <label className="col-span-2 grid gap-1 text-sm">Name<input className={field} name="name" required maxLength={100} defaultValue={selectedSpace?.name} /></label>
            <label className="grid gap-1 text-sm">Typ<select className={field} name="kind" defaultValue={selectedSpace?.kind ?? "desk"}><option value="desk">Arbeitsplatz</option><option value="meeting_room">Raum</option><option value="phone_booth">Telefonkabine</option></select></label>
            <label className="grid gap-1 text-sm">Status<select className={field} name="status" defaultValue={selectedSpace?.status ?? "active"}><option value="active">Aktiv</option><option value="cleaning">Reinigung</option><option value="out_of_service">Außer Betrieb</option></select></label>
            <label className="grid gap-1 text-sm">Kapazität<input className={field} name="capacity" type="number" min="1" max="1000" required defaultValue={selectedSpace?.capacity ?? 1} /></label>
            <label className="grid gap-1 text-sm">Zone<select className={field} name="zoneId" defaultValue={selectedSpace?.zoneId ?? ""}><option value="">Keine</option>{workspace.zones.filter(z => z.floorId === floor.id).map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
            {(["x", "y"] as const).map(axis => <label key={axis} className="grid gap-1 text-sm">Position {axis.toUpperCase()}<input className={field} name={axis} type="number" step="any" required defaultValue={selectedSpace?.position[axis] ?? spacePoint?.[axis]} /></label>)}
            <label className="grid gap-1 text-sm">Breite (Einheiten)<input className={field} name="width" type="number" step="any" min="0.01" required defaultValue={selectedSpace?.polygon.length ? Math.max(...selectedSpace.polygon.map(p => p.x)) - Math.min(...selectedSpace.polygon.map(p => p.x)) : 1.2 / floor.scaleMPerUnit} /></label>
            <label className="grid gap-1 text-sm">Tiefe (Einheiten)<input className={field} name="height" type="number" step="any" min="0.01" required defaultValue={selectedSpace?.polygon.length ? Math.max(...selectedSpace.polygon.map(p => p.y)) - Math.min(...selectedSpace.polygon.map(p => p.y)) : 0.8 / floor.scaleMPerUnit} /></label>
            <label className="col-span-2 grid gap-1 text-sm">Ausstattung (kommagetrennt)<input className={field} name="amenityText" defaultValue={selectedSpace?.amenities.join(", ")} /></label>
            {selectedSpace && <label className="col-span-2 flex gap-2 text-sm"><input type="checkbox" name="rectangle" />Vorhandene Kontur durch Rechteck mit obiger Breite/Tiefe ersetzen (sonst Form beibehalten)</label>}
            <button disabled={pending || conflict} className={`${button} col-span-2`}>Platz/Raum separat speichern</button>
          </form>}
      </div>
    </div>
    <details className="rounded-xl border bg-card p-4"><summary className="cursor-pointer font-semibold">Maßstab und Stockwerk</summary>
      <p className="my-3 text-sm">Eine Maßstabsänderung verändert alle realen Längen. Zuerst ungespeicherte Geometrie speichern. Stockwerk und Geometrie werden getrennt gespeichert.</p>
      <form className="grid gap-3 sm:grid-cols-3" onChange={() => markForm("floor", true)} onSubmit={e => {
        e.preventDefault(); const data = new FormData(e.currentTarget);
        data.set("action", "saveFloor"); data.set("id", floor.id); data.set("locationId", floor.locationId); data.set("sortOrder", String(floor.sortOrder));
        action(data, "Stockwerk und Maßstab gespeichert.", () => markForm("floor", false));
      }}>
        <label className="grid gap-1 text-sm">Stockwerkname<input className={field} name="name" required defaultValue={floor.name} /></label>
        <label className="grid gap-1 text-sm">Meter pro Einheit<input className={field} name="scaleMPerUnit" type="number" step="any" min="0.000001" required defaultValue={floor.scaleMPerUnit} /></label>
        <label className="grid gap-1 text-sm">Stockwerkhöhe (m)<input className={field} name="floorHeightM" type="number" step="any" min="0.1" max="20" required defaultValue={floor.floorHeightM} /></label>
        <label className="grid gap-1 text-sm">Höhenlage (m)<input className={field} name="elevationM" type="number" step="any" required defaultValue={floor.elevationM} /></label>
        <button disabled={pending || conflict || dirty} className={button}>Stockwerk separat speichern</button>
      </form>
    </details>
    {workspace.membership.role === "admin" && workspace.membership.active &&
      <FloorplanGeometryHistory floor={floor} geometryVersion={version} conflict={conflict}
        onBusyChange={setHistoryLoading} onReviewChange={setHistoryReview} onRefresh={() => router.refresh()} onRestore={restoreHistory} />}
    <details className="space-y-3 rounded-xl border bg-card p-4"><summary className="cursor-pointer font-semibold">Geometrie importieren/exportieren</summary>
      <p className="mt-3 text-sm">Lokal, ohne Datei-Upload: Geometrie-JSON v1 und begrenzte SVG- und DXF-Vektorformate (jeweils höchstens 1 MiB). SVG und DXF liefern nur Wandvorschläge, keine automatische Wand- oder Maßstabserkennung. Unbekannte Inhalte werden abgelehnt; Details und Grenzen stehen in der Dokumentation. PDF und Rasterbilder werden nicht verarbeitet.</p>
      <label className="grid gap-1 text-sm">JSON-Datei als Vorschlag lesen<input disabled={pending} type="file" accept=".json,application/json" onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
      <label className="grid gap-1 text-sm">SVG-Datei als Wandvorschlag lesen<input disabled={pending} type="file" accept=".svg,image/svg+xml" onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
      <label className="grid gap-1 text-sm">DXF-Datei als Wandvorschlag lesen<input disabled={pending} type="file" accept=".dxf,application/dxf" onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
      <button type="button" className={button} onClick={exportFile}>Geometrie-JSON herunterladen</button>
      {proposal && <div className="space-y-2 rounded border border-amber-500 p-3">
        <p>Vorschlag aus „{proposal.fileName}“: {proposal.geometry.walls.length} Wände, {proposal.geometry.openings.length} Öffnungen. Ersetzt alle aktuellen Wände/Öffnungen; Räume und Plätze bleiben unverändert. Erst „Geometrie speichern“ schreibt in die Datenbank.</p>
        {proposal.source !== "json" && proposalBounds && <>
          {proposal.source === "svg" ?
            <p className="text-sm">Alle enthaltenen Kanten werden unabhängig von Farbe, Füllung und Strichstärke als Wände vorgeschlagen – auch Möbel oder andere Linien. Türen, Fenster und Räume werden nicht erkannt. SVG-Nutzerkoordinaten werden 1:1 als Editor-Einheiten verwendet; der aktuelle Maßstab von {floor.scaleMPerUnit} m/Einheit wurde nicht aus der Datei ermittelt. Vorgabestärke: 0,15 m; Höhe: Stockwerkhöhe. Original und Maßstab unbedingt prüfen.</p> :
            <p className="text-sm">Alle enthaltenen LINE- und LWPOLYLINE-Kanten werden unabhängig von Layer, Farbe oder Layer-Sichtbarkeit als Wände vorgeschlagen – auch Möbel oder andere Linien. Türen, Fenster und Räume werden nicht erkannt. Die DXF-X-Koordinaten bleiben erhalten, die Y-Achse wird für den Editor umgekehrt. Der aktuelle Maßstab von {floor.scaleMPerUnit} m/Einheit wurde nicht aus der Datei ermittelt. Vorgabestärke: 0,15 m; Höhe: Stockwerkhöhe. Original und Maßstab unbedingt prüfen.</p>}
          <svg role="img" aria-label={`${proposal.source.toUpperCase()}-Wandvorschlag vor Übernahme`} className="h-64 w-full rounded border bg-slate-50"
            viewBox={`${proposalBounds.x} ${proposalBounds.y} ${proposalBounds.width} ${proposalBounds.height}`}>
            {proposal.geometry.walls.map(wall => <line key={wall.id} x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2}
              stroke="#334155" strokeWidth={Math.max(proposalBounds.width, proposalBounds.height) / 400} />)}
          </svg>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={vectorConfirmed} onChange={e => setVectorConfirmed(e.target.checked)} />Ich habe den Wandvorschlag und den Maßstab geprüft und möchte die aktuelle Geometrie ersetzen.</label>
        </>}
        <div className="flex gap-2"><button type="button" disabled={pending || (proposal.source !== "json" && !vectorConfirmed)} className={button} onClick={acceptProposal}>Vorschlag bestätigen</button><button type="button" className={button} onClick={() => { setProposal(null); setVectorConfirmed(false); }}>Verwerfen</button></div>
      </div>}
    </details>
  </fieldset>;
}
