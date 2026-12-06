import "server-only";
import { revalidatePath } from "next/cache";
import { workspaceDb } from "@/lib/db/client";
import { requireWorkspaceSession } from "@/lib/supabase/session";
import { parseGeometry } from "@/lib/floorplan/geometry";
import { z } from "zod";
import { isOccupancyPeriodCovered } from "./availability";
import { actionSchemas, parseAction } from "./validation";
import type { ActionResult, BookingAvailability, FloorGeometryVersion, FloorGeometryVersionPage, FloorGeometryVersionSummary, OccupancyWindow, WorkspaceData, WorkspaceActionName } from "./types";

function camelCase(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelCase);
  if (value !== null && typeof value === "object") return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), camelCase(v)]),
  );
  return value;
}

const validPeriod = (value: { startsAt: string; endsAt: string }) =>
  isOccupancyPeriodCovered(value, value.startsAt, value.endsAt);
const activeOccupancy = z.array(z.object({
  id: z.string().min(1), spaceId: z.string().min(1), userId: z.string().nullable(), bookedBy: z.string().nullable(),
  startsAt: z.string(), endsAt: z.string(), status: z.enum(["confirmed", "checked_in"]),
  title: z.string(), checkedInAt: z.string().nullable(), isOwn: z.boolean(),
}).refine(validPeriod));
const blackoutData = z.array(z.object({
  id: z.string().min(1), locationId: z.string().nullable(), spaceId: z.string().nullable(),
  startsAt: z.string(), endsAt: z.string(), reason: z.string(),
}).refine(value => validPeriod(value) && Boolean(value.locationId) !== Boolean(value.spaceId)));

type SnapshotRow = { data: unknown; occupancy_from: Date; occupancy_to: Date };

export async function loadWorkspace(): Promise<WorkspaceData> {
  const { user, membership, claims } = await requireWorkspaceSession();
  // Match workspace_snapshot's occupancy bounds, rounding inward after calendar arithmetic.
  const rows = await workspaceDb(claims).withRls(tx => tx.$queryRaw<SnapshotRow[]>`
    SELECT public.workspace_snapshot(${membership.orgId}::uuid) AS data,
           (date_trunc('second', (now() - interval '1 day') AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + interval '1 second' AS occupancy_from,
           date_trunc('second', (now() + interval '730 days') AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS occupancy_to`);
  const row = rows[0];
  const snapshot = camelCase(row?.data) as Omit<WorkspaceData, "currentUser" | "membership" | "occupancyWindow"> & { occupancy: unknown };
  if (!snapshot?.organization) throw new Error("Arbeitsbereich konnte nicht geladen werden.");
  const blackouts = blackoutData.parse(snapshot.blackouts);
  const occupancy = activeOccupancy.parse(snapshot.occupancy);
  const startsAt = row?.occupancy_from instanceof Date && Number.isFinite(row.occupancy_from.getTime()) ? row.occupancy_from.toISOString() : "";
  const endsAt = row?.occupancy_to instanceof Date && Number.isFinite(row.occupancy_to.getTime()) ? row.occupancy_to.toISOString() : "";
  const window: OccupancyWindow = { startsAt, endsAt };
  if (!validPeriod(window)) throw new Error("Belegungszeitraum konnte nicht zuverlässig ermittelt werden.");
  const own = new Map(snapshot.bookings.map(b => [b.id, b]));
  const bookings = [...snapshot.bookings, ...occupancy.filter(b => !own.has(b.id))];
  const member = snapshot.members.find(m => m.userId === user.id);
  return {
    currentUser: { id: user.id, email: user.email ?? "", displayName: member?.displayName ?? "Mitarbeiter" },
    organization: snapshot.organization, membership: { id: membership.id, userId: user.id, role: membership.role, active: true },
    locations: snapshot.locations, floors: snapshot.floors, zones: snapshot.zones, spaces: snapshot.spaces,
    bookings, blackouts, occupancyWindow: window, rules: snapshot.rules, members: snapshot.members,
    teams: snapshot.teams, notifications: snapshot.notifications, auditLog: snapshot.auditLog,
  };
}

