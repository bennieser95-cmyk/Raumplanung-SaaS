// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { pingDatabase } = vi.hoisted(() => ({ pingDatabase: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ pingDatabase }));

import { checkReadiness } from "@/lib/monitoring/readiness-checks";

describe("readiness dependency probes", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "postgresql://localhost/app");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-test-key");
    pingDatabase.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ healthy: true }) }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("checks Auth and Storage health endpoints with the publishable key", async () => {
    const result = await checkReadiness();

    expect(result.status).toBe("ok");
    expect(pingDatabase).toHaveBeenCalledOnce();
    expect(pingDatabase).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith(
      new URL("https://supabase.example.test/auth/v1/health"),
      expect.objectContaining({ headers: { apikey: "public-test-key" }, cache: "no-store" }),
    );
    expect(fetch).toHaveBeenCalledWith(
      new URL("https://supabase.example.test/storage/v1/health"),
      expect.objectContaining({ headers: { apikey: "public-test-key" }, cache: "no-store" }),
    );
  });

  it.each([
    ["unhealthy", { healthy: false }],
    ["missing flag", {}],
    ["non-boolean flag", { healthy: "true" }],
  ])("marks Storage %s as restricted", async (_label, body) => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => body } as Response);

    const result = await checkReadiness();

    expect(result.status).toBe("eingeschränkt");
    expect(result.components.storage).toBe(false);
    expect(result.components.auth).toBe(true);
  });

  it("marks invalid Storage JSON as restricted", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response())
      .mockResolvedValueOnce(new Response("invalid JSON"));

    expect((await checkReadiness()).status).toBe("eingeschränkt");
  });

  it("marks readiness unavailable when the database probe fails", async () => {
    pingDatabase.mockRejectedValue(new Error("simulated database outage"));

    const result = await checkReadiness();

    expect(result.status).toBe("ausgefallen");
    expect(result.components.database).toBe(false);
  });
});
