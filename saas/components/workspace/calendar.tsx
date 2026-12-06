"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { parseInstant } from "@/lib/workspace/availability";
import type { WorkspaceData } from "@/lib/workspace/types";
import { Empty, Panel, SelectField, Status, TextField } from "./common";
import { dateKey, displayDate, isLocalDateRangeCovered, shiftDay } from "./dates";

type View = "day" | "week" | "month" | "agenda";
const views: Record<View, string> = { day: "Tag", week: "Woche", month: "Monat", agenda: "Agenda" };
const calendarDate = (day: string) => new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

function calendarBookingTime(start: string, end: string, timezone: string) {
  if (dateKey(start, timezone) !== dateKey(end, timezone)) {
    return `${displayDate(start, timezone)} – ${displayDate(end, timezone)}`;
  }
  const format = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: timezone });
  return `${format.format(new Date(start))} – ${format.format(new Date(end))}`;
}

function lastOccupiedDay(end: string, timezone: string) {
  const fraction = /\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/i.exec(end)?.[1] ?? "";
  // Date.parse truncates sub-millisecond digits; only subtract a millisecond
  // when the exclusive end is exactly representable at millisecond precision.
  const lastMillisecond = Date.parse(end) - (/[1-9]/.test(fraction.slice(3)) ? 0 : 1);
  return dateKey(new Date(lastMillisecond), timezone);
}