export async function loadBookingAvailability(startsAt: string, endsAt: string): Promise<BookingAvailability> {
  const canonical = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const start = Date.parse(startsAt), end = Date.parse(endsAt);
  if (!canonical.test(startsAt) || !canonical.test(endsAt) ||
      !Number.isFinite(start) || !Number.isFinite(end) ||
      new Date(start).toISOString() !== startsAt || new Date(end).toISOString() !== endsAt ||
      end <= start || end - start > 48 * 60 * 60 * 1000) throw new Error("Ungültiger Belegungszeitraum.");
  const { membership, claims } = await requireWorkspaceSession();
  const rows = await workspaceDb(claims).withRls(tx => tx.$queryRaw<{ occupancy: unknown; blackouts: unknown }[]>`
    SELECT public.get_occupancy(${membership.orgId}::uuid, ${startsAt}::timestamptz, ${endsAt}::timestamptz) AS occupancy,
           (SELECT coalesce(jsonb_agg(to_jsonb(b) - 'org_id' - 'period'), '[]'::jsonb)
            FROM public.blackouts b
            WHERE b.org_id = ${membership.orgId}::uuid
              AND b.period && tstzrange(${startsAt}::timestamptz, ${endsAt}::timestamptz, '[)')) AS blackouts`);
  if (!rows[0]) throw new Error("Belegung konnte nicht geladen werden.");
  return {
    window: { startsAt, endsAt },
    bookings: activeOccupancy.parse(camelCase(rows[0].occupancy)),
    blackouts: blackoutData.parse(camelCase(rows[0].blackouts)),
  };
}

const geometryVersionNumber = z.number().int().min(-2147483648).max(2147483647);
const geometryHistoryPageSize = 20;
type GeometryVersionRow = { version: number; created_at: Date };

function geometryVersionSummary(row: GeometryVersionRow): FloorGeometryVersionSummary {
  if (!geometryVersionNumber.safeParse(row.version).success ||
      !(row.created_at instanceof Date) || !Number.isFinite(row.created_at.getTime())) {
    throw new Error("Ungültige Versionsdaten.");
  }
  return { version: row.version, savedAt: row.created_at.toISOString() };
}

async function geometryHistorySession() {
  const { membership, claims } = await requireWorkspaceSession();
  if (membership.role !== "admin" || !membership.active) throw new Error("Administratorberechtigung erforderlich.");
  return { membership, claims };
}

