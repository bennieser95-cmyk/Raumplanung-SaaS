const windowMs = 60_000;
const limit = 60;
const maxBuckets = 10_000;
const buckets = new Map<string, { count: number; resetAt: number }>();

export function consumeHealthRateLimit(key: string, now = Date.now()) {
  let bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    if (!bucket && buckets.size >= maxBuckets) {
      for (const [candidate, value] of buckets) {
        if (now >= value.resetAt) buckets.delete(candidate);
      }
      if (buckets.size >= maxBuckets) return { allowed: false, retryAfter: 60 };
    }

    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }

  if (bucket.count >= limit) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1_000)) };
  }

  bucket.count += 1;
  return { allowed: true, retryAfter: 0 };
}

export function healthRateLimitKey(request: Request) {
  const key =
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim();
  return key && key.length <= 128 ? key : "unknown";
}
