import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient, Prisma } from "@/app/generated/prisma/client";

type Claims = { sub: string; role: "authenticated"; email?: string };
const globalDb = globalThis as unknown as { workspaceDb?: PrismaClient; healthPool?: Pool };

function databaseUrl() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Datenbank ist nicht konfiguriert.");
  const url = new URL(connectionString);
  if (!["localhost", "127.0.0.1", "::1"].includes(url.hostname) &&
      !["require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode") ?? "")) {
    throw new Error("Datenbankverbindung erfordert TLS.");
  }
  return connectionString;
}

function baseClient() {
  const connectionString = databaseUrl();
  const db = globalDb.workspaceDb ?? new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  if (process.env.NODE_ENV !== "production") globalDb.workspaceDb = db;
  return db;
}

export async function pingDatabase(signal: AbortSignal) {
  if (signal.aborted) throw new Error("Health check aborted.");
  if (!globalDb.healthPool) {
    const url = new URL(databaseUrl());
    url.searchParams.delete("query_timeout");
    url.searchParams.delete("statement_timeout");
    const pool = new Pool({
      connectionString: url.toString(),
      max: 1,
      connectionTimeoutMillis: 800,
      query_timeout: 800,
      statement_timeout: 800,
    });
    pool.on("error", () => {});
    globalDb.healthPool = pool;
  }

  const client = await globalDb.healthPool.connect();
  let discard = true;
  let onAbort: (() => void) | undefined;
  try {
    if (signal.aborted) throw new Error("Health check aborted.");
    await Promise.race([
      client.query("SELECT 1"),
      new Promise<never>((_, reject) => {
        onAbort = () => reject(new Error("Health check aborted."));
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
    if (signal.aborted) throw new Error("Health check aborted.");
    discard = false;
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
    client.release(discard);
  }
}

/**
 * Claims must come from auth.getUser(), never request fields. The generated
 * client has no introspected models yet; parameterized raw SQL still uses RLS.
 */
export function workspaceDb(claims: Claims) {
  const db = baseClient();
  return db.$extends({
    name: "verified-workspace-rls",
    client: {
      async withRls<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
        return db.$transaction(async (tx) => {
          await tx.$executeRaw`SET LOCAL ROLE authenticated`;
          await tx.$queryRaw`SELECT set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`;
          return run(tx);
        }, { maxWait: 5000, timeout: 15000 });
      },
    },
  });
}