export async function loadFloorGeometryVersions(floorId: string, before: number | null): Promise<FloorGeometryVersionPage> {
  z.uuid().parse(floorId);
  geometryVersionNumber.nullable().parse(before);
  const { membership, claims } = await geometryHistorySession();
  return workspaceDb(claims).withRls(async tx => {
    const floors = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM public.floors WHERE org_id=${membership.orgId}::uuid AND id=${floorId}::uuid
        AND (SELECT private.has_role(${membership.orgId}::uuid, 'admin'))`;
    if (!floors[0]) throw new Error("Stockwerk nicht gefunden.");
    const rows = await tx.$queryRaw<GeometryVersionRow[]>`
      SELECT version, created_at FROM public.floor_geometry_versions
      WHERE org_id=${membership.orgId}::uuid AND floor_id=${floorId}::uuid
        AND (SELECT private.has_role(${membership.orgId}::uuid, 'admin'))
        AND (${before}::integer IS NULL OR version < ${before}::integer)
      ORDER BY version DESC LIMIT ${geometryHistoryPageSize + 1}`;
    const versions = rows.slice(0, geometryHistoryPageSize).map(geometryVersionSummary);
    return {
      versions,
      nextCursor: rows.length > geometryHistoryPageSize ? versions[versions.length - 1].version : null,
    };
  });
}

export async function loadFloorGeometryVersion(floorId: string, version: number): Promise<FloorGeometryVersion> {
  z.uuid().parse(floorId);
  geometryVersionNumber.parse(version);
  const { membership, claims } = await geometryHistorySession();
  return workspaceDb(claims).withRls(async tx => {
    const rows = await tx.$queryRaw<(GeometryVersionRow & {
      walls: unknown; openings: unknown;
      geometry_version: number; scale_m_per_unit: number; floor_height_m: number;
    })[]>`
      SELECT v.version, v.created_at, v.walls, v.openings,
             f.geometry_version, f.scale_m_per_unit, f.floor_height_m
      FROM public.floor_geometry_versions v
      JOIN public.floors f ON f.id=v.floor_id AND f.org_id=v.org_id
      WHERE v.org_id=${membership.orgId}::uuid AND v.floor_id=${floorId}::uuid AND v.version=${version}::integer
        AND (SELECT private.has_role(${membership.orgId}::uuid, 'admin'))`;
    const row = rows[0];
    if (!row) throw new Error("Geometrieversion nicht gefunden.");
    if (!geometryVersionNumber.safeParse(row.geometry_version).success ||
        !Number.isFinite(row.scale_m_per_unit) || row.scale_m_per_unit <= 0 ||
        !Number.isFinite(row.floor_height_m) || row.floor_height_m <= 0) {
      throw new Error("Ungültige aktuelle Stockwerkdaten.");
    }
    return {
      ...geometryVersionSummary(row),
      walls: row.walls,
      openings: row.openings,
      current: { geometryVersion: row.geometry_version, scaleMPerUnit: row.scale_m_per_unit, floorHeightM: row.floor_height_m },
    };
  });
}

export async function executeWorkspaceAction(formData: FormData): Promise<ActionResult> {
  const requestedAction = formData.get("action");
  let action: WorkspaceActionName | "unknown" = typeof requestedAction === "string" && Object.hasOwn(actionSchemas, requestedAction)
    ? requestedAction as WorkspaceActionName : "unknown";
  let payload: Record<string, unknown>;
  try {
    const parsed = parseAction(formData);
    action = parsed.action;
    payload = parsed.payload;
  } catch {
    return { action, success: false, error: "Bitte Eingaben prüfen. Alle Pflichtfelder und gültige Zeitangaben sind erforderlich." };
  }
  // Keep redirects outside the catch; Next.js redirects must not become successes.
  const { membership, claims } = await requireWorkspaceSession();
  if (!["book", "cancelBooking", "checkIn", "markNotificationRead"].includes(action) && membership.role !== "admin") {
    return { action, success: false, error: "Diese Aktion ist nur für Administratoren erlaubt." };
  }
  try {
    const data = await workspaceDb(claims).withRls(async tx => {
      if (action === "saveGeometry") {
        const floors = await tx.$queryRaw<{ scale_m_per_unit: number; floor_height_m: number }[]>`
          SELECT scale_m_per_unit,floor_height_m FROM public.floors WHERE id=${payload.floorId as string}::uuid AND org_id=${membership.orgId}::uuid`;
        const floor = floors[0];
        if (!floor) throw new Error("Etage nicht gefunden.");
        const geometry = parseGeometry({ version: 1, walls: payload.walls, openings: payload.openings }, floor.scale_m_per_unit);
        for (const opening of geometry.openings) {
          const wall = geometry.walls.find(w => w.id === opening.wallId)!;
          if (opening.heightM + opening.sillHeightM > (wall.heightM ?? floor.floor_height_m)) throw new Error("Öffnung außerhalb der Wand.");
        }
        payload.walls = geometry.walls;
        payload.openings = geometry.openings;
      }
      const rows = await tx.$queryRaw<{ data: { id: string; token?: string } }[]>`
        SELECT public.workspace_action(${membership.orgId}::uuid,${action},${JSON.stringify(payload)}::jsonb) AS data`;
      if (!rows[0]?.data?.id) throw new Error("Keine Änderung bestätigt.");
      if (action === "book" && payload.bookingId && payload.userId) {
        const bookings = await tx.$queryRaw<{ user_id: string }[]>`
          SELECT user_id FROM public.bookings
          WHERE org_id=${membership.orgId}::uuid AND id=${payload.bookingId as string}::uuid`;
        if (bookings[0]?.user_id.toLowerCase() !== (payload.userId as string).toLowerCase()) throw new Error("Buchungsinhaber wurde nicht übernommen.");
      }
      return rows[0].data;
    });
    revalidatePath("/", "layout");
    if (action === "inviteMember") {
      // Delivery is deliberately explicit: this is a real single-use invitation,
      // not a claim that the mail provider delivered a message.
      if (!data.token) throw new Error("Einladung konnte nicht erstellt werden.");
      return { action, success: true, data: { id: data.id, invitationUrl: `/einladung/${data.token}` } };
    }
    return { action, success: true, data: { id: data.id } };
  } catch {
    return { action, success: false, error: "Änderung nicht gespeichert. Bitte Verbindung, Berechtigung, Buchungsregeln, Sperrzeiten und mögliche Konflikte prüfen." };
  }
}
