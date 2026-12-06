// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), db: vi.fn(), withRls: vi.fn(), session: vi.fn(), rethrow: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: mocks.rethrow }));
vi.mock("@/lib/db/client", () => ({ workspaceDb: mocks.db }));
vi.mock("@/lib/supabase/session", () => ({ requireWorkspaceSession: mocks.session }));

import { getFloorGeometryVersion, getFloorGeometryVersions } from "./actions";
import { loadFloorGeometryVersion, loadFloorGeometryVersions } from "./service";

const orgId = "20000000-0000-4000-8000-000000000001";
const floorId = "30000000-0000-4000-8000-000000000001";
const claims = { sub: "me", role: "authenticated" };
const timestamp = new Date("2026-11-27T13:00:00.000Z");
const admin = { user: { id: "me" }, membership: { id: "member", orgId, role: "admin", active: true }, claims };
const row = (version: number) => ({ version, created_at: timestamp });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue(admin);
  mocks.db.mockReturnValue({ withRls: mocks.withRls });
  mocks.withRls.mockImplementation((run: (tx: { $queryRaw: typeof mocks.query }) => Promise<unknown>) => run({ $queryRaw: mocks.query }));
});

describe("floor geometry history reads", () => {
  it("uses the verified tenant and RLS for keyset pages without assuming consecutive versions", async () => {
    const rows = Array.from({ length: 21 }, (_, index) => row(47 - index * 2));
    mocks.query.mockResolvedValueOnce([{ id: floorId }]).mockResolvedValueOnce(rows);
    const page = await loadFloorGeometryVersions(floorId, null);
    expect(page.versions).toHaveLength(20);
    expect(page.versions.slice(0, 3)).toEqual([
      { version: 47, savedAt: timestamp.toISOString() },
      { version: 45, savedAt: timestamp.toISOString() },
      { version: 43, savedAt: timestamp.toISOString() },
    ]);
    expect(page.nextCursor).toBe(9);
    expect(mocks.session).toHaveBeenCalledOnce();
    expect(mocks.db).toHaveBeenCalledWith(claims);
    expect(mocks.withRls).toHaveBeenCalledOnce();
    const [floorSql, ...floorParams] = mocks.query.mock.calls[0];
    expect(floorSql.join("?")).toContain("org_id=?::uuid AND id=?::uuid");
    expect(floorSql.join("?")).toContain("private.has_role(?::uuid, 'admin')");
    expect(floorParams).toEqual([orgId, floorId, orgId]);
    const [sql, ...parameters] = mocks.query.mock.calls[1];
    expect(sql.join("?")).toContain("org_id=?::uuid AND floor_id=?::uuid");
    expect(sql.join("?")).toContain("private.has_role(?::uuid, 'admin')");
    expect(sql.join("?")).toContain("version < ?::integer");
    expect(sql.join("?")).toContain("ORDER BY version DESC");
    expect(parameters).toEqual([orgId, floorId, orgId, null, null, 21]);

    mocks.query.mockResolvedValueOnce([{ id: floorId }]).mockResolvedValueOnce([row(7), row(2)]);
    const older = await loadFloorGeometryVersions(floorId, page.nextCursor);
    expect(older.versions.map(item => item.version)).toEqual([7, 2]);
    expect(older.nextCursor).toBeNull();
    expect(mocks.query.mock.calls[3].slice(1)).toEqual([orgId, floorId, orgId, 9, 9, 21]);
  });

  it("distinguishes an empty history from a missing or foreign floor", async () => {
    mocks.query.mockResolvedValueOnce([{ id: floorId }]).mockResolvedValueOnce([]);
    await expect(loadFloorGeometryVersions(floorId, null)).resolves.toEqual({ versions: [], nextCursor: null });
    mocks.query.mockResolvedValueOnce([]);
    await expect(loadFloorGeometryVersions(floorId, null)).rejects.toThrow("Stockwerk nicht gefunden");
    expect(mocks.query).toHaveBeenCalledTimes(3);
  });

  it("reads just the selected version with its current floor context, scoped to the session tenant", async () => {
    const walls = [{ id: "wall", futureField: "preserve" }];
    mocks.query.mockResolvedValueOnce([{
      ...row(4), walls, openings: [], geometry_version: 9, scale_m_per_unit: 0.5, floor_height_m: 2.4,
    }]);
    const data = await loadFloorGeometryVersion(floorId, 4);
    expect(data).toEqual({
      version: 4, savedAt: timestamp.toISOString(), walls, openings: [],
      current: { geometryVersion: 9, scaleMPerUnit: 0.5, floorHeightM: 2.4 },
    });
    expect(mocks.db).toHaveBeenCalledWith(claims);
    expect(mocks.withRls).toHaveBeenCalledOnce();
    const [sql, ...parameters] = mocks.query.mock.calls[0];
    expect(sql.join("?")).toContain("f.id=v.floor_id AND f.org_id=v.org_id");
    expect(sql.join("?")).toContain("v.org_id=?::uuid AND v.floor_id=?::uuid AND v.version=?::integer");
    expect(sql.join("?")).toContain("private.has_role(?::uuid, 'admin')");
    expect(parameters).toEqual([orgId, floorId, 4, orgId]);
    mocks.query.mockResolvedValueOnce([]);
    await expect(loadFloorGeometryVersion(floorId, 4)).rejects.toThrow("nicht gefunden");
  });

  it("rejects non-admin or inactive membership and missing sessions before any database access", async () => {
    for (const membership of [
      { ...admin.membership, role: "employee" },
      { ...admin.membership, role: "manager" },
      { ...admin.membership, active: false },
    ]) {
      mocks.session.mockResolvedValueOnce({ ...admin, membership });
      await expect(loadFloorGeometryVersions(floorId, null)).rejects.toThrow("Administrator");
      mocks.session.mockResolvedValueOnce({ ...admin, membership });
      await expect(loadFloorGeometryVersion(floorId, 1)).rejects.toThrow("Administrator");
    }
    mocks.session.mockRejectedValueOnce(new Error("not authenticated"));
    await expect(loadFloorGeometryVersion(floorId, 1)).rejects.toThrow("not authenticated");
    expect(mocks.db).not.toHaveBeenCalled();
  });

  it("validates IDs and cursors and fails closed on malformed metadata", async () => {
    await expect(loadFloorGeometryVersions(`${floorId}' OR true`, null)).rejects.toThrow();
    await expect(loadFloorGeometryVersions(floorId, 1.5)).rejects.toThrow();
    await expect(loadFloorGeometryVersion(floorId, Number.NaN)).rejects.toThrow();
    await expect(loadFloorGeometryVersion(floorId, 2147483648)).rejects.toThrow();
    expect(mocks.db).not.toHaveBeenCalled();
    mocks.query.mockResolvedValueOnce([{ id: floorId }]).mockResolvedValueOnce([{ version: 1, created_at: new Date("invalid") }]);
    await expect(loadFloorGeometryVersions(floorId, null)).rejects.toThrow("Ungültige Versionsdaten");
    mocks.query.mockResolvedValueOnce([{ ...row(1), walls: [], openings: [], geometry_version: 1, scale_m_per_unit: 0, floor_height_m: 3 }]);
    await expect(loadFloorGeometryVersion(floorId, 1)).rejects.toThrow("Stockwerkdaten");
  });

  it("returns safe action errors and propagates framework redirects", async () => {
    mocks.session.mockResolvedValueOnce({ ...admin, membership: { ...admin.membership, role: "employee" } });
    expect(await getFloorGeometryVersions(floorId, null)).toMatchObject({ success: false, error: expect.stringContaining("Berechtigung") });
    mocks.query.mockRejectedValueOnce(new Error("sensitive database detail"));
    const result = await getFloorGeometryVersion(floorId, 4);
    expect(result).toMatchObject({ success: false });
    expect(JSON.stringify(result)).not.toContain("sensitive database detail");
    const redirect = new Error("NEXT_REDIRECT");
    mocks.session.mockRejectedValueOnce(redirect);
    mocks.rethrow.mockImplementationOnce(error => { throw error; });
    await expect(getFloorGeometryVersion(floorId, 4)).rejects.toBe(redirect);
  });
});
