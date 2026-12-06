"use client";

import Link from "next/link";
import { useState } from "react";
import { Activity, CalendarCheck, MapPin, Users, Printer, ArrowUpRight, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { geometryBounds, openingSegment } from "@/lib/floorplan/geometry";
import { containsInstant, spaceAvailabilityAt } from "@/lib/workspace/availability";
import type { WorkspaceData } from "@/lib/workspace/types";
import { dateKey, displayDate, isLocalDateRangeCovered, shiftDay } from "./dates";
import { Empty, Panel, ScrollableTable, SelectField, TextField } from "./common";
import { SpatialPlan } from "./spatial-plan";

export function Dashboard({ data, now }: { data: WorkspaceData; now: string }) {
  const [floorId, setFloorId] = useState(data.floors[0]?.id ?? "");
  const floor = data.floors.find(item => item.id === floorId) ?? data.floors[0];
  const floorSpaces = data.spaces.filter(space => space.floorId === floor?.id);
  const timezone = data.organization.defaultTimezone;
  const today = dateKey(now, timezone);
  const active = data.bookings.filter(b => ["confirmed", "checked_in"].includes(b.status));
  const spaceStates = data.spaces.map(s => spaceAvailabilityAt(s, now, data.bookings, data.blackouts, data.floors, data.zones, data.occupancyWindow));
  const currentOccupancyKnown = !!data.occupancyWindow && containsInstant(data.occupancyWindow.startsAt, data.occupancyWindow.endsAt, now) && !spaceStates.includes("unchecked");
  const free = spaceStates.filter(state => state === "available").length;
  const booked = new Set(active.filter(b => containsInstant(b.startsAt, b.endsAt, now)).map(b => b.spaceId)).size;
  const own = active.filter(b => b.isOwn && b.endsAt > now).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const weekDays = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6));
  const counts = weekDays.map(day => active.filter(b => dateKey(b.startsAt, timezone) === day).length);
  const max = Math.max(...counts, 1);
  const previous = active.filter(b => { const d = dateKey(b.startsAt, timezone); return d >= shiftDay(today, -13) && d < shiftDay(today, -6); }).length;
  const current = counts.reduce((a, b) => a + b, 0);
  const difference = current - previous;
  const metrics = [
    { label: "Jetzt verfügbare Plätze", value: currentOccupancyKnown ? free : "–", detail: currentOccupancyKnown ? `von ${data.spaces.length} angelegten Plätzen` : "Belegung nicht vollständig geprüft", icon: MapPin, color: "var(--kpi-green)" },
    { label: "Jetzt belegte Plätze", value: currentOccupancyKnown ? booked : "–", detail: currentOccupancyKnown ? "aus bestätigten Buchungen" : "Belegung nicht vollständig geprüft", icon: Activity, color: "var(--kpi-orange)" },
    { label: "Meine nächsten Buchungen", value: own.length, detail: "laufend und zukünftig", icon: CalendarCheck, color: "var(--kpi-violet)" },
    { label: "Aktive Mitglieder", value: data.members.filter(m => m.active).length, detail: "im berechtigten Datenumfang", icon: Users, color: "var(--kpi-blue)" },
  ];
  return <>
    <div className="dashboard-layout">
      <section className="dashboard-plan workspace-panel" aria-labelledby="dashboard-plan-title">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><p className="dashboard-eyebrow"><Layers size={15} aria-hidden="true" /> Dein Arbeitsbereich</p><h2 id="dashboard-plan-title" className="mt-2 text-xl font-semibold">Grundriss im Überblick</h2><p className="mt-1 text-sm text-muted-foreground">Gespeicherte Räume und Plätze zum aktuellen Zeitpunkt</p></div>
          <Link href="/grundriss" className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-card px-4 text-sm font-semibold text-primary">Grundriss öffnen <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </div>
        {floor ? <>
          <label className="mt-5 inline-grid max-w-full gap-1 text-sm font-medium">Stockwerk
            <select className="workspace-select" value={floor.id} onChange={event => setFloorId(event.target.value)}>
              {data.floors.map(item => <option key={item.id} value={item.id}>{data.locations.find(location => location.id === item.locationId)?.name ?? "Standort"} · {item.name}</option>)}
            </select>
          </label>
          {floor.walls.length || floorSpaces.length ? <DashboardPlan data={data} floor={floor} spaces={floorSpaces} now={now} /> : <div className="dashboard-plan-empty"><Empty>Für dieses Stockwerk sind noch keine Wände oder Plätze hinterlegt.</Empty><Link href="/editor" className="mt-4 inline-block text-sm font-medium text-primary underline">Grundriss bearbeiten</Link></div>}
        </> : <div className="dashboard-plan-empty"><Empty>Noch kein Stockwerk vorhanden. Ein Administrator kann unter „Büro verwalten“ einen Standort und ein Stockwerk anlegen.</Empty><Link href="/buero-verwalten" className="mt-4 inline-block text-sm font-medium text-primary underline">Büro verwalten</Link></div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm text-muted-foreground"><span>{floorSpaces.length} {floorSpaces.length === 1 ? "Platz oder Raum" : "Plätze und Räume"} im Stockwerk</span><Link href="/buchen" className="font-semibold text-primary underline">Platz finden →</Link></div>
      </section>
      <div className="dashboard-insights">
        <div className="grid gap-4 sm:grid-cols-2">{metrics.map(metric => <Panel key={metric.label} className="dashboard-metric"><div className="mb-4 flex items-center justify-between gap-2"><span className="workspace-icon" style={{ color: metric.color }}><metric.icon size={21} aria-hidden="true" /></span></div><p className="text-sm text-muted-foreground">{metric.label}</p><p className="my-2 text-3xl font-bold text-heading">{metric.value}</p><p className="text-xs text-muted-foreground">{metric.detail}</p></Panel>)}</div>
        <Panel title="Deine nächsten Buchungen">{own.length ? <ul className="divide-y">{own.slice(0, 4).map(b => <li className="py-3 first:pt-0" key={b.id}><p className="font-semibold">{data.spaces.find(s => s.id === b.spaceId)?.name || "Platz"}</p><p className="mt-1 text-sm text-muted-foreground">{displayDate(b.startsAt, timezone)}</p><p className="mt-1 text-sm">{b.title || "Bürotag"}</p></li>)}</ul> : <Empty>Noch keine anstehenden Buchungen.</Empty>}<Link className="mt-5 inline-block text-sm font-medium text-primary underline" href="/meine-buchungen">Alle Buchungen verwalten →</Link></Panel>
      </div>
    </div>
    <div className="grid gap-5">
      <Panel title="Buchungsverlauf · letzte 7 Tage"><div className="mb-6 flex flex-wrap items-baseline gap-2"><span className="text-3xl font-bold">{current}</span><span className="text-sm text-muted-foreground">aktive Buchungen mit Beginn im Zeitraum</span></div>
        <div className="workspace-chart" role="img" aria-label={weekDays.map((d, i) => `${d}: ${counts[i]} Buchungen`).join("; ")}>{weekDays.map((d, i) => <div key={d} className="workspace-chart-column"><span className="text-xs font-medium">{counts[i]}</span><div className="workspace-chart-bar" style={{ height: `${Math.max(3, counts[i] / max * 145)}px` }} /><span className="text-xs text-muted-foreground">{new Intl.DateTimeFormat("de-DE", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00Z`))}</span></div>)}</div>
        <p className="mt-5 border-t pt-4 text-sm text-muted-foreground">{previous ? `${difference >= 0 ? "+" : ""}${difference} Buchungen gegenüber den vorherigen 7 Tagen (${previous}).` : "Kein Vergleichswert im vorherigen 7-Tage-Zeitraum."}</p>
        <p className="mt-2 text-xs text-muted-foreground">Vergangene Buchungen anderer Personen können je nach Rolle und geladenem Zeitraum fehlen; der Verlauf ist dann unvollständig.</p>
      </Panel>
    </div>
    <p className="text-xs text-muted-foreground">Stand: {displayDate(now, timezone)} ({timezone}). Kennzahlen basieren auf den vom Server freigegebenen Daten des Arbeitsbereichs, nicht auf synthetischen Hochrechnungen.</p>
  </>;
}

function DashboardPlan({ data, floor, spaces, now }: { data: WorkspaceData; floor: WorkspaceData["floors"][number]; spaces: WorkspaceData["spaces"]; now: string }) {
  const [view, setView] = useState<"spatial" | "plan">("spatial");
  const bounds = geometryBounds(floor, spaces);
  const states = {
    available: { color: "#16805a", label: "Frei" },
    booked: { color: "#b65a19", label: "Belegt" },
    own: { color: "#245eaa", label: "Eigene Buchung" },
    unavailable: { color: "#64748b", label: "Nicht verfügbar" },
    unchecked: { color: "#475569", label: "Ungeprüft" },
  };
  const stateFor = (space: WorkspaceData["spaces"][number]) => states[spaceAvailabilityAt(space, now, data.bookings, data.blackouts, data.floors, data.zones, data.occupancyWindow)];
  return <>
    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Ansicht des Grundrisses">
      <Button variant={view === "spatial" ? "default" : "outline"} className="min-h-11" aria-pressed={view === "spatial"} onClick={() => setView("spatial")}>Räumlich</Button>
      <Button variant={view === "plan" ? "default" : "outline"} className="min-h-11" aria-pressed={view === "plan"} onClick={() => setView("plan")}>Von oben</Button>
    </div>
    <div className="dashboard-plan-canvas">
      {view === "spatial" ? <SpatialPlan floor={floor} spaces={spaces} stateFor={stateFor} /> :
      <svg role="img" aria-label={`Grundriss ${floor.name}. Die Platzstatus stehen in der folgenden Liste.`} viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`} className="h-full w-full">
        {spaces.map(space => {
          const state = stateFor(space);
          const props = { fill: state.color, fillOpacity: 0.18, stroke: state.color, strokeWidth: 0.06 / floor.scaleMPerUnit };
          return <g key={space.id}><title>{space.name}: {state.label}</title>{space.polygon.length >= 3 ? <polygon points={space.polygon.map(point => `${point.x},${point.y}`).join(" ")} {...props} /> : <circle cx={space.position.x} cy={space.position.y} r={0.12 / floor.scaleMPerUnit} fill={state.color} />}<text x={space.position.x} y={space.position.y} textAnchor="middle" dominantBaseline="middle" fontSize={0.25 / floor.scaleMPerUnit} fill="#20364c">{space.name}</text></g>;
        })}
        {floor.walls.map(wall => <line key={wall.id} x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2} stroke="#42627b" strokeWidth={wall.thicknessM / floor.scaleMPerUnit} />)}
        {floor.openings.map(opening => {
          const wall = floor.walls.find(item => item.id === opening.wallId);
          if (!wall) return null;
          const [a, b] = openingSegment(wall, opening, floor.scaleMPerUnit);
          return <line key={opening.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={opening.kind === "door" ? "#f5f9fc" : "#62a7c7"} strokeWidth={(wall.thicknessM + 0.04) / floor.scaleMPerUnit} />;
        })}
      </svg>}
    </div>
    <p className="mt-3 text-xs text-muted-foreground">Schematische Ansicht gespeicherter Wände, Öffnungen und Platzpositionen. Räumliche Wandflächen ohne Wandstärke; Punkte sind keine Möbel.</p>
    {spaces.length ? <details className="mt-4 text-sm"><summary className="min-h-11 cursor-pointer py-3 font-medium">Plätze und Status anzeigen ({spaces.length})</summary><ul className="dashboard-space-list">{spaces.map(space => <li key={space.id}><span>{space.name}</span><span>{stateFor(space).label}</span></li>)}</ul></details> : <p className="mt-4 text-sm text-muted-foreground">Für dieses Stockwerk sind noch keine Plätze hinterlegt.</p>}
  </>;
}

export function Reports({ data, now }: { data: WorkspaceData; now: string }) {
  const [locationId, setLocation] = useState("");
  const timezone = data.locations.find(location => location.id === locationId)?.timezone ?? data.organization.defaultTimezone;
  const today = dateKey(now, timezone);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const valid = !!from && !!to && from <= to;
  const complete = valid && isLocalDateRangeCovered(data.occupancyWindow, from, to, timezone);
  const spaces = data.spaces.filter(s => !locationId || data.floors.some(f => f.id === s.floorId && f.locationId === locationId));
  const bookings = valid ? data.bookings.filter(b => spaces.some(s => s.id === b.spaceId) && dateKey(b.startsAt, timezone) >= from && dateKey(b.startsAt, timezone) <= to) : [];
  const active = bookings.filter(b => ["confirmed", "checked_in"].includes(b.status));
  const hours = active.reduce((sum, b) => sum + (Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 3600000, 0);
  const usage = spaces.map(s => ({ space: s, count: active.filter(b => b.spaceId === s.id).length, hours: active.filter(b => b.spaceId === s.id).reduce((sum, b) => sum + (Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 3600000, 0) })).sort((a, b) => b.hours - a.hours);
  const startHours = new Map<string, number>();
  const months = new Map<string, { count: number; hours: number }>();
  const hourFormat = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", hourCycle: "h23", timeZone: timezone });
  for (const booking of active) {
    const hour = hourFormat.formatToParts(new Date(booking.startsAt)).find(part => part.type === "hour")?.value;
    if (!hour) throw new Error("Buchungsstunde konnte nicht ermittelt werden.");
    startHours.set(hour, (startHours.get(hour) ?? 0) + 1);
    const month = dateKey(booking.startsAt, timezone).slice(0, 7);
    const total = months.get(month) ?? { count: 0, hours: 0 };
    total.count++;
    total.hours += (Date.parse(booking.endsAt) - Date.parse(booking.startsAt)) / 3600000;
    months.set(month, total);
  }
  const peakStarts = [...startHours].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const zoneUsage = data.zones.map(zone => {
    const zoneSpaces = usage.filter(row => row.space.zoneId === zone.id);
    const zoneHours = zoneSpaces.reduce((sum, row) => sum + row.hours, 0);
    return { zone, count: zoneSpaces.length, hours: zoneHours, perSpace: zoneSpaces.length ? zoneHours / zoneSpaces.length : 0 };
  }).filter(row => row.count > 0).sort((a, b) => a.perSpace - b.perSpace || a.zone.name.localeCompare(b.zone.name));
  const teamPresence = data.teams.map(team => ({
    team,
    checkedIn: new Set(active.filter(b => b.status === "checked_in" && b.checkedInAt && b.userId && team.memberIds.includes(b.userId)).map(b => b.userId)).size,
  }));
  const formatHours = (value: number) => value.toLocaleString("de-DE", { maximumFractionDigits: 1 });
  return <>
    <Panel title="Berichtszeitraum"><div className="workspace-form-grid print:hidden"><TextField label="Von Datum" type="date" value={from} onChange={e => setFrom(e.target.value)} /><TextField label="Bis Datum" type="date" value={to} onChange={e => setTo(e.target.value)} /><SelectField label="Berichtsstandort" value={locationId} onChange={e => setLocation(e.target.value)}><option value="">Alle Standorte</option>{data.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField></div><p className="mt-4 text-sm text-muted-foreground">{data.organization.name} · {from} bis {to} · {timezone}</p>{!valid && <p className="workspace-error mt-4" role="alert">Bitte gültigen Zeitraum wählen.</p>}{valid && !complete && <p role="status" className="mt-3 text-sm text-muted-foreground">Für diesen Zeitraum sind Belegungen nicht vollständig geladen. Die Auswertung kann unvollständig sein.</p>}</Panel>
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-2xl text-sm text-muted-foreground">Auswertung aller sichtbaren Buchungen, deren Beginn im Zeitraum liegt. Vollständige Dauer je Buchung; keine angenommene Öffnungszeit oder erfundene Auslastungsquote.</p><Button variant="outline" className="min-h-11 print:hidden" disabled={!valid} onClick={() => window.print()}><Printer aria-hidden="true" />Browser-Druck / als PDF speichern</Button></div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[{ label: "Aktive Buchungen", value: active.length }, { label: "Gebuchte Stunden", value: formatHours(hours) }, { label: "Stornierungen", value: bookings.filter(b => b.status === "cancelled").length, detail: "Nur sichtbare Stornierungen; je nach Rolle und geladenem Zeitraum kann die Zahl unvollständig sein." }, { label: "Check-ins", value: bookings.filter(b => b.status === "checked_in").length }].map(m => <Panel key={m.label}><p className="text-sm text-muted-foreground">{m.label}</p><p className="mt-2 text-3xl font-bold">{m.value}</p>{m.detail && <p className="mt-2 text-xs text-muted-foreground">{m.detail}</p>}</Panel>)}</div>
    <Panel title="Nutzung nach Platz">{usage.length ? <><ScrollableTable label="Nutzung nach Platz"><table className="workspace-table"><thead><tr><th>Platz</th><th>Buchungen</th><th>Stunden</th><th>Anteil an gebuchten Stunden</th></tr></thead><tbody>{usage.map(u => <tr key={u.space.id}><th scope="row">{u.space.name}</th><td>{u.count}</td><td>{formatHours(u.hours)}</td><td>{hours > 0 ? <div className="flex items-center gap-3"><meter className="w-24 accent-primary" value={u.hours} max={hours} aria-label={`Stundenanteil ${u.space.name}`} />{Math.round(u.hours / hours * 100)} %</div> : "–"}</td></tr>)}</tbody></table></ScrollableTable>{hours === 0 && <p className="mt-3 text-sm text-muted-foreground">Ohne gebuchte Stunden ist kein Anteil berechenbar.</p>}</> : <Empty>Keine Plätze im ausgewählten Standort.</Empty>}</Panel>
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title="Häufige Buchungsstarts">
        <p className="mb-4 text-sm text-muted-foreground">Buchungsbeginn je Stunde in {timezone}; dies misst keine gleichzeitige Anwesenheit.</p>
        {peakStarts.length ? <ul className="space-y-2">{peakStarts.map(([hour, count]) => <li key={hour} className="flex justify-between gap-3"><span>{hour}:00 – {hour}:59 Uhr</span><span>{count} {count === 1 ? "Buchung" : "Buchungen"}</span></li>)}</ul> : <Empty>Keine aktiven Buchungen im Zeitraum.</Empty>}
      </Panel>
      <Panel title="Ruhige Zonen">
        <p className="mb-4 text-sm text-muted-foreground">Aufsteigend nach gebuchten Stunden pro angelegtem Platz. Die Werte sind keine Auslastungsquoten.</p>
        {zoneUsage.length ? <ScrollableTable label="Ruhige Zonen"><table className="workspace-table"><thead><tr><th>Zone</th><th>Plätze</th><th>Stunden</th><th>Stunden je Platz</th></tr></thead><tbody>{zoneUsage.map(row => <tr key={row.zone.id}><th scope="row">{row.zone.name}</th><td>{row.count}</td><td>{formatHours(row.hours)}</td><td>{formatHours(row.perSpace)}</td></tr>)}</tbody></table></ScrollableTable> : <Empty>Keine Zonen mit zugeordneten Plätzen im ausgewählten Standort.</Empty>}
      </Panel>
      <Panel title="Team-Anwesenheit">
        <p className="mb-4 text-sm text-muted-foreground">Einzigartige Personen mit bestätigtem Check-in zu Buchungen mit Beginn im Zeitraum, anhand der aktuellen Teamzuordnung. Nur namentlich sichtbare Daten; je nach Rolle kann die Auswertung unvollständig sein.</p>
        {teamPresence.length ? <ul className="space-y-2">{teamPresence.map(({ team, checkedIn }) => <li key={team.id} className="flex justify-between gap-3"><span>{team.name}</span><span>{checkedIn} {checkedIn === 1 ? "Person" : "Personen"}</span></li>)}</ul> : <Empty>Keine Teams angelegt.</Empty>}
      </Panel>
      <Panel title="Buchungen nach Monat">
        <p className="mb-4 text-sm text-muted-foreground">Buchungen nach Beginn und ihre vollständige Dauer. Ohne hinterlegte verfügbare Öffnungszeiten wird keine Auslastungsquote berechnet.</p>
        {months.size ? <ScrollableTable label="Buchungen nach Monat"><table className="workspace-table"><thead><tr><th>Monat</th><th>Buchungen</th><th>Stunden</th></tr></thead><tbody>{[...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, total]) => <tr key={month}><th scope="row">{month}</th><td>{total.count}</td><td>{formatHours(total.hours)}</td></tr>)}</tbody></table></ScrollableTable> : <Empty>Keine aktiven Buchungen im Zeitraum.</Empty>}
      </Panel>
    </div>
    <p className="text-xs text-muted-foreground">Erstellt {displayDate(now, timezone)}. Der PDF-Export erfolgt ausschließlich über den Druckdialog deines Browsers („Als PDF speichern“); kein externer Exportdienst ist konfiguriert.</p>
  </>;
}
