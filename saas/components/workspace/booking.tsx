"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, MapPin, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getBookingAvailability } from "@/lib/workspace/actions";
import type { Booking, BookingAvailability, BookingAvailabilityResult, Space, WorkspaceData } from "@/lib/workspace/types";
import { isOccupancyPeriodCovered, spaceAvailability } from "@/lib/workspace/availability";
import { ActionForm, Empty, Panel, SelectField, Status, TextField } from "./common";
import { dateKey, displayDate, kindLabels, localInput, spaceStatusLabels, toInstant } from "./dates";

function bookingActionContext(data: WorkspaceData, space?: Space, booking?: Booking) {
  const floor = data.floors.find(f => f.id === space?.floorId);
  const location = data.locations.find(l => l.id === floor?.locationId);
  const timezone = location?.timezone || data.organization.defaultTimezone;
  const person = booking && !booking.isOwn
    ? `für ${data.members.find(m => m.userId === booking.userId)?.displayName || "berechtigte Person"}`
    : undefined;
  return [
    space?.name || "Nicht mehr vorhandener Platz",
    floor?.name,
    location?.name,
    booking ? `${displayDate(booking.startsAt, timezone)} (${timezone})` : undefined,
    person,
  ].filter(Boolean).join(" · ");
}

export function BookingDialog({ data, space, booking, day, start = "09:00", end = "17:00", trigger = "Buchen", disabled = false, onBooked }: {
  data: WorkspaceData; space: Space; booking?: Booking; day: string; start?: string; end?: string; trigger?: string; disabled?: boolean;
  onBooked?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [opening, setOpening] = useState(0);
  const [saved, setSaved] = useState(false);
  const location = data.locations.find(l => l.id === data.floors.find(f => f.id === space.floorId)?.locationId);
  const timezone = location?.timezone || data.organization.defaultTimezone;
  const isManager = data.membership.role !== "employee";
  const managedMembers = new Set(data.teams.filter(team => team.managerId === data.currentUser.id).flatMap(team => team.memberIds));
  const members = data.members.filter(member => member.userId !== data.currentUser.id && (
    member.userId === booking?.userId || (member.active && (!booking || data.membership.role === "admin" || managedMembers.has(member.userId)))
  ));
  return <>
    <Button variant={booking ? "outline" : "default"} className="min-h-11" aria-label={`${trigger}: ${bookingActionContext(data, space, booking)}`} disabled={disabled} onClick={() => { setSaved(false); setOpening(value => value + 1); ref.current?.showModal(); }}>{trigger}</Button>
    {saved && <p role="status" className="text-sm text-muted-foreground">{booking && isManager ? "Buchung gespeichert. Die ausgewählte Person ist als Buchungsinhaber hinterlegt." : "Buchung gespeichert."}</p>}
    <dialog ref={ref} className="workspace-dialog" aria-labelledby={headingId} onClick={event => { if (event.target === event.currentTarget) ref.current?.close(); }}>
      <div className="mb-5 flex items-start justify-between gap-3"><div><h2 id={headingId} className="text-xl font-bold">{booking ? "Buchung ändern" : "Platz buchen"}</h2><p className="mt-1 text-sm text-muted-foreground">{space.name} · {location?.name} · {timezone}</p></div><Button size="icon-lg" variant="ghost" aria-label="Dialog schließen" onClick={() => ref.current?.close()}><X /></Button></div>
      <ActionForm key={opening} action="book" submit={booking ? "Änderung speichern" : "Verbindlich buchen"} values={{ spaceId: space.id, ...(booking ? { bookingId: booking.id } : {}) }} onSuccess={() => { ref.current?.close(); setSaved(true); onBooked?.(); }} transform={form => {
        form.set("startsAt", toInstant(String(form.get("startsAt")), timezone));
        form.set("endsAt", toInstant(String(form.get("endsAt")), timezone));
      }}>
        <TextField label="Beginn" name="startsAt" type="datetime-local" required defaultValue={booking ? localInput(booking.startsAt, timezone) : `${day}T${start}`} />
        <TextField label="Ende" name="endsAt" type="datetime-local" required defaultValue={booking ? localInput(booking.endsAt, timezone) : `${day}T${end}`} />
        <TextField label="Titel (optional)" name="title" maxLength={160} defaultValue={booking?.title || ""} />
        {isManager ? <SelectField label="Buchen für" name="userId" defaultValue={booking?.userId || data.currentUser.id}>
          <option value={data.currentUser.id}>Mich selbst</option>
          {members.map(m => <option value={m.userId} key={m.id}>{m.displayName}{!m.active ? " (inaktiv)" : ""}</option>)}
          {booking?.userId && booking.userId !== data.currentUser.id && !members.some(m => m.userId === booking.userId) && <option value={booking.userId}>Bisherige Person (nicht verfügbar)</option>}
        </SelectField> : <p className="text-sm text-muted-foreground">Buchung für {data.currentUser.displayName}</p>}
        {booking && isManager && <p className="text-sm text-muted-foreground">Eine andere Person auszuwählen überträgt die Buchung beim Speichern. Beide Personen werden benachrichtigt.</p>}
        <p className="text-xs text-muted-foreground">{!booking && "Die Anzeige gilt für den Suchzeitraum und ist eine Momentaufnahme. "}Geänderte Zeiten, Verfügbarkeit, Team-Berechtigungen und Buchungsregeln werden beim Speichern serverseitig geprüft. Keine Serienbuchung.</p>
      </ActionForm>
    </dialog>
  </>;
}

export function BookingSearch({ data, now }: { data: WorkspaceData; now: string }) {
  const [locationId, setLocation] = useState(data.locations[0]?.id || "");
  const [floorId, setFloor] = useState("");
  const [day, setDay] = useState(dateKey(now, data.locations[0]?.timezone || data.organization.defaultTimezone));
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [kind, setKind] = useState("");
  const [zone, setZone] = useState("");
  const [amenity, setAmenity] = useState("");
  const [search, setSearch] = useState("");
  const [filterSnapshot, setFilterSnapshot] = useState(data);
  const [revision, setRevision] = useState(0);
  const [invalidatedSnapshot, setInvalidatedSnapshot] = useState<WorkspaceData | null>(null);
  const [response, setResponse] = useState<{ key: string; snapshot: WorkspaceData; result: BookingAvailabilityResult } | null>(null);
  if (filterSnapshot !== data) {
    setFilterSnapshot(data);
    const nextLocation = data.locations.some(location => location.id === locationId) ? locationId : data.locations[0]?.id || "";
    const nextFloor = data.floors.some(floor => floor.id === floorId && floor.locationId === nextLocation) ? floorId : "";
    const nextZone = data.zones.some(item => item.id === zone && data.floors.some(floor =>
      floor.id === item.floorId && floor.locationId === nextLocation && (!nextFloor || floor.id === nextFloor)
    )) ? zone : "";
    if (locationId !== nextLocation) setLocation(nextLocation);
    if (floorId !== nextFloor) setFloor(nextFloor);
    if (zone !== nextZone) setZone(nextZone);
    if (amenity && !data.spaces.some(space => space.amenities.includes(amenity))) setAmenity("");
  }
  const timezone = data.locations.find(l => l.id === locationId)?.timezone || data.organization.defaultTimezone;
  let startsAt = "", endsAt = "", error = "";
  try { startsAt = toInstant(`${day}T${start}`, timezone); endsAt = toInstant(`${day}T${end}`, timezone); if (startsAt >= endsAt) error = "Das Ende muss nach dem Beginn liegen."; }
  catch (e) { error = e instanceof Error ? e.message : "Bitte Zeitraum prüfen."; }
  const snapshotCovers = !error && data !== invalidatedSnapshot && isOccupancyPeriodCovered(data.occupancyWindow, startsAt, endsAt);
  const requestKey = `${startsAt}|${endsAt}|${revision}`;
  const result = response?.key === requestKey && response.snapshot === data ? response.result : null;
  useEffect(() => {
    if (error || snapshotCovers) return;
    let active = true;
    void (async () => {
      try {
        let next = await getBookingAvailability(startsAt, endsAt);
        if (next.success && (next.availability.window.startsAt !== startsAt || next.availability.window.endsAt !== endsAt ||
            !isOccupancyPeriodCovered(next.availability.window, startsAt, endsAt))) {
          next = { success: false, error: "Die Belegungsdaten passen nicht zum gewählten Zeitraum. Bitte erneut prüfen." };
        }
        if (active) setResponse({ key: requestKey, snapshot: data, result: next });
      } catch {
        if (active) setResponse({ key: requestKey, snapshot: data, result: { success: false, error: "Verfügbarkeit konnte nicht geprüft werden. Bitte erneut versuchen." } });
      }
    })();
    return () => { active = false; };
  }, [data, startsAt, endsAt, error, snapshotCovers, requestKey]);
  const availability: BookingAvailability | null = snapshotCovers && data.occupancyWindow
    ? { window: data.occupancyWindow, bookings: data.bookings, blackouts: data.blackouts }
    : result?.success ? result.availability : null;
  const floors = data.floors.filter(f => !locationId || f.locationId === locationId);
  const spaces = data.spaces.filter(s => floors.some(f => f.id === s.floorId) && (!floorId || s.floorId === floorId) && (!kind || s.kind === kind) && (!zone || s.zoneId === zone) && (!amenity || s.amenities.includes(amenity)) && s.name.toLocaleLowerCase("de").includes(search.toLocaleLowerCase("de")));
  const amenities = [...new Set(data.spaces.flatMap(s => s.amenities))].sort();
  const statuses = new Map(spaces.map(space => [space.id, availability
    ? spaceAvailability(space, startsAt, endsAt, availability.bookings, availability.blackouts, data.floors, data.zones, availability.window)
    : "unchecked"] as const));
  const incomplete = availability && [...statuses.values()].some(status => status === "unchecked");
  const changedPeriod = () => setRevision(value => value + 1);
  return <>
    <Panel title="Deinen passenden Platz finden">
      <div className="workspace-form-grid">
        <SelectField label="Standort" value={locationId} onChange={e => { setLocation(e.target.value); setFloor(""); setZone(""); changedPeriod(); }}>{data.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField>
        <SelectField label="Stockwerk" value={floorId} onChange={e => { setFloor(e.target.value); setZone(""); }}><option value="">Alle Stockwerke</option>{floors.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</SelectField>
        <TextField label="Datum" type="date" value={day} onChange={e => { setDay(e.target.value); changedPeriod(); }} />
        <TextField label="Von" type="time" value={start} onChange={e => { setStart(e.target.value); changedPeriod(); }} />
        <TextField label="Bis" type="time" value={end} onChange={e => { setEnd(e.target.value); changedPeriod(); }} />
        <SelectField label="Platztyp" value={kind} onChange={e => setKind(e.target.value)}><option value="">Alle Typen</option>{Object.entries(kindLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</SelectField>
        <SelectField label="Zone" value={zone} onChange={e => setZone(e.target.value)}><option value="">Alle Zonen</option>{data.zones.filter(z => floors.some(f => f.id === z.floorId) && (!floorId || z.floorId === floorId)).map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</SelectField>
        <SelectField label="Ausstattung" value={amenity} onChange={e => setAmenity(e.target.value)}><option value="">Jede Ausstattung</option>{amenities.map(a => <option key={a}>{a}</option>)}</SelectField>
        <TextField label="Platz suchen" type="search" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Alle Uhrzeiten: {timezone}. Endzeit ist exklusiv; direkt anschließende Buchungen sind möglich. Die Verfügbarkeit ist eine Momentaufnahme und wird beim Buchen erneut geprüft.</p>
      {error && <p role="alert" className="workspace-error mt-4">{error}</p>}
      {!error && !snapshotCovers && !result && <p role="status" className="mt-4 text-sm">Verfügbarkeit wird für den gewählten Zeitraum geprüft …</p>}
      {!error && !snapshotCovers && result && !result.success && <div role="alert" className="workspace-error mt-4">{result.error} <button type="button" className="underline" onClick={changedPeriod}>Erneut prüfen</button></div>}
      {!error && incomplete && <p role="alert" className="workspace-error mt-4">Für einige Plätze fehlen vollständige Belegungsdaten. Ihre Verfügbarkeit ist ungeprüft.</p>}
    </Panel>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{spaces.length} passende Plätze</h2><Link className="text-sm text-primary underline" href="/grundriss">Im Grundriss ansehen</Link></div>
    {spaces.length === 0 && <Empty>Keine passenden Plätze. Filter anpassen oder als Administrator zuerst Standorte und Plätze anlegen.</Empty>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {spaces.map(space => {
        const status = statuses.get(space.id) ?? "unchecked";
        const floor = data.floors.find(f => f.id === space.floorId);
        return <Panel key={space.id}><div className="mb-4 flex items-start justify-between gap-2"><span className="workspace-icon"><MapPin aria-hidden="true" /></span><Status tone={status === "available" ? "green" : status === "own" ? "blue" : status === "booked" ? "orange" : "neutral"}>{status === "available" ? "✓ Verfügbar" : status === "own" ? "● Eigene Buchung" : status === "booked" ? "● Belegt" : status === "unchecked" ? "? Ungeprüft" : "− Nicht verfügbar"}</Status></div>
          <h3 className="font-semibold">{space.name}</h3><p className="mt-1 text-sm text-muted-foreground">{kindLabels[space.kind]} · {floor?.name}</p>
          <p className="mt-3 flex items-center gap-2 text-sm"><Users size={16} aria-hidden="true" />{space.capacity} {space.capacity === 1 ? "Person" : "Personen"} · {spaceStatusLabels[space.status]}</p>
          <p className="mt-2 min-h-10 text-sm text-muted-foreground">{space.amenities.join(" · ") || "Keine Ausstattung hinterlegt"}</p>
          <div className="mt-4"><BookingDialog key={`${space.id}|${day}|${start}|${end}|${timezone}`} data={data} space={space} day={day} start={start} end={end} disabled={status !== "available" || !!error} onBooked={() => { setInvalidatedSnapshot(data); changedPeriod(); }} /></div>
        </Panel>;
      })}
    </div>
  </>;
}

export function MyBookings({ data, now }: { data: WorkspaceData; now: string }) {
  const [filter, setFilter] = useState("upcoming");
  const [clock, setClock] = useState({ base: now, time: Date.parse(now) });
  const clockAnchor = useRef<{ base: string; started: number } | null>(null);
  const currentTime = clock.base === now ? clock.time : Date.parse(now);
  useEffect(() => {
    const baseTime = Date.parse(now);
    if (clockAnchor.current?.base !== now) clockAnchor.current = { base: now, started: Date.now() };
    const started = clockAnchor.current.started;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      const current = baseTime + Math.max(0, Date.now() - started);
      const next = Math.min(...data.bookings
        .flatMap(booking => [
          ...(booking.status === "confirmed" ? [Date.parse(booking.startsAt)] : []),
          ...(booking.status !== "cancelled" ? [Date.parse(booking.endsAt)] : []),
        ])
        .filter(boundary => boundary > current));
      if (Number.isFinite(next)) {
        timer = setTimeout(() => {
          setClock({ base: now, time: baseTime + Math.max(0, Date.now() - started) });
          schedule();
        }, Math.min(next - current, 2_147_483_647));
      }
    };
    timer = setTimeout(() => {
      setClock({ base: now, time: baseTime + Math.max(0, Date.now() - started) });
      schedule();
    }, 0);
    return () => clearTimeout(timer);
  }, [data.bookings, now]);
  const bookings = data.bookings.filter(b => b.isOwn || (data.membership.role !== "employee" && b.userId)).filter(b => filter === "all" || (filter === "cancelled" ? b.status === "cancelled" : b.status !== "cancelled" && Date.parse(b.endsAt) > currentTime)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return <>
    <SelectField label="Buchungen anzeigen" value={filter} onChange={e => setFilter(e.target.value)}><option value="upcoming">Anstehende Buchungen</option><option value="all">Alle einschließlich Verlauf</option><option value="cancelled">Stornierte Buchungen</option></SelectField>
    {data.membership.role !== "employee" && <p className="text-sm text-muted-foreground">Enthält auch Buchungen von Personen, die du verwalten darfst.</p>}
    {bookings.length === 0 && <Empty>Keine Buchungen in dieser Auswahl. <Link href="/buchen" className="text-primary underline">Jetzt einen Platz finden</Link></Empty>}
    {bookings.map(booking => {
      const space = data.spaces.find(s => s.id === booking.spaceId);
      const floor = data.floors.find(f => f.id === space?.floorId);
      const location = data.locations.find(l => l.id === floor?.locationId);
      const timezone = location?.timezone || data.organization.defaultTimezone;
      const active = ["confirmed", "checked_in"].includes(booking.status);
      const editable = booking.status === "confirmed" && Date.parse(booking.startsAt) > currentTime;
      const actionContext = bookingActionContext(data, space, booking);
      return <article className="workspace-panel" key={booking.id} data-testid={`booking-${booking.id}`}>
        <div className="flex flex-wrap justify-between gap-4"><div><h2 className="font-semibold">{space?.name || "Nicht mehr vorhandener Platz"}</h2><p className="mt-1 text-sm">{booking.title || kindLabels[space?.kind || "desk"]}</p><p className="mt-2 text-sm text-muted-foreground">{location?.name} · {floor?.name}</p><p className="mt-2 flex items-center gap-2 text-sm"><CalendarDays size={16} aria-hidden="true" />{displayDate(booking.startsAt, timezone)} – {displayDate(booking.endsAt, timezone)} ({timezone})</p>{!booking.isOwn && <p className="mt-2 text-sm">Für {data.members.find(m => m.userId === booking.userId)?.displayName || "berechtigte Person"}</p>}</div><Status tone={booking.status === "checked_in" ? "green" : active ? "blue" : "neutral"}>{({ confirmed: "Bestätigt", checked_in: "Eingecheckt", cancelled: "Storniert", no_show: "Nicht erschienen" })[booking.status]}</Status></div>
        {active && Date.parse(booking.endsAt) > currentTime && <div className="mt-5 flex flex-wrap items-start gap-3">
          {space && editable && <BookingDialog data={data} space={space} booking={booking} day={dateKey(booking.startsAt, timezone)} trigger="Ändern" />}
          {booking.status === "confirmed" && <ActionForm action="checkIn" submit="Einchecken" submitAriaLabel={`Einchecken: ${actionContext}`} values={{ bookingId: booking.id }} />}
          <ActionForm action="cancelBooking" submit="Stornieren" submitAriaLabel={`Stornieren: ${actionContext}`} values={{ bookingId: booking.id }} confirm="Diese Buchung wirklich stornieren?" />
        </div>}
        {active && Date.parse(booking.endsAt) > currentTime && !editable && <p className="mt-3 text-sm text-muted-foreground">Änderungen sind nur vor Beginn einer bestätigten Buchung möglich. Laufende oder eingecheckte Buchungen können nicht geändert werden.</p>}
      </article>;
    })}
  </>;
}
