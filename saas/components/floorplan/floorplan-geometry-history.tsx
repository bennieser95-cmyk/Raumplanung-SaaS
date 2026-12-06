"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { geometryBounds, parseGeometry, type Geometry } from "@/lib/floorplan/geometry";
import { getFloorGeometryVersion, getFloorGeometryVersions } from "@/lib/workspace/actions";
import type { Floor, FloorGeometryVersion, FloorGeometryVersionPage } from "@/lib/workspace/types";
import { PlanObjects } from "./plan-objects";

const button = "rounded-md border px-3 py-2 disabled:opacity-40";
const wallFields = new Set(["id", "x1", "y1", "x2", "y2", "thicknessM", "heightM"]);
const openingFields = new Set(["id", "wallId", "kind", "offsetM", "widthM", "heightM", "sillHeightM"]);

function validateHistoricalGeometry(version: FloorGeometryVersion): Geometry {
  const { scaleMPerUnit, floorHeightM } = version.current;
  if (!Number.isFinite(scaleMPerUnit) || scaleMPerUnit <= 0 || !Number.isFinite(20 / scaleMPerUnit) ||
      !Number.isFinite(floorHeightM) || floorHeightM <= 0) {
    throw new Error("Der aktuelle Maßstab oder die Stockwerkhöhe ist ungültig.");
  }
  for (const [items, fields] of [[version.walls, wallFields], [version.openings, openingFields]] as const) {
    if (!Array.isArray(items) || items.some(item =>
      !item || typeof item !== "object" || Array.isArray(item) ||
      typeof item.id !== "string" ||
      ("wallId" in item && typeof item.wallId !== "string") ||
      Object.keys(item).some(key => !fields.has(key)))) {
      throw new Error("Die Version enthält ungültige oder nicht unterstützte Geometriedaten.");
    }
  }
  const walls = version.walls as Record<string, unknown>[];
  const openings = version.openings as Record<string, unknown>[];
  if (floorHeightM > 20 && openings.some(opening => {
    const wall = walls.find(item => item.id === opening.wallId);
    return wall?.heightM === null && typeof opening.heightM === "number" &&
      typeof opening.sillHeightM === "number" && opening.heightM + opening.sillHeightM > 20;
  })) throw new Error("Der aktuelle Editor unterstützt keine Öffnungen über 20 m bei Wänden ohne eigene Höhe.");
  const geometry = parseGeometry({ version: 1, walls: version.walls, openings: version.openings }, scaleMPerUnit);
  const ids = [...geometry.walls, ...geometry.openings].map(item => item.id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw new Error("Die Version enthält doppelte Geometrie-IDs.");
  for (const opening of geometry.openings) {
    const wall = geometry.walls.find(item => item.id === opening.wallId)!;
    if (opening.offsetM > 10000000 || opening.widthM > 10000000 ||
        opening.heightM > 100 || opening.sillHeightM > 100 ||
        opening.heightM + opening.sillHeightM > (wall.heightM ?? floorHeightM)) {
      throw new Error("Eine Öffnung passt nicht zur aktuellen Wand- oder Stockwerkhöhe.");
    }
  }
  return geometry;
}

function matchesCurrent(version: FloorGeometryVersion, floor: Floor, geometryVersion: number) {
  return !!version.current && version.current.geometryVersion === geometryVersion &&
    version.current.scaleMPerUnit === floor.scaleMPerUnit &&
    version.current.floorHeightM === floor.floorHeightM;
}

function savedAt(value: string) {
  return `${new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value))} UTC`;
}

type Preview = { version: FloorGeometryVersion; geometry: Geometry };
type Props = {
  floor: Floor;
  geometryVersion: number;
  conflict: boolean;
  onBusyChange: (busy: boolean) => void;
  onReviewChange: (reviewed: boolean) => void;
  onRefresh: () => void;
  onRestore: (geometry: Geometry, version: number) => boolean;
};

export function FloorplanGeometryHistory(props: Props) {
  const { floor, geometryVersion, conflict, onBusyChange, onReviewChange, onRefresh, onRestore } = props;
  const [page, setPage] = useState<FloorGeometryVersionPage | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [pending, setPending] = useState(false);
  const [recheckMismatch, setRecheckMismatch] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const latest = useRef({ floor, geometryVersion, conflict, onRestore });
  useLayoutEffect(() => { latest.current = { floor, geometryVersion, conflict, onRestore }; }, [floor, geometryVersion, conflict, onRestore]);

  function setReview(value: boolean) {
    setReviewed(value);
    onReviewChange(value);
  }
  async function request(run: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    onBusyChange(true);
    setError("");
    try { await run(); }
    catch { setError("Geometrieversionen konnten nicht geladen werden. Bitte Verbindung und Anmeldung prüfen."); }
    finally { inFlight.current = false; setPending(false); onBusyChange(false); }
  }
  function loadVersions(before: number | null) {
    void request(async () => {
      const result = await getFloorGeometryVersions(floor.id, before);
      if (!result.success) { setError(result.error); return; }
      setPage(current => before !== null && current
        ? { versions: [...current.versions, ...result.page.versions], nextCursor: result.page.nextCursor }
        : result.page);
    });
  }
  function loadVersion(number: number) {
    void request(async () => {
      const result = await getFloorGeometryVersion(floor.id, number);
      if (!result.success) { setError(result.error); return; }
      try {
        if (result.version.version !== number) throw new Error("Die angeforderte Version stimmt nicht überein.");
        const geometry = validateHistoricalGeometry(result.version);
        setPreview({ version: result.version, geometry });
        setRecheckMismatch(false);
        setReview(false);
      } catch (reason) {
        const values = result.version.current;
        const changed = latest.current.conflict || !matchesCurrent(result.version, latest.current.floor, latest.current.geometryVersion);
        setRecheckMismatch(changed);
        const context = values && Number.isFinite(values.scaleMPerUnit) && Number.isFinite(values.floorHeightM)
          ? ` Geprüft mit ${values.scaleMPerUnit} m/Einheit und ${values.floorHeightM} m Stockwerkhöhe.` : "";
        setError(`Version ${number} ist für den aktuellen Editor, Maßstab oder die aktuelle Höhe ungeeignet: ${reason instanceof Error ? reason.message : "Ungültige Geometrie."} Sie wurde nicht übernommen.${context}${changed ? " Das Stockwerk wurde geändert; bitte den Arbeitsbereich aktualisieren." : ""}${preview ? " Die bisherige Vorschau bleibt erhalten." : ""}`);
      }
    });
  }
  function restore() {
    if (!preview || !reviewed || conflict || recheckMismatch || !matchesCurrent(preview.version, floor, geometryVersion)) return;
    void request(async () => {
      const result = await getFloorGeometryVersion(floor.id, preview.version.version);
      if (!result.success) { setError(result.error); return; }
      const current = latest.current;
      if (current.conflict || !matchesCurrent(result.version, current.floor, current.geometryVersion)) {
        setRecheckMismatch(true);
        setError("Das Stockwerk wurde inzwischen geändert. Aktualisieren Sie den Arbeitsbereich, bevor Sie eine Version übernehmen.");
        return;
      }
      try {
        if (result.version.version !== preview.version.version) throw new Error("Die angeforderte Version stimmt nicht überein.");
        const geometry = validateHistoricalGeometry(result.version);
        if (result.version.savedAt !== preview.version.savedAt || JSON.stringify(geometry) !== JSON.stringify(preview.geometry)) {
          setPreview({ version: result.version, geometry });
          setReview(false);
          setError("Die gespeicherte Version hat sich seit der Vorschau geändert. Bitte die neue Vorschau erneut prüfen.");
          return;
        }
        if (current.onRestore(geometry, result.version.version)) setReview(false);
      } catch (reason) {
        setError(`Version ${preview.version.version} ist ungeeignet: ${reason instanceof Error ? reason.message : "Ungültige Geometrie."} Sie wurde nicht übernommen.`);
      }
    });
  }

  const stale = !!preview && (conflict || recheckMismatch || !matchesCurrent(preview.version, floor, geometryVersion));
  const bounds = preview ? geometryBounds({ walls: preview.geometry.walls, scaleMPerUnit: preview.version.current.scaleMPerUnit }, []) : null;
  return <details className="space-y-3 rounded-xl border bg-card p-4">
    <summary className="cursor-pointer font-semibold">Geometrie-Versionshistorie</summary>
    <p className="mt-3 text-sm">Gespeichert wurden nur Wände und Öffnungen, nicht Maßstab oder Stockwerkhöhe.
      Der ursprüngliche Maßstab und die ursprüngliche Höhe sind nicht rekonstruierbar. Die Vorschau und Prüfung
      verwenden die zuletzt geladenen, aktuell gespeicherten Stockwerkwerte, nicht unübernommene Formulareingaben.
      Plätze und Räume sind nicht enthalten. Versionsnummern können Lücken haben, etwa nach Änderungen von Maßstab oder Höhe.</p>
    <p className="text-sm">Eine Wiederherstellung ersetzt nur den lokalen Geometrieentwurf. Erst „Geometrie speichern“
      schreibt eine neue Version; der bestehende Konfliktschutz bleibt aktiv.</p>
    <button type="button" className={button} disabled={pending} onClick={() => loadVersions(null)}>
      {page ? "Versionsliste aktualisieren" : "Versionen laden"}
    </button>
    {pending && <p role="status">Geometrieversion wird geladen oder erneut geprüft …</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {recheckMismatch && !preview && <button type="button" className={button} onClick={onRefresh}>Arbeitsbereich aktualisieren</button>}
    {page && (page.versions.length === 0
      ? <p>Für dieses Stockwerk sind keine Geometrieversionen gespeichert.</p>
      : <ol className="space-y-2" aria-label="Gespeicherte Geometrieversionen">
        {page.versions.map(item => <li key={item.version} className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" className={button} disabled={pending} onClick={() => loadVersion(item.version)}>Version {item.version} ansehen</button>
          <time dateTime={item.savedAt}>{savedAt(item.savedAt)}</time>
        </li>)}
      </ol>)}
    {page?.nextCursor !== null && page?.nextCursor !== undefined &&
      <button type="button" className={button} disabled={pending} onClick={() => loadVersions(page.nextCursor)}>Weitere Versionen laden</button>}
    {preview && bounds && <div className="space-y-3 rounded border p-3">
      <h3 className="font-semibold">Vorschau: Version {preview.version.version} · {savedAt(preview.version.savedAt)}</h3>
      <p className="text-sm">{preview.geometry.walls.length} {preview.geometry.walls.length === 1 ? "Wand" : "Wände"} ·{" "}
        {preview.geometry.openings.length} {preview.geometry.openings.length === 1 ? "Öffnung" : "Öffnungen"}.
        Für diese Vorschau: {preview.version.current.scaleMPerUnit} m/Einheit und {preview.version.current.floorHeightM} m Stockwerkhöhe.
        Die damaligen Werte sind unbekannt.</p>
      <p className="text-sm">Wände dunkel, Türen braun gestrichelt, Fenster blau. Die Vorschau zeigt keine Plätze oder Räume.</p>
      <svg role="img" aria-label={`Vorschau der Geometrieversion ${preview.version.version}`} className="h-64 w-full rounded border bg-slate-50"
        viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}>
        <PlanObjects floor={{ ...floor, ...preview.geometry, scaleMPerUnit: preview.version.current.scaleMPerUnit,
          floorHeightM: preview.version.current.floorHeightM }} spaces={[]} />
      </svg>
      {stale && <div role="alert" className="space-y-2 text-sm">
        <p>Das angezeigte Stockwerk stimmt nicht mehr mit den für die Vorschau geladenen Werten überein.
          Bitte aktualisieren; lokale Eingaben bleiben bis zur bestätigten Übernahme erhalten.</p>
        <button type="button" className={button} onClick={onRefresh}>Arbeitsbereich aktualisieren</button>
      </div>}
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={reviewed} disabled={stale}
        onChange={event => setReview(event.target.checked)} />
        Ich habe die Geometrie mit dem aktuellen Maßstab und der aktuellen Höhe geprüft und weiß, dass die damaligen Werte fehlen.</label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={pending || stale || !reviewed} onClick={restore}>
          Version {preview.version.version} als lokalen Entwurf wiederherstellen
        </button>
        <button type="button" className={button} onClick={() => { setPreview(null); setReview(false); setRecheckMismatch(false); setError(""); }}>
          Vorschau schließen
        </button>
      </div>
    </div>}
  </details>;
}
