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
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("checks Auth and Storage health endpoints with the publishable key", async () => {
    const result = await checkReadiness();

    expect(result.status).toBe("ok");
    expect(pingDatabase).toHaveBeenCalledOnce();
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

  it("marks readiness unavailable when the database probe fails", async () => {
    pingDatabase.mockRejectedValue(new Error("simulated database outage"));

    const result = await checkReadiness();

    expect(result.status).toBe("ausgefallen");
    expect(result.components.database).toBe(false);
  });
});
