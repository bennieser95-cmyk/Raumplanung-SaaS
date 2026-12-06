import { z } from "zod";

const id = z.uuid();
const optionalId = z.preprocess(v => v === "" || v === undefined ? undefined : v, id.optional());
const name = z.string().trim().min(1).max(120);
const number = (min: number, max: number) => z.coerce.number().finite().min(min).max(max);
const integer = (min: number, max: number) => number(min, max).int();
const bool = z.enum(["true", "false", "on"]).transform(v => v !== "false");
const point = z.object({ x: number(-100000, 100000), y: number(-100000, 100000) }).strict();
const json = <T>(schema: z.ZodType<T>) => z.preprocess(v => {
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch { return undefined; }
}, schema);
const polygon = json(z.array(point).max(2000));
const role = z.enum(["admin", "manager", "employee"]);
const kind = z.enum(["desk", "meeting_room", "phone_booth"]);
const date = z.iso.datetime({ offset: true });

export const actionSchemas = {
  book: z.object({ bookingId: optionalId, spaceId: id, startsAt: date, endsAt: date, title: z.string().max(200).default(""), userId: optionalId }),
  cancelBooking: z.object({ bookingId: id }),
  checkIn: z.object({ bookingId: id, spaceId: optionalId }),
  saveLocation: z.object({ id: optionalId, name, address: z.string().max(500), timezone: z.string().min(1).max(100).refine(v => { try { new Intl.DateTimeFormat("de", { timeZone: v }); return true; } catch { return false; } }) }),
  saveFloor: z.object({ id: optionalId, locationId: id, name, sortOrder: integer(-1000, 1000), scaleMPerUnit: number(0.000001, 100), floorHeightM: number(1, 100), elevationM: number(-1000, 10000) }),
  saveSpace: z.object({ id: optionalId, floorId: id, zoneId: optionalId, name, kind, capacity: integer(1, 1000), status: z.enum(["active", "cleaning", "out_of_service"]), polygon, position: json(point), amenities: json(z.array(z.string().trim().min(1).max(80)).max(50)) }),
  saveZone: z.object({ id: optionalId, floorId: id, name, polygon, restricted: bool }),
  saveGeometry: z.object({ floorId: id, geometryVersion: integer(0, 2147483646), walls: json(z.array(z.unknown()).max(2000)), openings: json(z.array(z.unknown()).max(4000)) }),
  saveRule: z.object({ id: optionalId, locationId: optionalId, spaceKind: z.preprocess(v => v === "" ? undefined : v, kind.optional()), maxDurationMinutes: integer(1, 44640), minLeadMinutes: integer(0, 44640), maxAdvanceDays: integer(1, 730), maxActivePerUser: integer(1, 1000), bookableStartHour: integer(0, 23), bookableEndHour: integer(1, 24) }),
  saveBlackout: z.object({ id: optionalId, locationId: optionalId, spaceId: optionalId, startsAt: date, endsAt: date, reason: z.string().trim().min(1).max(200) }).refine(v => Boolean(v.locationId) !== Boolean(v.spaceId)),
  inviteMember: z.object({ email: z.email().max(254).transform(v => v.toLowerCase()), role }),
  updateMember: z.object({ membershipId: id, role, active: bool }),
  saveTeam: z.object({ id: optionalId, name, managerId: optionalId, memberIds: json(z.array(id).max(500)), zoneIds: json(z.array(id).max(500)) }),
  markNotificationRead: z.object({ notificationId: id }),
};

export function parseAction(formData: FormData) {
  let bytes = 0;
  for (const [, value] of formData) {
    if (typeof value !== "string") throw new Error("Dateien werden hier nicht akzeptiert.");
    bytes += value.length;
  }
  if (bytes > 1_000_000) throw new Error("Eingabe zu groß.");
  const action = formData.get("action");
  if (typeof action !== "string" || !Object.hasOwn(actionSchemas, action)) throw new Error("Unbekannte Aktion.");
  const key = action as keyof typeof actionSchemas;
  return { action: key, payload: actionSchemas[key].parse(Object.fromEntries(formData)) };
}
