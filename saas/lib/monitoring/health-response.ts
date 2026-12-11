import type { ReadinessStatus } from "./readiness";
import { consumeHealthRateLimit, healthRateLimitKey } from "./health-rate-limit";
import { requestIdFromHeaders } from "./request-id";

export function healthRateLimit(request: Request) {
  return consumeHealthRateLimit(healthRateLimitKey(request));
}

export function healthResponse(
  request: Request,
  event: "health.liveness" | "health.readiness",
  status: ReadinessStatus,
  options: { httpStatus?: number; retryAfter?: number; durationMs?: number } = {},
) {
  const requestId = requestIdFromHeaders(request.headers);
  console.info(
    JSON.stringify({
      event,
      requestId,
      status,
      durationMs: options.durationMs ?? 0,
    }),
  );

  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Request-ID": requestId,
  });
  if (options.retryAfter) headers.set("Retry-After", String(options.retryAfter));

  return Response.json(
    { status },
    { status: options.httpStatus ?? 200, headers },
  );
}
