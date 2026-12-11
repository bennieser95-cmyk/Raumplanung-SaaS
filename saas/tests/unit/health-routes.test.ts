// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { checkReadiness } = vi.hoisted(() => ({ checkReadiness: vi.fn() }));
vi.mock("@/lib/monitoring/readiness-checks", () => ({ checkReadiness }));

import { GET as getLiveness } from "@/app/api/health/route";
import { GET as getReadiness } from "@/app/api/health/ready/route";

describe("health routes", () => {
  beforeEach(() => {
    checkReadiness.mockReset();
    checkReadiness.mockResolvedValue({
      status: "eingeschränkt",
      components: { configuration: true, database: true, auth: false, storage: true },
    });
  });

  it("returns liveness without invoking readiness checks", async () => {
    const response = getLiveness(new Request("https://app.example.test/api/health", {
      headers: { "x-real-ip": "198.51.100.40" },
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(checkReadiness).not.toHaveBeenCalled();
  });

  it("exposes only the aggregate readiness status and returns the request ID", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await getReadiness(new Request("https://app.example.test/api/health/ready", {
      headers: {
        "x-real-ip": "198.51.100.41",
        "x-request-id": "7ed64120-5ed4-4f3e-83af-c9c8a47a884b",
      },
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "eingeschränkt" });
    expect(response.headers.get("x-request-id")).toBe("7ed64120-5ed4-4f3e-83af-c9c8a47a884b");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const logEvent = JSON.parse(String(log.mock.calls[0][0]));
    expect(logEvent).toEqual({
      event: "health.readiness",
      requestId: "7ed64120-5ed4-4f3e-83af-c9c8a47a884b",
      status: "eingeschränkt",
      durationMs: expect.any(Number),
    });
    expect(String(log.mock.calls[0][0])).not.toContain("198.51.100.41");
  });

  it("replaces a non-UUID request ID instead of logging caller-provided content", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await getLiveness(new Request("https://app.example.test/api/health", {
      headers: {
        "x-real-ip": "198.51.100.43",
        "x-request-id": "person@example.test",
      },
    }));

    expect(response.headers.get("x-request-id")).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    );
    expect(String(log.mock.calls[0][0])).not.toContain("person@example.test");
    expect(String(log.mock.calls[0][0])).not.toContain("198.51.100.43");
  });

  it("returns a generic unavailable response when the database check fails", async () => {
    checkReadiness.mockResolvedValue({
      status: "ausgefallen",
      components: { configuration: true, database: false, auth: true, storage: true },
    });
    const response = await getReadiness(new Request("https://app.example.test/api/health/ready", {
      headers: { "x-real-ip": "198.51.100.42" },
    }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "ausgefallen" });
  });
});
