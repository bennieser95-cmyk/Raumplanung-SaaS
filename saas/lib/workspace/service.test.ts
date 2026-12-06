// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/session", () => ({
  requireWorkspaceSession: vi.fn(async () => ({
    user: { id: "10000000-0000-4000-8000-000000000001" },
    membership: { id: "member", orgId: "20000000-0000-4000-8000-000000000001", role: "admin" },
    claims: { sub: "10000000-0000-4000-8000-000000000001", role: "authenticated" },
  })),
}));
import { executeWorkspaceAction, loadWorkspace } from "./service";
import { requireWorkspaceSession } from "@/lib/supabase/session";

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
});

describe("no simulated database success", () => {
  it("fails closed for writes and reads when the database is unconfigured", async () => {
    const data = new FormData();
    Object.entries({ action: "saveLocation", name: "Büro", address: "", timezone: "Europe/Berlin" }).forEach(([k, v]) => data.set(k, v));
    const result = await executeWorkspaceAction(data);
    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
    expect(result.data).toBeUndefined();
    await expect(loadWorkspace()).rejects.toThrow("Datenbank ist nicht konfiguriert.");
  });
  it("checks admin membership before attempting a write, never a form role", async () => {
    vi.mocked(requireWorkspaceSession).mockResolvedValueOnce({
      user: { id: "employee" },
      membership: { id: "member", orgId: "org", role: "employee" },
      claims: { sub: "employee", role: "authenticated" },
    } as never);
    const data = new FormData();
    Object.entries({ action: "saveLocation", name: "Büro", address: "", timezone: "Europe/Berlin", role: "admin" }).forEach(([k, v]) => data.set(k, v));
    expect(await executeWorkspaceAction(data)).toMatchObject({ success: false, error: "Diese Aktion ist nur für Administratoren erlaubt." });
  });
});
