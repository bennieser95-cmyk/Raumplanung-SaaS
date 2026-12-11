// @vitest-environment node
import { describe, expect, it } from "vitest";
import { consumeHealthRateLimit } from "@/lib/monitoring/health-rate-limit";

describe("health rate limit", () => {
  it("allows 60 requests per minute and rejects further requests until the window expires", () => {
    const key = `health-limit-${crypto.randomUUID()}`;
    for (let request = 0; request < 60; request += 1) {
      expect(consumeHealthRateLimit(key, 1_000).allowed).toBe(true);
    }

    expect(consumeHealthRateLimit(key, 1_000)).toEqual({ allowed: false, retryAfter: 60 });
    expect(consumeHealthRateLimit(key, 61_000).allowed).toBe(true);
  });
});
