// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(), maybeSingle: vi.fn() };
  const supabase = { auth: { getUser: vi.fn() }, from: vi.fn(), rpc: vi.fn() };
  return { query, supabase, createClient: vi.fn(), redirect: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import { getWorkspaceSession, requirePlatformAdminSession, requireWorkspaceSession } from "@/lib/supabase/session";

const user = {
  id: "user-1",
  email: "person@example.test",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  user_metadata: { role: "admin" },
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createClient.mockResolvedValue(mocks.supabase);
  mocks.redirect.mockImplementation((destination: string) => { throw new Error(`REDIRECT ${destination}`); });
  mocks.supabase.auth.getUser.mockResolvedValue({ data: { user }, error: null });
  mocks.supabase.from.mockReturnValue(mocks.query);
  mocks.query.select.mockReturnValue(mocks.query);
  mocks.query.eq.mockReturnValue(mocks.query);
  mocks.query.order.mockReturnValue(mocks.query);
  mocks.query.limit.mockReturnValue(mocks.query);
  mocks.query.maybeSingle.mockResolvedValue({
    data: { id: "membership-1", org_id: "org-1", user_id: user.id, role: "employee", active: true },
    error: null,
  });
  mocks.supabase.rpc.mockResolvedValue({ data: false, error: null });
});

describe("protected workspace sessions", () => {
  it("redirects a guest or an unconfirmed user without looking up membership", async () => {
    mocks.supabase.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expect(requireWorkspaceSession()).rejects.toThrow("REDIRECT /anmelden");
    mocks.supabase.auth.getUser.mockResolvedValueOnce({ data: { user: { ...user, email_confirmed_at: null } }, error: null });
    await expect(requireWorkspaceSession()).rejects.toThrow("REDIRECT /anmelden");
    expect(mocks.supabase.from).not.toHaveBeenCalled();
  });

  it("uses the active database membership rather than editable user metadata", async () => {
    const session = await getWorkspaceSession();

    expect(session?.membership.role).toBe("employee");
    expect(mocks.query.eq).toHaveBeenCalledWith("user_id", user.id);
    expect(mocks.query.eq).toHaveBeenCalledWith("active", true);
  });

  it("does not treat a membership lookup failure as an authenticated session", async () => {
    mocks.query.maybeSingle.mockResolvedValue({ data: null, error: { message: "offline" } });

    await expect(requireWorkspaceSession()).rejects.toThrow("Arbeitsbereich konnte nicht geladen werden.");
  });

  it("distinguishes an authentication outage from a missing session without querying memberships", async () => {
    mocks.supabase.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: { name: "AuthRetryableFetchError", status: 503 },
    });

    await expect(getWorkspaceSession()).rejects.toThrow(/anmeldedienst.*nicht verfügbar/i);
    await expect(requireWorkspaceSession()).rejects.toThrow("REDIRECT /anmelden?error=unavailable");
    await expect(requirePlatformAdminSession()).rejects.toThrow("REDIRECT /anmelden?error=unavailable");
    expect(mocks.supabase.from).not.toHaveBeenCalled();
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("does not grant platform administration from user-editable metadata", async () => {
    await expect(requirePlatformAdminSession()).rejects.toThrow("Plattform-Administrator erforderlich.");
    expect(mocks.supabase.rpc).toHaveBeenCalledWith("is_platform_admin");
  });
});