export function WorkspaceCalendar({ data, now }: { data: WorkspaceData; now: string }) {
  const [view, setView] = useState<View>("agenda");
  const [day, setDay] = useState(dateKey(now, data.organization.defaultTimezone));
  const [locationId, setLocation] = useState("");
  const [floorId, setFloor] = useState("");
  const [spaceId, setSpace] = useState("");
  const [scope, setScope] = useState("all");
  const [kind, setKind] = useState("");
  const [person, setPerson] = useState("");
  const [team, setTeam] = useState("");
  const timezone = data.locations.find(l => l.id === locationId)?.timezone || data.organization.defaultTimezone;
  const floors = data.floors.filter(f => !locationId || f.locationId === locationId);
  const spaces = data.spaces.filter(s => floors.some(f => f.id === s.floorId) && (!floorId || s.floorId === floorId) && (!kind || s.kind === kind) && (!spaceId || s.id === spaceId));
  const teamMembers = data.teams.find(t => t.id === team)?.memberIds || [];
  const parsedBookings = data.bookings.filter(b => ["confirmed", "checked_in"].includes(b.status) && spaces.some(s => s.id === b.spaceId) && (scope !== "mine" || b.isOwn) && (!person || b.userId === person) && (!team || !!b.userId && teamMembers.includes(b.userId))).map(b => ({ ...b, calendarStart: parseInstant(b.startsAt) }));
  const invalidBookings = parsedBookings.some(b => b.calendarStart === null);
  const bookings = parsedBookings.filter((b): b is typeof b & { calendarStart: bigint } => b.calendarStart !== null);
  const selectedFloorId = floorId || data.spaces.find(s => s.id === spaceId)?.floorId;
  const selectedLocationId = locationId || data.floors.find(f => f.id === selectedFloorId)?.locationId;
  const blackouts = data.blackouts.filter(b => b.spaceId ? spaces.some(s => s.id === b.spaceId) : !selectedLocationId || !b.locationId || b.locationId === selectedLocationId);
  const weekday = (new Date(`${day}T12:00Z`).getUTCDay() + 6) % 7;
  let first = day;
  let count = 1;
  if (view === "week") { first = shiftDay(day, -weekday); count = 7; }
  if (view === "month") {
    const monthStart = `${day.slice(0, 7)}-01`;
    first = shiftDay(monthStart, -((new Date(`${monthStart}T12:00Z`).getUTCDay() + 6) % 7)); count = 42;
  }
  if (view === "agenda") count = 30;
  const days = Array.from({ length: count }, (_, i) => shiftDay(first, i));
  const rangeCovered = isLocalDateRangeCovered(data.occupancyWindow, first, days[count - 1], timezone);
  const complete = rangeCovered && !invalidBookings;
  const onDay = (start: string, end: string, selected: string) => dateKey(start, timezone) <= selected && lastOccupiedDay(end, timezone) >= selected;
  function move(direction: number) {
    if (view === "month") {
      const current = new Date(`${day.slice(0, 7)}-01T12:00Z`);
      current.setUTCMonth(current.getUTCMonth() + direction);
      setDay(current.toISOString().slice(0, 10));
    } else setDay(shiftDay(day, direction * (view === "week" ? 7 : view === "agenda" ? 30 : 1)));
  }
  return <>
    <Panel>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Kalenderansicht">{Object.entries(views).map(([v, label]) => <Button key={v} variant={view === v ? "default" : "outline"} className="min-h-11" aria-pressed={view === v} onClick={() => setView(v as View)}>{label}</Button>)}</div>
        <div className="flex items-center gap-2"><Button variant="outline" size="icon-lg" aria-label="Vorheriger Zeitraum" onClick={() => move(-1)}><ChevronLeft /></Button><Button variant="outline" className="min-h-11" onClick={() => setDay(dateKey(now, timezone))}>Heute</Button><Button variant="outline" size="icon-lg" aria-label="Nächster Zeitraum" onClick={() => move(1)}><ChevronRight /></Button></div>
      </div>
      <div className="workspace-form-grid mt-5">
        <TextField label="Kalenderdatum" type="date" value={day} onChange={e => { if (e.target.value) setDay(e.target.value); }} />
        <SelectField label="Kalenderstandort" value={locationId} onChange={e => { setLocation(e.target.value); setFloor(""); setSpace(""); }}><option value="">Alle Standorte</option>{data.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField>
        <SelectField label="Kalenderstockwerk" value={floorId} onChange={e => { setFloor(e.target.value); setSpace(""); }}><option value="">Alle Stockwerke</option>{floors.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</SelectField>
        <SelectField label="Kalendertyp" value={kind} onChange={e => { setKind(e.target.value); setSpace(""); }}><option value="">Alle Typen</option><option value="desk">Arbeitsplätze</option><option value="meeting_room">Besprechungsräume</option><option value="phone_booth">Telefonkabinen</option></SelectField>
        <SelectField label="Kalenderplatz" value={spaceId} onChange={e => setSpace(e.target.value)}><option value="">Alle Plätze</option>{data.spaces.filter(s => floors.some(f => f.id === s.floorId) && (!floorId || s.floorId === floorId) && (!kind || s.kind === kind)).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
        <SelectField label="Sichtbarkeit" value={scope} onChange={e => setScope(e.target.value)}><option value="all">Alle sichtbaren Belegungen</option><option value="mine">Nur meine Buchungen</option></SelectField>
        {data.membership.role !== "employee" && <><SelectField label="Person" value={person} onChange={e => setPerson(e.target.value)}><option value="">Alle berechtigten Personen</option>{data.members.map(m => <option key={m.id} value={m.userId}>{m.displayName}</option>)}</SelectField><SelectField label="Team" value={team} onChange={e => setTeam(e.target.value)}><option value="">Alle Teams</option>{data.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</SelectField></>}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Zeitzone: {timezone}. Fremde Buchungen erscheinen ohne persönliche Details als „Belegt“. Sperrzeiten werden aus denselben Daten wie die Buchungssuche gelesen.</p>
      {invalidBookings && <p role="alert" className="mt-3 text-sm">Eine oder mehrere Buchungen haben eine ungültige Startzeit und können nicht angezeigt werden. Die Belegung ist möglicherweise unvollständig.</p>}
      {!rangeCovered && <p role="status" className="mt-3 text-sm text-muted-foreground">Für den angezeigten Zeitraum sind Belegungen nicht vollständig geladen. Sichtbare Einträge können unvollständig sein.</p>}
    </Panel>
    <h2 className="text-xl font-semibold">{calendarDate(first)}{count > 1 && ` – ${calendarDate(days[count - 1])}`}</h2>
    <div className={view === "month" ? "workspace-month" : view === "week" ? "grid gap-3 md:grid-cols-2 xl:grid-cols-4" : "space-y-4"}>
      {days.map(selected => {
        const entries = bookings.filter(b => onDay(b.startsAt, b.endsAt, selected)).sort((a, b) => a.calendarStart < b.calendarStart ? -1 : a.calendarStart > b.calendarStart ? 1 : 0);
        const blocks = blackouts.filter(b => onDay(b.startsAt, b.endsAt, selected));
        if (view === "agenda" && !entries.length && !blocks.length) return null;
        return <section key={selected} className={`workspace-calendar-day ${dateKey(now, timezone) === selected ? "workspace-today" : ""}`}>
          <button className="mb-3 text-left text-sm font-semibold text-primary underline-offset-4 hover:underline" onClick={() => { setDay(selected); setView("day"); }}>{new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${selected}T12:00Z`))}</button>
          <ul className="space-y-2">{entries.map(b => {
            const space = data.spaces.find(s => s.id === b.spaceId);
            return <li key={b.id} className={`workspace-calendar-event ${b.isOwn ? "workspace-calendar-own" : ""}`} data-testid={`calendar-booking-${b.id}`}><p className="font-medium">{space?.name || "Platz"}</p><p>{b.isOwn || b.userId ? b.title || "Buchung" : "Belegt"}</p><p>{calendarBookingTime(b.startsAt, b.endsAt, timezone)}</p>{b.isOwn && <Status tone="blue">Eigene Buchung</Status>}{(b.isOwn || b.userId) && <Link href="/meine-buchungen" className="mt-1 block underline">Buchung verwalten</Link>}</li>;
          })}{blocks.map(b => <li key={b.id} className="workspace-calendar-block"><p className="font-medium">⊘ Sperrzeit: {b.reason}</p><p>{b.spaceId ? data.spaces.find(s => s.id === b.spaceId)?.name : data.locations.find(l => l.id === b.locationId)?.name || "Alle Standorte"}</p><p>{displayDate(b.startsAt, timezone)} – {displayDate(b.endsAt, timezone)}</p></li>)}</ul>
          {!entries.length && !blocks.length && <p className="text-xs text-muted-foreground">{invalidBookings ? "Belegung für diesen Tag möglicherweise unvollständig." : isLocalDateRangeCovered(data.occupancyWindow, selected, selected, timezone) ? "Keine Belegung" : "Belegung für diesen Tag nicht vollständig geladen."}</p>}
        </section>;
      })}
    </div>
    {view === "agenda" && !days.some(d => bookings.some(b => onDay(b.startsAt, b.endsAt, d)) || blackouts.some(b => onDay(b.startsAt, b.endsAt, d))) && <Empty>{complete ? "Keine Buchungen oder Sperrzeiten in den angezeigten 30 Tagen." : "Für den angezeigten Zeitraum liegen keine vollständigen Belegungsdaten vor."}</Empty>}
    <Link href="/buchen" className="text-primary underline">Neue Buchung anlegen</Link>
  </>;
}
