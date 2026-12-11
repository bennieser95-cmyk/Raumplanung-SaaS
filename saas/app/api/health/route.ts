import { healthRateLimit, healthResponse } from "@/lib/monitoring/health-response";

export function GET(request: Request) {
  const startedAt = Date.now();
  const rateLimit = healthRateLimit(request);

  if (!rateLimit.allowed) {
    return healthResponse(request, "health.liveness", "eingeschränkt", {
      httpStatus: 429,
      retryAfter: rateLimit.retryAfter,
      durationMs: Date.now() - startedAt,
    });
  }

  return healthResponse(request, "health.liveness", "ok", {
    durationMs: Date.now() - startedAt,
  });
}
