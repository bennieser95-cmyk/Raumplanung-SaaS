import { pingDatabase } from "@/lib/db/client";
import { evaluateReadiness } from "./readiness";

function isConfigured() {
  const databaseUrl = process.env.DATABASE_URL;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!databaseUrl || !supabaseUrl || !publishableKey) return false;

  try {
    const url = new URL(supabaseUrl);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.pathname === "/" || url.pathname === "")
    );
  } catch {
    return false;
  }
}

async function checkSupabaseService(path: string, signal: AbortSignal, checkBody = false) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return false;

  const response = await fetch(new URL(path, url), {
    headers: { apikey: key },
    signal,
    cache: "no-store",
  });
  if (!response.ok) return false;
  if (!checkBody) return true;
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null &&
    "healthy" in body && body.healthy === true;
}

export function checkReadiness() {
  return evaluateReadiness(isConfigured(), {
    database: async (signal) => {
      await pingDatabase(signal);
      return true;
    },
    auth: (signal) => checkSupabaseService("/auth/v1/health", signal),
    storage: (signal) => checkSupabaseService("/storage/v1/health", signal, true),
  });
}
