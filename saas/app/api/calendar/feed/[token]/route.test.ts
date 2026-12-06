// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc }) }));

import { GET } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("calendar feed", () => {
  it.each([false, true])("returns a non-cacheable error for an out-of-range date (preceding valid event: %s)", async (precedingValid) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "example-publishable-key");
    const booking = {
      id: "60000000-0000-4000-8000-000000000001",
      startsAt: "2027-01-01T10:00:00Z",
      endsAt: "2027-01-01T11:00:00Z",
      title: "Test",
      location: "Büro",
    };
    rpc.mockResolvedValue({ data: [...(precedingValid ? [booking] : []), { ...booking, endsAt: "9999-12-31T23:30:00-01:00" }], error: null });
    const response = await GET(new Request("https://example.test"), { params: Promise.resolve({ token: "a".repeat(64) }) });
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Type")).not.toContain("text/calendar");
    expect(await response.text()).toBe("Kalender nicht verfügbar.");
  });

  it("still serves a valid feed and rejects a malformed token before calling the backend", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "example-publishable-key");
    const invalid = await GET(new Request("https://example.test"), { params: Promise.resolve({ token: "invalid" }) });
    expect(invalid.status).toBe(404);
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValue({ data: [], error: null });
    const valid = await GET(new Request("https://example.test"), { params: Promise.resolve({ token: "a".repeat(64) }) });
    expect(valid.status).toBe(200);
    expect(valid.headers.get("Cache-Control")).toBe("private, no-store");
    expect(valid.headers.get("Content-Type")).toContain("text/calendar");
    expect(await valid.text()).toContain("BEGIN:VCALENDAR\r\n");
  });
});
