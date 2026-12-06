"use client";

import { useId, useState } from "react";
import Link from "next/link";
import type { Floor, Location, Space, Team, WorkspaceData, Zone } from "@/lib/workspace/types";
import { ActionForm, Empty, Panel, ScrollableTable, SelectField, Status, TextField } from "./common";
import { displayDate, kindLabels, localInput, roleLabels, spaceStatusLabels, toInstant } from "./dates";
import { CalendarSubscription } from "./calendar-subscription";
import { SpaceQrCode } from "./space-qr-code";

function Editor({ title, children, open = false, onActivate }: { title: string; children: React.ReactNode; open?: boolean; onActivate?: () => void }) {
  return <details className="workspace-editor" open={open}><summary onClick={onActivate}>{title}</summary><div className="mt-5">{children}</div></details>;
}

function LocationForm({ location }: { location?: Location }) {
  return <ActionForm action="saveLocation" values={location ? { id: location.id } : {}} submit={location ? "Standort speichern" : "Standort anlegen"}><div className="workspace-form-grid">
    <TextField label="Standortname" name="name" required maxLength={120} defaultValue={location?.name} />
    <TextField label="Adresse" name="address" required maxLength={500} defaultValue={location?.address} />
    <TextField label="Zeitzone (IANA)" name="timezone" required defaultValue={location?.timezone || "Europe/Berlin"} placeholder="Europe/Berlin" />
  </div></ActionForm>;
}

