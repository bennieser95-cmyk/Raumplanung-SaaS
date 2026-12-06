export type Role = "admin" | "manager" | "employee";
export type Point = { x: number; y: number };
export type Wall = { id: string; x1: number; y1: number; x2: number; y2: number; thicknessM: number; heightM: number | null };
export type Opening = { id: string; wallId: string; kind: "door" | "window"; offsetM: number; widthM: number; heightM: number; sillHeightM: number };
export type Location = { id: string; name: string; address: string; timezone: string };
export type Floor = { id: string; locationId: string; name: string; sortOrder: number; scaleMPerUnit: number; floorHeightM: number; elevationM: number; geometryVersion: number; walls: Wall[]; openings: Opening[] };
export type Zone = { id: string; floorId: string; name: string; polygon: Point[]; restricted: boolean };
export type Space = { id: string; floorId: string; zoneId: string | null; name: string; kind: "desk" | "meeting_room" | "phone_booth"; capacity: number; status: "active" | "cleaning" | "out_of_service"; polygon: Point[]; position: Point; amenities: string[] };
export type Booking = { id: string; spaceId: string; userId: string | null; bookedBy: string | null; startsAt: string; endsAt: string; status: "confirmed" | "cancelled" | "checked_in" | "no_show"; title: string; checkedInAt: string | null; isOwn: boolean };
export type Blackout = { id: string; locationId: string | null; spaceId: string | null; startsAt: string; endsAt: string; reason: string };
/** Exact half-open interval for which all active occupancy was queried. */
export type OccupancyWindow = { startsAt: string; endsAt: string };
export type BookingAvailability = { window: OccupancyWindow; bookings: Booking[]; blackouts: Blackout[] };
export type BookingAvailabilityResult = { success: true; availability: BookingAvailability } | { success: false; error: string };
export type FloorGeometryVersionSummary = { version: number; savedAt: string };
export type FloorGeometryVersionPage = { versions: FloorGeometryVersionSummary[]; nextCursor: number | null };
export type FloorGeometryVersion = FloorGeometryVersionSummary & {
  walls: unknown;
  openings: unknown;
  current: { geometryVersion: number; scaleMPerUnit: number; floorHeightM: number };
};
export type FloorGeometryVersionPageResult = { success: true; page: FloorGeometryVersionPage } | { success: false; error: string };
export type FloorGeometryVersionResult = { success: true; version: FloorGeometryVersion } | { success: false; error: string };
export type BookingRule = { id: string; locationId: string | null; spaceKind: Space["kind"] | null; maxDurationMinutes: number; minLeadMinutes: number; maxAdvanceDays: number; maxActivePerUser: number; bookableStartHour: number; bookableEndHour: number };
export type Member = { id: string; userId: string; displayName: string; role: Role; active: boolean };
export type Team = { id: string; name: string; managerId: string | null; memberIds: string[]; zoneIds: string[] };
export type WorkspaceNotification = { id: string; title: string; body: string; createdAt: string; readAt: string | null };
export type AuditEntry = { id: string; actorId: string; action: string; entity: string; entityId: string; at: string };
export type WorkspaceData = {
  currentUser: { id: string; email: string; displayName: string };
  organization: { id: string; name: string; slug: string; defaultTimezone: string };
  membership: { id: string; userId: string; role: Role; active: boolean };
  locations: Location[]; floors: Floor[]; zones: Zone[]; spaces: Space[];
  bookings: Booking[]; blackouts: Blackout[]; rules: BookingRule[];
  occupancyWindow?: OccupancyWindow | null;
  members: Member[]; teams: Team[]; notifications: WorkspaceNotification[]; auditLog: AuditEntry[];
};
/** All fields are FormData strings; arrays/geometry are JSON strings. IDs never grant authority. */
export type ActionFields = {
  book: { bookingId?: string; spaceId: string; startsAt: string; endsAt: string; title?: string; userId?: string };
  cancelBooking: { bookingId: string };
  checkIn: { bookingId: string; spaceId?: string };
  saveLocation: { id?: string; name: string; address: string; timezone: string };
  saveFloor: { id?: string; locationId: string; name: string; sortOrder: string; scaleMPerUnit: string; floorHeightM: string; elevationM: string };
  saveSpace: { id?: string; floorId: string; zoneId?: string; name: string; kind: Space["kind"]; capacity: string; status: Space["status"]; polygon: string; position: string; amenities: string };
  saveZone: { id?: string; floorId: string; name: string; polygon: string; restricted: string };
  saveGeometry: { floorId: string; geometryVersion: string; walls: string; openings: string };
  saveRule: { id?: string; locationId?: string; spaceKind?: string; maxDurationMinutes: string; minLeadMinutes: string; maxAdvanceDays: string; maxActivePerUser: string; bookableStartHour: string; bookableEndHour: string };
  saveBlackout: { id?: string; locationId?: string; spaceId?: string; startsAt: string; endsAt: string; reason: string };
  inviteMember: { email: string; role: Role };
  updateMember: { membershipId: string; role: Role; active: string };
  saveTeam: { id?: string; name: string; managerId?: string; memberIds: string; zoneIds: string };
  markNotificationRead: { notificationId: string };
};
export type WorkspaceActionName = keyof ActionFields;
export type ActionResult = { action: WorkspaceActionName | "unknown"; success: boolean; error?: string; data?: { id?: string; invitationUrl?: string } };
