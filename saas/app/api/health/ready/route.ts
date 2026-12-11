import { checkReadiness } from "@/lib/monitoring/readiness-checks";
import { healthRateLimit, healthResponse } from "@/lib/monitoring/health-response";

export async function GET(request: Request) {
  const startedAt = Date.now();
  const rateLimit = healthRateLimit(request);

  if (!rateLimit.allowed) {
    return healthResponse(request, "health.readiness", "eingeschränkt", {
      httpStatus: 429,
      retryAfter: rateLimit.retryAfter,
      durationMs: Date.now() - startedAt,
    });
  }

  const readiness = await checkReadiness();
  return healthResponse(request, "health.readiness", readiness.status, {
    httpStatus: readiness.status === "ausgefallen" ? 503 : 200,
    durationMs: Date.now() - startedAt,
  });
}
