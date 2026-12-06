function redactUrlTokens(value: string): string {
  return value
    .replace(
      /(\/(?:api\/calendar\/feed|einladung)\/)[a-f0-9]{64}(?=$|[/?#\s"'])/gi,
      "$1[redacted]",
    )
    .replace(
      /(^|[?&#\s])((?:invitation|token_hash|code)=)[^&#\s"']*/gi,
      "$1$2[redacted]",
    );
}

export function scrubAuthTokens(value: unknown, seen = new WeakSet<object>()): void {
  if (!value || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);

  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") {
      Reflect.set(
        value,
        key,
        /^(invitation|token_hash|code)$/i.test(key) ? "[redacted]" : redactUrlTokens(entry),
      );
    } else {
      scrubAuthTokens(entry, seen);
    }
  }
}
