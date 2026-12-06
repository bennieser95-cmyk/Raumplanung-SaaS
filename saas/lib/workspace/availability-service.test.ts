// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), db: vi.fn(), session: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ workspaceDb: mocks.db }));
vi.mock("@/lib/supabase/session", () => ({ requireWorkspaceSession: mocks.session }));

import { loadBookingAvailability, loadWorkspace } from "./service";

const orgId = "20000000-0000-4000-8000-000000000001";
const claims = { sub: "me", role: "authenticated" };
const occupancy = {
  id: "busy", spaceId: "desk", userId: null, bookedBy: null,
  startsAt: "2026-07-18T07:00:00+00:00", endsAt: "2026-07-18T09:00:00+00:00",
  status: "confirmed", title: "", checkedInAt: null, isOwn: false,
};
const snapshot = {
  organization: { id: orgId, name: "Test", slug: "test", defaultTimezone: "Europe/Berlin" },
  locations: [], floors: [], zones: [], spaces: [], bookings: [], occupancy: [{ ...occupancy, id: "snapshot-only" }],
  blackouts: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};
const start = "2026-07-18T07:00:00.000Z", end = "2026-07-18T15:00:00.000Z";

beforeEach(() => {
  mocks.query.mockReset();
  mocks.db.mockReset();
  mocks.session.mockReset();
  mocks.session.mockResolvedValue({
    user: { id: "me", email: "me@example.test" },
    membership: { id: "member", orgId, role: "employee" },
    claims,
  });
  mocks.db.mockImplementation(() => ({
    withRls: (run: (tx: { $queryRaw: typeof mocks.query }) => Promise<unknown>) => run({ $queryRaw: mocks.query }),
  }));
});

describe("bounded occupancy reads", () => {
  it("loads the snapshot once, validates its occupancy, and preserves visible booking details", async () => {
    const own = { ...occupancy, id: "own", userId: "me", bookedBy: "me", isOwn: true, title: "Fokuszeit" };
    mocks.query.mockResolvedValueOnce([{
      data: { ...snapshot, bookings: [own], occupancy: [{ ...own, title: "" }, occupancy] },
      occupancy_from: new Date(start), occupancy_to: new Date(end),
    }]);
    const data = await loadWorkspace();
    expect(data.occupancyWindow).toEqual({ startsAt: start, endsAt: end });
    expect(data.bookings).toEqual([own, occupancy]);
    expect(mocks.db).toHaveBeenCalledWith(claims);
    expect(mocks.query).toHaveBeenCalledOnce();
    const [sql, ...parameters] = mocks.query.mock.calls[0];
    const query = sql.join("?");
    expect(query).toContain("public.workspace_snapshot");
    expect(query).not.toContain("public.get_occupancy");
    expect(query).toContain("date_trunc('second', (now() - interval '1 day') AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + interval '1 second'");
    expect(query).toContain("date_trunc('second', (now() + interval '730 days') AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'");
    expect(parameters).toEqual([orgId]);
  });

  it("propagates a failed snapshot query without a silent fallback", async () => {
    mocks.query.mockRejectedValueOnce(new Error("snapshot read failed"));
    await expect(loadWorkspace()).rejects.toThrow("snapshot read failed");
    expect(mocks.query).toHaveBeenCalledOnce();
  });

  it("accepts a genuinely empty occupancy result", async () => {
    mocks.query.mockResolvedValueOnce([{
      data: { ...snapshot, occupancy: [] }, occupancy_from: new Date(start), occupancy_to: new Date(end),
    }]);
    const data = await loadWorkspace();
    expect(data.bookings).toEqual([]);
    expect(data.occupancyWindow).toEqual({ startsAt: start, endsAt: end });
  });

  it("rejects malformed or missing snapshot occupancy and invalid boundaries", async () => {
    mocks.query.mockResolvedValueOnce([{
      data: { ...snapshot, occupancy: [{ ...occupancy, endsAt: "invalid" }] },
      occupancy_from: new Date(start), occupancy_to: new Date(end),
    }]);
    await expect(loadWorkspace()).rejects.toThrow();
    mocks.query.mockResolvedValueOnce([{
      data: { ...snapshot, occupancy: null }, occupancy_from: new Date(start), occupancy_to: new Date(end),
    }]);
    await expect(loadWorkspace()).rejects.toThrow();
    mocks.query.mockResolvedValueOnce([{
      data: { ...snapshot, occupancy: undefined }, occupancy_from: new Date(start), occupancy_to: new Date(end),
    }]);
    await expect(loadWorkspace()).rejects.toThrow();
    mocks.query.mockResolvedValueOnce([{
      data: snapshot, occupancy_from: new Date(end), occupancy_to: new Date(start),
    }]);
    await expect(loadWorkspace()).rejects.toThrow("Belegungszeitraum");
    mocks.query.mockResolvedValueOnce([{
      data: snapshot, occupancy_from: new Date("invalid"), occupancy_to: new Date(end),
    }]);
    await expect(loadWorkspace()).rejects.toThrow("Belegungszeitraum");
  });

  it("fetches bookings and blackouts for precisely the authenticated tenant and requested interval", async () => {
    mocks.query.mockResolvedValueOnce([{
      occupancy: [occupancy],
      blackouts: [{ id: "blocked", location_id: "office", space_id: null, starts_at: start, ends_at: end, reason: "Wartung" }],
    }]);
    const result = await loadBookingAvailability(start, end);
    expect(result.window).toEqual({ startsAt: start, endsAt: end });
    expect(result.bookings).toEqual([occupancy]);
    expect(result.blackouts[0]).toMatchObject({ locationId: "office", spaceId: null });
    expect(mocks.db).toHaveBeenCalledWith(claims);
    const [sql, ...parameters] = mocks.query.mock.calls[0];
    expect(sql.join("?")).toContain("public.get_occupancy");
    expect(sql.join("?")).toContain("b.period && tstzrange");
    expect(parameters).toEqual([orgId, start, end, orgId, start, end]);
  });

  it("rejects malformed, reversed, excessive, and invalid responses instead of claiming availability", async () => {
    await expect(loadBookingAvailability("2026-02-31T07:00:00.000Z", end)).rejects.toThrow();
    await expect(loadBookingAvailability(end, start)).rejects.toThrow();
    await expect(loadBookingAvailability(start, "2026-07-21T07:00:00.000Z")).rejects.toThrow();
    expect(mocks.db).not.toHaveBeenCalled();
    mocks.query.mockResolvedValueOnce([{ occupancy: null, blackouts: [] }]);
    await expect(loadBookingAvailability(start, end)).rejects.toThrow();
    mocks.query.mockRejectedValueOnce(new Error("database down"));
    await expect(loadBookingAvailability(start, end)).rejects.toThrow("database down");
  });
});
