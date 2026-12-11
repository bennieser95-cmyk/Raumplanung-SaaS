import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "@/app/generated/prisma/client";

type Claims = { sub: string; role: "authenticated"; email?: string };
const globalDb = globalThis as unknown as { workspaceDb?: PrismaClient; healthDb?: PrismaClient };

function baseClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Datenbank ist nicht konfiguriert.");
  const url = new URL(connectionString);
  if (!["localhost", "127.0.0.1", "::1"].includes(url.hostname) &&
      !["require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode") ?? "")) {
    throw new Error("Datenbankverbindung erfordert TLS.");
  }
  const db = globalDb.workspaceDb ?? new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  if (process.env.NODE_ENV !== "production") globalDb.workspaceDb = db;
  return db;
}

export async function pingDatabase() {
  const db = globalDb.healthDb ?? baseClient();
  globalDb.healthDb = db;
  await db.$queryRaw`SELECT 1`;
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
