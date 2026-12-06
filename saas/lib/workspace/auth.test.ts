// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({
  auth: { signInWithPassword: vi.fn(), signUp: vi.fn(), resetPasswordForEmail: vi.fn(), getUser: vi.fn(), updateUser: vi.fn(), signOut: vi.fn() },
  rpc: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => provider) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("NEXT_REDIRECT"); }) }));
import { authAction, signOut } from "@/app/(auth)/actions";

const form = (action: string, fields: Record<string, string>) => {
  const data = new FormData();
  Object.entries({ action, ...fields }).forEach(([key, value]) => data.set(key, value));
  return data;
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://workspace.example.invalid");
});
describe("Supabase authentication provider outcomes", () => {
  it("never reports registration or reset success if the provider rejected the request", async () => {
    provider.auth.signUp.mockResolvedValue({ data: {}, error: { message: "provider failed" } });
    const registration = await authAction({}, form("register", { email: "person@example.invalid", password: "A-long-password123", displayName: "Person", organizationName: "Firma" }));
    expect(registration.error).toBeTruthy();
    expect(registration.message).toBeUndefined();
    provider.auth.resetPasswordForEmail.mockResolvedValue({ error: { message: "mail rejected" } });
    const reset = await authAction({}, form("reset", { email: "person@example.invalid" }));
    expect(reset.error).toBeTruthy();
    expect(reset.message).toBeUndefined();
    expect(provider.rpc).not.toHaveBeenCalled();
  });
  it("waits for confirmation instead of manufacturing an admin membership client-side", async () => {
    provider.auth.signUp.mockResolvedValue({ data: { user: { id: "user-1" }, session: null }, error: null });
    const result = await authAction({}, form("register", { email: "person@example.invalid", password: "A-long-password123", displayName: "Person", organizationName: "Firma", role: "admin", orgId: "foreign" }));
    expect(result.message).toMatch(/E-Mail/);
    expect(provider.rpc).not.toHaveBeenCalled();
    expect(provider.auth.signUp.mock.calls[0][0].options.data).toEqual({ display_name: "Person", organization_name: "Firma" });
  });
  it("rejects unauthenticated password replacement and failed logout", async () => {
    provider.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await authAction({}, form("updatePassword", { password: "A-long-password123" }))).error).toBeTruthy();
    expect(provider.auth.updateUser).not.toHaveBeenCalled();
    provider.auth.signOut.mockResolvedValue({ error: { message: "failed" } });
    await expect(signOut()).rejects.toThrow("Abmeldung fehlgeschlagen.");
  });
});
