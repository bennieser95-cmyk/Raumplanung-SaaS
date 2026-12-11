// @vitest-environment node
import { describe, expect, it } from "vitest";
import { evaluateReadiness, readinessStatus, type ReadinessProbes } from "@/lib/monitoring/readiness";

const healthyProbes: ReadinessProbes = {
  database: async () => true,
  auth: async () => true,
  storage: async () => true,
};

describe("readiness status", () => {
  it("reports all healthy dependencies as ok", async () => {
    const result = await evaluateReadiness(true, healthyProbes);
    expect(result.status).toBe("ok");
  });

  it("reports a database outage as unavailable", async () => {
    const result = await evaluateReadiness(true, {
      ...healthyProbes,
      database: async () => {
        throw new Error("simulated database outage");
      },
    });
    expect(result.status).toBe("ausgefallen");
    expect(result.components.database).toBe(false);
  });

  it("reports an auth or storage failure as restricted", () => {
    expect(readinessStatus({
      configuration: true,
      database: true,
      auth: false,
      storage: true,
    })).toBe("eingeschränkt");
    expect(readinessStatus({
      configuration: true,
      database: true,
      auth: true,
      storage: false,
    })).toBe("eingeschränkt");
  });

  it("reports missing configuration as unavailable without probing dependencies", async () => {
    let called = false;
    const result = await evaluateReadiness(false, {
      database: async () => { called = true; return true; },
      auth: async () => { called = true; return true; },
      storage: async () => { called = true; return true; },
    });
    expect(result.status).toBe("ausgefallen");
    expect(called).toBe(false);
  });

  it("turns a probe timeout into a failed check", async () => {
    const result = await evaluateReadiness(true, {
      ...healthyProbes,
      database: () => new Promise(() => {}),
    }, 5);
    expect(result.status).toBe("ausgefallen");
    expect(result.components.database).toBe(false);
  });
});