function FloorForm({ data, floor }: { data: WorkspaceData; floor?: Floor }) {
  const initialLocationId = floor?.locationId ?? data.locations[0]?.id ?? "";
  const [selection, setSelection] = useState(() => ({ locationId: initialLocationId, conflict: false }));
  const messageId = useId();
  const location = data.locations.find(l => l.id === selection.locationId);
  const conflict = selection.conflict || (!!selection.locationId && !location);
  if (conflict !== selection.conflict) setSelection({ ...selection, conflict });
  const needsSelection = !location || conflict;

  return <div onSubmitCapture={event => {
    if (needsSelection) {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.querySelector<HTMLSelectElement>('[aria-invalid="true"]')?.focus();
    }
  }}><ActionForm action="saveFloor" values={floor ? { id: floor.id } : {}} submit={floor ? "Stockwerk speichern" : "Stockwerk anlegen"} onSuccess={result => {
    if (!result.error) setSelection(current => floor || current.conflict
      ? { ...current }
      : { locationId: initialLocationId, conflict: false });
  }}><div className="workspace-form-grid">
    <div><SelectField label="Standort des Stockwerks" name="locationId" value={needsSelection ? "" : selection.locationId} required aria-invalid={needsSelection || undefined} aria-describedby={needsSelection ? messageId : undefined} onChange={event => {
      const selected = data.locations.find(l => l.id === event.currentTarget.value);
      if (selected) setSelection({ locationId: selected.id, conflict: false });
    }}>{needsSelection && <option value="" disabled>Standort erneut auswählen</option>}{data.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField>
      <p id={messageId} role={needsSelection ? "alert" : undefined} aria-live="assertive" className={needsSelection ? "workspace-error mt-1" : undefined}>
        {needsSelection && `Der ausgewählte Standort ist oder war nicht mehr verfügbar. Bitte wähle einen Standort erneut aus.${data.locations.length ? "" : " Es sind derzeit keine Standorte verfügbar."}`}
      </p>
    </div>
    <TextField label="Stockwerkname" name="name" required maxLength={120} defaultValue={floor?.name} />
    <TextField label="Sortierung" type="number" step="1" name="sortOrder" required defaultValue={floor?.sortOrder ?? 0} />
    <TextField label="Maßstab (Meter pro Einheit)" type="number" min="0.000001" max="100" step="any" name="scaleMPerUnit" required defaultValue={floor?.scaleMPerUnit ?? 1} />
    <TextField label="Raumhöhe (Meter)" type="number" min="1" max="100" step="any" name="floorHeightM" required defaultValue={floor?.floorHeightM ?? 3} />
    <TextField label="Höhenlage (Meter)" type="number" step="any" name="elevationM" required defaultValue={floor?.elevationM ?? 0} />
  </div></ActionForm></div>;
}

function SpaceForm({ data, space }: { data: WorkspaceData; space?: Space }) {
  const initialFloorId = space?.floorId ?? data.floors[0]?.id ?? "";
  const initialFloorLocationId = data.floors.find(f => f.id === initialFloorId)?.locationId ?? null;
  const initialZoneId = space?.zoneId ?? "";
  const [selection, setSelection] = useState<{
    floorId: string; floorLocationId: string | null; zoneId: string;
    floorConflict: boolean; zoneConflict: boolean; zoneWasReset: boolean;
  }>(() => ({
    floorId: initialFloorId, floorLocationId: initialFloorLocationId, zoneId: initialZoneId,
    floorConflict: false, zoneConflict: false, zoneWasReset: false,
  }));
  const floorMessageId = useId();
  const zoneMessageId = useId();
  const zoneConflictId = useId();
  const selectedFloor = data.floors.find(f => f.id === selection.floorId);
  const floorConflict = selection.floorConflict || (!!selection.floorId && (!selectedFloor || selectedFloor.locationId !== selection.floorLocationId));
  const zoneConflict = selection.zoneConflict || (!!selection.zoneId && !data.zones.some(z => z.id === selection.zoneId && z.floorId === selection.floorId));
  if (floorConflict !== selection.floorConflict || zoneConflict !== selection.zoneConflict) {
    setSelection({ ...selection, floorConflict, zoneConflict });
  }
  const floorNeedsSelection = !selectedFloor || floorConflict;
  const zoneNeedsPrompt = floorNeedsSelection || zoneConflict;
  const floorName = [data.locations.find(l => l.id === selectedFloor?.locationId)?.name, selectedFloor?.name].filter(Boolean).join(" / ");
  const floorZones = floorNeedsSelection ? [] : data.zones.filter(z => z.floorId === selection.floorId);

  return <div onSubmitCapture={event => {
    if (floorNeedsSelection || zoneConflict) {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.querySelector<HTMLSelectElement>('[aria-invalid="true"]:not(:disabled)')?.focus();
    }
  }}><ActionForm action="saveSpace" values={space ? { id: space.id } : {}} submit={space ? "Platz speichern" : "Platz anlegen"} onSuccess={result => {
    if (!result.error) setSelection(current => space || current.floorConflict || current.zoneConflict
      ? { ...current, zoneWasReset: false }
      : {
        floorId: initialFloorId, floorLocationId: initialFloorLocationId, zoneId: initialZoneId,
        floorConflict: false, zoneConflict: false, zoneWasReset: false,
      });
  }} transform={form => {
    form.set("amenities", JSON.stringify(String(form.get("amenities") || "").split(",").map(a => a.trim()).filter(Boolean)));
    JSON.parse(String(form.get("polygon")));
    JSON.parse(String(form.get("position")));
  }}><div className="workspace-form-grid">
    <TextField label="Platzname" name="name" required maxLength={120} defaultValue={space?.name} />
    <div><SelectField label="Stockwerk des Platzes" name="floorId" value={floorNeedsSelection ? "" : selection.floorId} required aria-invalid={floorNeedsSelection || undefined} aria-describedby={floorNeedsSelection ? floorMessageId : undefined} onChange={event => {
      const nextFloorId = event.currentTarget.value;
      const nextFloor = data.floors.find(f => f.id === nextFloorId);
      if (!nextFloor) return;
      setSelection(current => {
        const zoneHasConflict = current.zoneConflict || (!!current.zoneId && !data.zones.some(z => z.id === current.zoneId && z.floorId === current.floorId));
        const zoneWasReset = !zoneHasConflict && !!current.zoneId && !data.zones.some(z => z.id === current.zoneId && z.floorId === nextFloorId);
        return {
          ...current, floorId: nextFloorId, floorLocationId: nextFloor.locationId, floorConflict: false,
          zoneId: zoneWasReset ? "" : current.zoneId, zoneConflict: zoneHasConflict, zoneWasReset,
        };
      });
    }}>{floorNeedsSelection && <option value="" disabled>Stockwerk erneut auswählen</option>}{data.floors.map(f => <option key={f.id} value={f.id}>{data.locations.find(l => l.id === f.locationId)?.name} / {f.name}</option>)}</SelectField>
      <p id={floorMessageId} role={floorNeedsSelection ? "alert" : undefined} aria-live="assertive" className={floorNeedsSelection ? "workspace-error mt-1" : undefined}>
        {floorNeedsSelection && (selection.floorId
          ? `Das ausgewählte Stockwerk ist oder war nicht mehr verfügbar oder wurde verschoben. Bitte wähle ein Stockwerk erneut aus.${data.floors.length ? "" : " Es sind derzeit keine Stockwerke verfügbar."}`
          : data.floors.length ? "Bitte wähle ein verfügbares Stockwerk aus." : "Keine Stockwerke verfügbar. Bitte lege zuerst ein Stockwerk an.")}
      </p>
    </div>
    <SelectField label="Platztyp" name="kind" defaultValue={space?.kind || "desk"}>{Object.entries(kindLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</SelectField>
    <SelectField label="Platzstatus" name="status" defaultValue={space?.status || "active"}>{Object.entries(spaceStatusLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</SelectField>
    <TextField label="Kapazität" name="capacity" type="number" min="1" max="1000" required defaultValue={space?.capacity ?? 1} />
    <div><SelectField label="Zugeordnete Zone" name="zoneId" value={zoneNeedsPrompt ? "" : selection.zoneId} required={zoneConflict} disabled={floorNeedsSelection} aria-invalid={zoneConflict || undefined} aria-describedby={zoneConflict ? `${zoneMessageId} ${zoneConflictId}` : zoneMessageId} onChange={event => {
      const value = event.currentTarget.value;
      if (zoneNeedsPrompt && !value) return;
      const nextZoneId = zoneNeedsPrompt ? value === "none" ? "" : value.slice("zone:".length) : value;
      setSelection(current => ({ ...current, zoneId: nextZoneId, zoneConflict: false, zoneWasReset: false }));
    }}>{zoneNeedsPrompt && <option value="" disabled>{floorNeedsSelection ? "Zuerst Stockwerk auswählen" : "Zone erneut auswählen"}</option>}<option value={zoneNeedsPrompt ? "none" : ""}>Keine Zone</option>{floorZones.map(z => <option key={z.id} value={zoneNeedsPrompt ? `zone:${z.id}` : z.id}>{selectedFloor?.name} / {z.name}</option>)}</SelectField>
      <p id={zoneConflictId} role={zoneConflict ? "alert" : undefined} aria-live="assertive" className={zoneConflict ? "workspace-error mt-1" : undefined}>
        {zoneConflict && "Die ausgewählte Zone ist oder war nicht mehr verfügbar oder wurde einem anderen Stockwerk zugeordnet. Bitte wähle eine Zone oder „Keine Zone“ erneut aus."}
      </p>
      <p id={zoneMessageId} role="status" className="mt-1 text-xs text-muted-foreground">
        {selection.zoneWasReset && "Die zuvor gewählte Zone wurde zurückgesetzt. "}
        {!floorNeedsSelection ? floorZones.length
          ? `Für ${floorName} ${floorZones.length === 1 ? "steht 1 Zone" : `stehen ${floorZones.length} Zonen`} zur Auswahl.`
          : `Für ${floorName} sind keine Zonen vorhanden. ${zoneConflict ? "Wähle „Keine Zone“ erneut aus, um ohne Zone zu speichern." : "Der Platz kann ohne Zone gespeichert werden."}`
          : "Bitte zuerst ein Stockwerk auswählen."}
      </p>
    </div>
    <TextField label="Ausstattung (kommagetrennt)" name="amenities" defaultValue={space?.amenities.join(", ")} />
    <TextField label="Position (JSON, x/y)" name="position" required defaultValue={JSON.stringify(space?.position || { x: 1, y: 1 })} />
    <TextField label="Umriss (JSON-Punktliste)" name="polygon" required defaultValue={JSON.stringify(space?.polygon || [{ x: 0, y: 0 }, { x: 1.4, y: 0 }, { x: 1.4, y: 0.8 }, { x: 0, y: 0.8 }])} />
  </div><p className="text-xs text-muted-foreground">Position und Umriss lassen sich komfortabler im <Link href="/editor" className="text-primary underline">Grundriss-Editor</Link> bearbeiten. Die Zone muss zum gewählten Stockwerk gehören.</p></ActionForm></div>;
}

function ZoneForm({ data, zone }: { data: WorkspaceData; zone?: Zone }) {
  const initialFloorId = zone?.floorId ?? data.floors[0]?.id ?? "";
  const initialLocationId = data.floors.find(f => f.id === initialFloorId)?.locationId ?? null;
  const [selection, setSelection] = useState(() => ({ floorId: initialFloorId, locationId: initialLocationId, conflict: false }));
  const messageId = useId();
  const floor = data.floors.find(f => f.id === selection.floorId);
  const conflict = selection.conflict || (!!selection.floorId && (!floor || floor.locationId !== selection.locationId));
  if (conflict !== selection.conflict) setSelection({ ...selection, conflict });
  const needsSelection = !floor || conflict;

  return <div onSubmitCapture={event => {
    if (needsSelection) {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.querySelector<HTMLSelectElement>('[aria-invalid="true"]')?.focus();
    }
  }}><ActionForm action="saveZone" values={zone ? { id: zone.id } : {}} submit={zone ? "Zone speichern" : "Zone anlegen"} onSuccess={result => {
    if (!result.error) setSelection(current => zone || current.conflict
      ? { ...current }
      : { floorId: initialFloorId, locationId: initialLocationId, conflict: false });
  }} transform={form => { JSON.parse(String(form.get("polygon"))); }}><div className="workspace-form-grid">
    <TextField label="Zonenname" name="name" required maxLength={120} defaultValue={zone?.name} />
    <div><SelectField label="Stockwerk der Zone" name="floorId" value={needsSelection ? "" : selection.floorId} required aria-invalid={needsSelection || undefined} aria-describedby={needsSelection ? messageId : undefined} onChange={event => {
      const selected = data.floors.find(f => f.id === event.currentTarget.value);
      if (selected) setSelection({ floorId: selected.id, locationId: selected.locationId, conflict: false });
    }}>{needsSelection && <option value="" disabled>Stockwerk erneut auswählen</option>}{data.floors.map(f => <option key={f.id} value={f.id}>{data.locations.find(l => l.id === f.locationId)?.name} / {f.name}</option>)}</SelectField>
      <p id={messageId} role={needsSelection ? "alert" : undefined} aria-live="assertive" className={needsSelection ? "workspace-error mt-1" : undefined}>
        {needsSelection && `Das ausgewählte Stockwerk ist oder war nicht mehr verfügbar oder wurde verschoben. Bitte wähle ein Stockwerk erneut aus.${data.floors.length ? "" : " Es sind derzeit keine Stockwerke verfügbar."}`}
      </p>
    </div>
    <SelectField label="Zonenfreigabe" name="restricted" defaultValue={zone?.restricted ? "true" : "false"}><option value="false">Buchbar gemäß Regeln</option><option value="true">Gesperrt</option></SelectField>
    <TextField label="Zonenpolygon (JSON-Punktliste)" name="polygon" required defaultValue={JSON.stringify(zone?.polygon || [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }])} />
  </div></ActionForm></div>;
}

export function OfficeAdmin({ data }: { data: WorkspaceData }) {
  const admin = data.membership.role === "admin";
  const [qrSpaceId, setQrSpaceId] = useState<string | null>(null);
  const [newSpaceFormOpened, setNewSpaceFormOpened] = useState(false);
  const [newZoneFormOpened, setNewZoneFormOpened] = useState(false);
  const [newFloorFormOpened, setNewFloorFormOpened] = useState(false);
  return <>
    <div className="grid gap-4 sm:grid-cols-3">{[{ title: "Standorte", count: data.locations.length }, { title: "Stockwerke", count: data.floors.length }, { title: "Plätze", count: data.spaces.length }].map(m => <Panel key={m.title}><p className="text-sm text-muted-foreground">{m.title}</p><p className="mt-2 text-3xl font-bold">{m.count}</p></Panel>)}</div>
    {!admin && <Panel><p className="text-sm text-muted-foreground">Du kannst die Bürostruktur ansehen. Änderungen sind Administratoren vorbehalten.</p></Panel>}
    <Panel title="Standorte">{data.locations.map(l => <Editor key={l.id} title={`${l.name} · ${l.address}`}><p className="mb-4 text-sm text-muted-foreground">Zeitzone: {l.timezone}</p>{admin && <LocationForm location={l} />}</Editor>)}{!data.locations.length && <Empty>Noch kein Standort angelegt.</Empty>}{admin && <Editor title="+ Standort anlegen"><LocationForm /></Editor>}</Panel>
    <Panel title="Stockwerke">{data.floors.map(f => <Editor key={f.id} title={`${data.locations.find(l => l.id === f.locationId)?.name} / ${f.name}`}><p className="mb-4 text-sm text-muted-foreground">{data.spaces.filter(s => s.floorId === f.id).length} Plätze · Geometrieversion {f.geometryVersion}</p>{admin && <FloorForm data={data} floor={f} />}<Link href="/grundriss" className="mt-4 inline-block text-primary underline">Im Grundriss öffnen</Link></Editor>)}{!data.floors.length && <Empty>Noch keine Stockwerke angelegt.</Empty>}{admin && (data.locations.length > 0 || newFloorFormOpened) && <Editor title="+ Stockwerk anlegen" onActivate={() => setNewFloorFormOpened(true)}><FloorForm data={data} /></Editor>}</Panel>
    <Panel title="Plätze und Status">{data.spaces.map(s => {
      const floor = data.floors.find(f => f.id === s.floorId);
      const location = data.locations.find(l => l.id === floor?.locationId);
      return <Editor key={s.id} title={`${s.name} · ${kindLabels[s.kind]} · ${spaceStatusLabels[s.status]}`}><p className="mb-4 text-sm">{floor?.name} · {s.capacity} Personen · {s.amenities.join(", ") || "Keine Ausstattung"}</p>{admin && <><SpaceForm data={data} space={s} /><SpaceQrCode spaceId={s.id} spaceName={s.name} floorName={floor?.name} locationName={location?.name} open={qrSpaceId === s.id} onOpen={() => setQrSpaceId(s.id)} onClose={() => setQrSpaceId(null)} /></>}</Editor>;
    })}{!data.spaces.length && <Empty>Noch keine Plätze angelegt.</Empty>}{admin && (data.floors.length > 0 || newSpaceFormOpened) && <Editor title="+ Platz anlegen" onActivate={() => setNewSpaceFormOpened(true)}><SpaceForm data={data} /></Editor>}</Panel>
    <Panel title="Zonen">{data.zones.map(z => <Editor key={z.id} title={`${z.name} · ${z.restricted ? "Gesperrt" : "Freigegeben"}`}>{admin ? <ZoneForm data={data} zone={z} /> : <p>{data.floors.find(f => f.id === z.floorId)?.name}</p>}</Editor>)}{!data.zones.length && <Empty>Keine Zonen angelegt.</Empty>}{admin && (data.floors.length > 0 || newZoneFormOpened) && <Editor title="+ Zone anlegen" onActivate={() => setNewZoneFormOpened(true)}><ZoneForm data={data} /></Editor>}</Panel>
  </>;
}

function TeamForm({ data, team }: { data: WorkspaceData; team?: Team }) {
  return <ActionForm action="saveTeam" values={team ? { id: team.id } : {}} submit={team ? "Team speichern" : "Team anlegen"} transform={form => {
    form.set("memberIds", JSON.stringify(form.getAll("memberIds")));
    form.set("zoneIds", JSON.stringify(form.getAll("zoneIds")));
  }}>
    <div className="workspace-form-grid"><TextField label="Teamname" name="name" required maxLength={120} defaultValue={team?.name} />
      <SelectField label="Teamleitung" name="managerId" defaultValue={team?.managerId || ""}><option value="">Keine Teamleitung</option>{data.members.filter(m => m.active && m.role !== "employee").map(m => <option key={m.id} value={m.userId}>{m.displayName}</option>)}</SelectField></div>
    <fieldset className="workspace-checks"><legend className="text-sm font-medium">Mitglieder</legend>{data.members.filter(m => m.active).map(m => <label key={m.id}><input type="checkbox" name="memberIds" value={m.userId} defaultChecked={team?.memberIds.includes(m.userId)} />{m.displayName}</label>)}</fieldset>
    <fieldset className="workspace-checks"><legend className="text-sm font-medium">Zugeordnete Zonen</legend>{data.zones.map(z => <label key={z.id}><input type="checkbox" name="zoneIds" value={z.id} defaultChecked={team?.zoneIds.includes(z.id)} />{z.name}</label>)}{!data.zones.length && <p className="text-sm text-muted-foreground">Keine Zonen vorhanden.</p>}</fieldset>
  </ActionForm>;
}

export function Members({ data }: { data: WorkspaceData }) {
  const admin = data.membership.role === "admin";
  return <>
    <Panel title={`${data.members.length} sichtbare Mitglieder`}><p className="mb-4 text-sm text-muted-foreground">Administratoren verwalten Organisation und Rollen. Manager buchen für berechtigte Teammitglieder. Mitarbeiter verwalten eigene Buchungen.</p>
      {data.members.map(member => <Editor key={member.id} title={`${member.displayName} · ${roleLabels[member.role]} · ${member.active ? "Aktiv" : "Deaktiviert"}`}>
        {admin ? <ActionForm action="updateMember" values={{ membershipId: member.id }} submit="Mitglied aktualisieren"><div className="workspace-form-grid"><SelectField label={`Rolle für ${member.displayName}`} name="role" defaultValue={member.role}>{Object.entries(roleLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</SelectField><SelectField label={`Zugriff für ${member.displayName}`} name="active" defaultValue={member.active ? "true" : "false"}><option value="true">Aktiv</option><option value="false">Deaktiviert</option></SelectField></div><p className="text-xs text-muted-foreground">Der Server schützt den letzten aktiven Administrator vor einer Herabstufung.</p></ActionForm> : <p className="text-sm">{roleLabels[member.role]} · {member.active ? "Zugriff aktiv" : "Zugriff deaktiviert"}</p>}
      </Editor>)}
      {!data.members.length && <Empty>Keine Mitglieder im freigegebenen Datenumfang.</Empty>}
    </Panel>
    {admin && <Panel title="Mitglied einladen"><p className="mb-4 text-sm text-muted-foreground">Erstellt einen persönlichen Einladungslink. Ein E-Mail-Versand wird nicht vorgetäuscht: Falls kein Versanddienst konfiguriert ist, wird der Link zur sicheren manuellen Weitergabe angezeigt.</p><ActionForm action="inviteMember" submit="Einladung erstellen"><div className="workspace-form-grid"><TextField label="E-Mail-Adresse" name="email" type="email" required autoComplete="email" /><SelectField label="Rolle der Einladung" name="role" defaultValue="employee">{Object.entries(roleLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</SelectField></div></ActionForm></Panel>}
    <Panel title="Teams">{data.teams.map(team => <Editor key={team.id} title={`${team.name} · ${team.memberIds.length} Mitglieder`}>{admin ? <TeamForm data={data} team={team} /> : <><p className="text-sm">Leitung: {data.members.find(m => m.userId === team.managerId)?.displayName || "Keine"}</p><ul className="mt-3 list-inside list-disc text-sm">{team.memberIds.map(id => <li key={id}>{data.members.find(m => m.userId === id)?.displayName || "Mitglied"}</li>)}</ul></>}</Editor>)}{!data.teams.length && <Empty>Noch keine Teams angelegt.</Empty>}{admin && <Editor title="+ Team anlegen"><TeamForm data={data} /></Editor>}</Panel>
  </>;
}

export function Rules({ data }: { data: WorkspaceData }) {
  const admin = data.membership.role === "admin";
  const rules = [...data.rules, ...(admin ? [undefined] : [])];
  return <Panel title="Buchungsregeln"><p className="mb-5 text-sm text-muted-foreground">Regeln werden bei jeder Buchung serverseitig geprüft. Regeln ohne Standort oder Typ gelten organisationsweit. Stunden beziehen sich auf die Zeitzone des Standorts.</p>
    {rules.map((rule, index) => <Editor key={rule?.id || "new"} title={rule ? `${rule.locationId ? data.locations.find(l => l.id === rule.locationId)?.name : "Alle Standorte"} · ${rule.spaceKind ? kindLabels[rule.spaceKind] : "Alle Platztypen"}` : "+ Regel anlegen"}>
      {admin ? <ActionForm action="saveRule" values={rule ? { id: rule.id } : {}} submit={rule ? "Regel speichern" : "Regel anlegen"}><div className="workspace-form-grid">
        <SelectField label="Regelstandort" name="locationId" defaultValue={rule?.locationId || ""}><option value="">Alle Standorte</option>{data.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</SelectField>
        <SelectField label="Regel-Platztyp" name="spaceKind" defaultValue={rule?.spaceKind || ""}><option value="">Alle Platztypen</option>{Object.entries(kindLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</SelectField>
        <TextField label="Maximale Dauer (Minuten)" name="maxDurationMinutes" type="number" min="1" max="10080" required defaultValue={rule?.maxDurationMinutes ?? 480} />
        <TextField label="Mindestvorlauf (Minuten)" name="minLeadMinutes" type="number" min="0" required defaultValue={rule?.minLeadMinutes ?? 0} />
        <TextField label="Maximaler Vorlauf (Tage)" name="maxAdvanceDays" type="number" min="1" max="730" required defaultValue={rule?.maxAdvanceDays ?? 30} />
        <TextField label="Maximale aktive Buchungen pro Person" name="maxActivePerUser" type="number" min="1" required defaultValue={rule?.maxActivePerUser ?? 10} />
        <TextField label="Buchbar ab (Stunde)" name="bookableStartHour" type="number" min="0" max="23" required defaultValue={rule?.bookableStartHour ?? 7} />
        <TextField label="Buchbar bis (Stunde)" name="bookableEndHour" type="number" min="1" max="24" required defaultValue={rule?.bookableEndHour ?? 20} />
      </div></ActionForm> : <ul className="grid gap-2 text-sm"><li>Max. Dauer: {rule?.maxDurationMinutes} Minuten</li><li>Vorlauf: {rule?.minLeadMinutes} Minuten bis {rule?.maxAdvanceDays} Tage</li><li>Max. aktive Buchungen: {rule?.maxActivePerUser}</li><li>Buchbar: {rule?.bookableStartHour}:00 – {rule?.bookableEndHour}:00 Uhr</li></ul>}
      {!rule && <span className="sr-only">Neue Regel {index}</span>}
    </Editor>)}
    {!data.rules.length && <p className="mt-4 text-sm text-muted-foreground">Keine zusätzlichen Regeln hinterlegt. Grundlegende Verfügbarkeits- und Berechtigungsprüfungen bleiben aktiv.</p>}
  </Panel>;
}

export function Blackouts({ data, now }: { data: WorkspaceData; now: string }) {
  const admin = data.membership.role === "admin";
  return <Panel title="Sperrzeiten"><p className="mb-5 text-sm text-muted-foreground">Sperre einen gesamten Standort oder einen einzelnen Platz, etwa für Wartung oder einen Schließtag. Bestehende Buchungen werden nicht stillschweigend storniert.</p>
    {[...data.blackouts, ...(admin ? [undefined] : [])].map(block => {
      const locationId = block?.locationId || data.floors.find(f => f.id === data.spaces.find(s => s.id === block?.spaceId)?.floorId)?.locationId;
      const timezone = data.locations.find(l => l.id === locationId)?.timezone || data.organization.defaultTimezone;
      return <Editor key={block?.id || "new"} title={block ? `${block.reason} · ${displayDate(block.startsAt, timezone)}` : "+ Sperrzeit anlegen"}>
        {admin ? <ActionForm action="saveBlackout" values={block ? { id: block.id } : {}} submit={block ? "Sperrzeit speichern" : "Sperrzeit anlegen"} transform={form => {
          const target = String(form.get("target"));
          const [kind, id] = target.split(":");
          form.set(kind === "location" ? "locationId" : "spaceId", id);
          const chosenLocation = kind === "location" ? id : data.floors.find(f => f.id === data.spaces.find(s => s.id === id)?.floorId)?.locationId;
          const tz = data.locations.find(l => l.id === chosenLocation)?.timezone || data.organization.defaultTimezone;
          form.set("startsAt", toInstant(String(form.get("startsAt")), tz));
          form.set("endsAt", toInstant(String(form.get("endsAt")), tz));
        }}><div className="workspace-form-grid">
          <SelectField label="Gesperrter Bereich" name="target" defaultValue={block ? `${block.spaceId ? "space" : "location"}:${block.spaceId || block.locationId}` : undefined} required>{data.locations.map(l => <option key={l.id} value={`location:${l.id}`}>Standort: {l.name} ({l.timezone})</option>)}{data.spaces.map(s => <option key={s.id} value={`space:${s.id}`}>Platz: {s.name} ({data.locations.find(l => l.id === data.floors.find(f => f.id === s.floorId)?.locationId)?.timezone})</option>)}</SelectField>
          <TextField label="Sperrbeginn" name="startsAt" type="datetime-local" required defaultValue={localInput(block?.startsAt || now, timezone)} />
          <TextField label="Sperrende" name="endsAt" type="datetime-local" required defaultValue={localInput(block?.endsAt || new Date(Date.parse(now) + 3600000).toISOString(), timezone)} />
          <TextField label="Grund" name="reason" required maxLength={500} defaultValue={block?.reason} />
        </div><p className="text-xs text-muted-foreground">Die eingegebenen Uhrzeiten gelten in der Zeitzone des gewählten Bereichs. Zum Verkürzen oder Aufheben einer Sperre das Ende anpassen.</p></ActionForm> : <p className="text-sm">{displayDate(block!.startsAt, timezone)} – {displayDate(block!.endsAt, timezone)} · {block?.reason}</p>}
      </Editor>;
    })}
    {!data.blackouts.length && <p className="mt-4 text-sm text-muted-foreground">Keine Sperrzeiten hinterlegt.</p>}
  </Panel>;
}

export function Notifications({ data }: { data: WorkspaceData }) {
  return <>{!data.notifications.length && <Empty>Du hast keine Benachrichtigungen.</Empty>}{data.notifications.map(n => <Panel key={n.id}><div className="mb-3 flex flex-wrap items-start justify-between gap-2"><h2 className="font-semibold">{n.title}</h2><Status tone={n.readAt ? "neutral" : "blue"}>{n.readAt ? "Gelesen" : "Ungelesen"}</Status></div><p className="whitespace-pre-wrap text-sm">{n.body}</p><p className="my-4 text-xs text-muted-foreground">{displayDate(n.createdAt, data.organization.defaultTimezone)}</p>{!n.readAt && <ActionForm action="markNotificationRead" values={{ notificationId: n.id }} submit="Als gelesen markieren" />}</Panel>)}</>;
}

export function Settings({ data, now }: { data: WorkspaceData; now: string }) {
  return <>
    <Panel title="Dein Konto"><dl className="workspace-definition"><div><dt>Name</dt><dd>{data.currentUser.displayName}</dd></div><div><dt>E-Mail</dt><dd className="break-all">{data.currentUser.email}</dd></div><div><dt>Rolle</dt><dd>{roleLabels[data.membership.role]}</dd></div><div><dt>Organisation</dt><dd>{data.organization.name}</dd></div><div><dt>Standardzeitzone</dt><dd>{data.organization.defaultTimezone}</dd></div></dl><Link className="mt-5 inline-block text-primary underline" href="/passwort-vergessen">Passwort zurücksetzen</Link></Panel>
    <Rules data={data} /><Blackouts data={data} now={now} />
    <Panel title="Integrationen"><CalendarSubscription /><ul className="mt-6 space-y-3 border-t pt-5 text-sm"><li><strong>Google / Microsoft Kalender:</strong> Keine direkte OAuth-Anbindung eingerichtet. Du kannst einen ICS-Link manuell in einem vertrauenswürdigen Kalenderprogramm abonnieren.</li><li><strong>PDF:</strong> Auf der Berichtsseite über Browser-Druck / „Als PDF speichern“ verfügbar.</li></ul></Panel>
    {data.membership.role === "admin" && <Panel title="Änderungsverlauf">{data.auditLog.length ? <ScrollableTable label="Änderungsverlauf"><table className="workspace-table"><thead><tr><th>Zeitpunkt</th><th>Aktion</th><th>Bereich</th><th>Ausgeführt von</th></tr></thead><tbody>{data.auditLog.map(a => <tr key={a.id}><td>{displayDate(a.at, data.organization.defaultTimezone)}</td><td>{a.action}</td><td>{a.entity}</td><td>{data.members.find(m => m.userId === a.actorId)?.displayName || "Organisationsmitglied"}</td></tr>)}</tbody></table></ScrollableTable> : <Empty>Noch keine protokollierten Änderungen.</Empty>}</Panel>}
  </>;
}

export function Help() {
  return <><Panel title="Schnell zum Ziel"><div className="grid gap-3 sm:grid-cols-2">{[["/buchen", "Platz finden und buchen"], ["/meine-buchungen", "Buchung ändern oder stornieren"], ["/kalender", "Belegung im Kalender ansehen"], ["/grundriss", "Arbeitsplätze im Grundriss"]].map(([href, label]) => <Link key={href} href={href} className="rounded-xl border p-4 text-sm font-medium text-primary hover:bg-muted">{label} →</Link>)}</div></Panel>
    <Panel title="Häufige Fragen">
      <Editor title="Wie buche ich einen Arbeitsplatz?"><p>Unter „Platz buchen“ Standort, Datum und Uhrzeit auswählen. Über Typ, Zone und Ausstattung kannst du eingrenzen. Bei einem verfügbaren Platz „Buchen“ wählen, Angaben prüfen und „Verbindlich buchen“ bestätigen. Nur eine erfolgreiche Serverantwort bestätigt die Buchung.</p></Editor>
      <Editor title="Warum kann ich einen Platz nicht buchen?"><p>Die angezeigte Verfügbarkeit ist eine Momentaufnahme. Regeln, Team-Berechtigungen und Sperrzeiten werden beim Buchen erneut geprüft. Bei „Ungeprüft“ fehlen vollständige Belegungsdaten; prüfe den Zeitraum erneut. Eine Ablehnung wird im Buchungsdialog angezeigt.</p></Editor>
      <Editor title="Wie ändere oder storniere ich eine Buchung?"><p>Unter „Meine Buchungen“ auf „Ändern“ oder „Stornieren“ klicken. Änderungen werden atomar geprüft: Ist der neue Zeitraum nicht verfügbar, bleibt die bisherige Buchung erhalten. Stornierungen müssen im Bestätigungsdialog bestätigt werden.</p></Editor>
      <Editor title="Wie funktioniert der Check-in?"><p>Öffne „Meine Buchungen“ und wähle bei einer bestätigten Buchung „Einchecken“. Alternativ kannst du einen QR-Code für den Platz scannen und dort deine passende Buchung auswählen. Der Server prüft Berechtigung und Zeitraum: frühestens 15 Minuten vor Beginn und vor dem Buchungsende. Der QR-Check-in erstellt keine Buchung.</p></Editor>
      <Editor title="Welche Daten sehen andere Personen?"><p>Welche Buchungsdetails sichtbar sind, hängt von Rolle und Berechtigung ab. Fremde Belegungen können ohne persönliche Angaben als „Belegt“ erscheinen. Manager dürfen berechtigte Teammitglieder verwalten, Administratoren ihre Organisation.</p></Editor>
      <Editor title="Wie speichere ich einen Bericht als PDF?"><p>„Berichte &amp; Analysen“ öffnen, Zeitraum wählen und „Browser-Druck / als PDF speichern“ klicken. Im lokalen Druckdialog „Als PDF speichern“ auswählen. Es wird kein Dokument an einen Exportdienst gesendet.</p></Editor>
      <Editor title="Wie abonniere ich meine Buchungen im Kalender?"><p>Unter <Link href="/einstellungen" className="text-primary underline">Einstellungen</Link> kannst du einen persönlichen Kalenderlink erstellen und in einem vertrauenswürdigen Kalenderprogramm abonnieren. Der geheime Link gewährt ohne Anmeldung Lesezugriff auf deine eigenen aktiven Buchungen: Teile ihn nicht öffentlich. Ein neuer Link macht den bisherigen ungültig; du kannst den Zugang auch widerrufen.</p></Editor>
      <Editor title="Wie setze ich mein Passwort zurück?"><p>Unter <Link href="/einstellungen" className="text-primary underline">Einstellungen</Link> findest du den Link „Passwort zurücksetzen“.</p></Editor>
      <Editor title="Wie erreiche ich Support?"><p>Wende dich bei Fragen zu Berechtigungen und Standorten an den Administrator deiner Organisation. Ein externer Supportkanal ist nicht konfiguriert. Teile bei Problemen keine Passwörter oder Einladungslinks öffentlich.</p></Editor>
    </Panel><Panel title="Bedienung"><p className="text-sm">Mit Tab kannst du durch Links und Formulare navigieren. Die Fragen lassen sich über ihre Überschriften auf- und zuklappen. Buchungszeiten beziehen sich auf die angezeigte Standortzeitzone.</p></Panel></>;
}

export function SystemStatus({ now, data }: { now: string; data: WorkspaceData }) {
  return <Panel title="Nachweisbarer Datenstand"><p className="text-sm">Workspace zuletzt erfolgreich vom Server geladen: {displayDate(now, data.organization.defaultTimezone)}.</p><p className="mt-4 text-sm text-muted-foreground">Ein separater Healthcheck-, Verfügbarkeits- und Incident-Dienst ist in dieser Ansicht nicht angebunden. Daraus wird kein pauschaler Status „Alle Systeme funktionieren“ abgeleitet. Kontaktiere bei Störungen den Administrator deiner Organisation.</p></Panel>;
}
