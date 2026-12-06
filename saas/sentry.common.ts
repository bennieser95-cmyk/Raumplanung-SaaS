import type { NodeOptions } from "@sentry/nextjs";
import { scrubAuthTokens } from "./lib/monitoring/scrub-auth-tokens";

export const sentryOptions = {
  dsn: "https://ec21540f36825da848fa91f701f4108e@o4512493157416960.ingest.de.sentry.io/4512493168296016",
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1 : 0.1,
  beforeSend(event) {
    scrubAuthTokens(event);
    return event;
  },
  beforeSendSpan(span) {
    scrubAuthTokens(span);
    return span;
  },
  beforeSendTransaction(event) {
    scrubAuthTokens(event);
    return event;
  },
  beforeBreadcrumb(breadcrumb) {
    scrubAuthTokens(breadcrumb);
    return breadcrumb;
  },
  dataCollection: {
    userInfo: false,
    httpBodies: [],
    httpHeaders: false,
    cookies: false,
    urlQueryParams: false,
    frameContextLines: 0,
    stackFrameVariables: false,
    // Datensparsamkeit (DSGVO): keine Abfrageparameter, Queue-Argumente, GraphQL-/MCP- oder KI-Inhalte senden.
    databaseQueryData: false,
    queues: false,
    graphQL: { document: false, variables: false },
    mcp: { inputs: false, outputs: false },
    genAI: { inputs: false, outputs: false },
  },
} satisfies NodeOptions;