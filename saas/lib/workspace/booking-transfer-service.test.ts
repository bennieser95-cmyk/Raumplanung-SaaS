// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ withRls: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/db/client", () => ({ workspaceDb: () => ({ withRls: mocks.withRls }) }));
vi.mock("@/lib/supabase/session", () => ({
  requireWorkspaceSession: async () => ({
    user: { id: "10000000-0000-4000-8000-000000000001" },
    membership: { id: "member", orgId: "20000000-0000-4000-8000-000000000001", role: "admin" },
    claims: { sub: "10000000-0000-4000-8000-000000000001", role: "authenticated" },
  }),
}));

import { executeWorkspaceAction } from "./service";

const bookingId = "70000000-0000-4000-8000-000000000001";
const oldOwner = "10000000-0000-4000-8000-000000000002";
const newOwner = "10000000-0000-4000-8000-000000000003";

function form() {
  const result = new FormData();
  Object.entries({
    action: "book", bookingId, userId: newOwner, spaceId: "60000000-0000-4000-8000-000000000001",
    startsAt: "2026-07-15T07:00:00.000Z", endsAt: "2026-07-15T09:00:00.000Z", title: "",
  }).forEach(([key, value]) => result.set(key, value));
  return result;
}

beforeEach(() => {
  mocks.withRls.mockReset();
  mocks.revalidate.mockReset();
});

describe("Buchungsübertragung", () => {
  it.each([
    [newOwner, true],
    [oldOwner, false],
    [null, false],
  ])("bestätigt die Übertragung nur bei tatsächlich lesbarem Zielinhaber %s", async (storedOwner, success) => {
    let committed = false;
    const query = vi.fn().mockResolvedValueOnce([{ data: { id: bookingId } }])
      .mockResolvedValueOnce(storedOwner ? [{ user_id: storedOwner }] : []);
    mocks.withRls.mockImplementation(async (run: (tx: unknown) => Promise<unknown>) => {
      const result = await run({ $queryRaw: query });
      committed = true;
      return result;
    });
    expect((await executeWorkspaceAction(form())).success).toBe(success);
    expect(committed).toBe(success);
    expect(query).toHaveBeenCalledTimes(2);
    expect(mocks.revalidate).toHaveBeenCalledTimes(success ? 1 : 0);
  });

  it("prüft bei einer Änderung ohne Personenauswahl keine Übertragung", async () => {
    const query = vi.fn().mockResolvedValue([{ data: { id: bookingId } }]);
    mocks.withRls.mockImplementation((run: (tx: unknown) => Promise<unknown>) => run({ $queryRaw: query }));
    const data = form();
    data.delete("userId");
    expect((await executeWorkspaceAction(data)).success).toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
