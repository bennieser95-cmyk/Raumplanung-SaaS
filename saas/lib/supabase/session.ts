import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "./server";
import { AuthServiceUnavailableError, isRetryableAuthError } from "./auth-errors";
import type { Role } from "@/lib/workspace/types";

export const getWorkspaceSession = cache(async () => {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (isRetryableAuthError(error)) throw new AuthServiceUnavailableError();
  if (error || !user || !user.email_confirmed_at) return null;
  const { data: membership, error: membershipError } = await supabase
    .from("memberships").select("id,org_id,user_id,role,active")
    .eq("user_id", user.id).eq("active", true).order("created_at").limit(1).maybeSingle();
  if (membershipError) throw new Error("Arbeitsbereich konnte nicht geladen werden.");
  if (!membership) return null;
  return {
    user,
    membership: { id: membership.id as string, orgId: membership.org_id as string, userId: user.id, role: membership.role as Role, active: true },
    claims: { sub: user.id, role: "authenticated" as const, email: user.email },
  };
});

export async function requireWorkspaceSession() {
  let session: Awaited<ReturnType<typeof getWorkspaceSession>>;
  try {
    session = await getWorkspaceSession();
  } catch (error) {
    if (error instanceof AuthServiceUnavailableError) redirect("/anmelden?error=unavailable");
    throw error;
  }
  if (!session) redirect("/anmelden");
  return session;
}

export async function requirePlatformAdminSession() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (isRetryableAuthError(error)) redirect("/anmelden?error=unavailable");
  if (error || !user || !user.email_confirmed_at) redirect("/anmelden");
  const { data: allowed, error: roleError } = await supabase.rpc("is_platform_admin");
  if (roleError || allowed !== true) throw new Error("Plattform-Administrator erforderlich.");
  return { user, claims: { sub: user.id, role: "authenticated" as const, email: user.email } };
}
