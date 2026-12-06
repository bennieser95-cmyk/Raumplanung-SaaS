import { describe, expect, it } from "vitest";
import { sentryOptions } from "../../sentry.common";

describe("Sentry authentication URL redaction", () => {
  const token = "a".repeat(64);

  it("removes feed and invitation tokens from errors and breadcrumbs", () => {
    const event = {
      type: undefined,
      request: { url: `https://example.test/api/calendar/feed/${token}?view=month` },
      extra: { invitation: token },
      breadcrumbs: [{ data: { to: `/einladung/${token}` } }],
    };
    sentryOptions.beforeSend(event);
    expect(event.request.url).toBe("https://example.test/api/calendar/feed/[redacted]?view=month");
    expect(event.extra.invitation).toBe("[redacted]");
    expect(event.breadcrumbs[0].data.to).toBe("/einladung/[redacted]");

    const breadcrumb = { data: { from: `/einladung/${token}`, to: "/dashboard" } };
    sentryOptions.beforeBreadcrumb(breadcrumb);
    expect(breadcrumb.data.from).toBe("/einladung/[redacted]");
    expect(breadcrumb.data.to).toBe("/dashboard");
  });

  it("scrubs streamed span names, attributes and callback parameters", () => {
    const span = {
      trace_id: "trace",
      span_id: "span",
      name: `GET /api/calendar/feed/${token}`,
      start_timestamp: 0,
      status: "ok" as const,
      is_segment: true,
      attributes: { url: "/auth/callback?code=secret&invitation=other&token_hash=hash&next=%2Fdashboard" },
    };
    sentryOptions.beforeSendSpan(span);
    expect(span.name).toBe("GET /api/calendar/feed/[redacted]");
    expect(span.attributes.url).toBe("/auth/callback?code=[redacted]&invitation=[redacted]&token_hash=[redacted]&next=%2Fdashboard");
  });

  it("scrubs transaction query strings without modifying unrelated fields", () => {
    const event = {
      type: "transaction" as const,
      transaction: "/auth/callback",
      request: { query_string: "token_hash=secret&type=recovery" },
      tags: { organization: "test-org" },
    };
    sentryOptions.beforeSendTransaction(event);
    expect(event.request.query_string).toBe("token_hash=[redacted]&type=recovery");
    expect(event.tags.organization).toBe("test-org");
  });
});
