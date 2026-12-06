import "server-only";
import type { User } from "@supabase/supabase-js";
import type { createClient } from "./server";

type Client = Awaited<ReturnType<typeof createClient>>;
export type WorkspaceAccess = "ready" | "membership" | "unavailable" | "unconfirmed";

export async function redeemInvitation(client: Client, token: string): Promise<"accepted" | "invalid" | "unavailable"> {
  try {
    const { error, status } = await client.rpc("accept_invitation", { p_token: token });
    if (!error) return "accepted";
    return status === 0 || status >= 500 ? "unavailable" : "invalid";
  } catch {
    return "unavailable";
  }
}

export async function prepareWorkspace(client: Client, user: User | null): Promise<WorkspaceAccess> {
  if (!user?.id || !user.email_confirmed_at) return "unconfirmed";

  let bootstrapUnavailable = false;
  try {
    const { error, status } = await client.rpc("bootstrap_workspace");
    const needsInvitation = error?.code === "42501" && error.message === "invitation required";
    bootstrapUnavailable = status === 0 || status >= 500 || Boolean(error && !needsInvitation);
  } catch {
    bootstrapUnavailable = true;
  }

  // An existing active member can proceed even if bootstrap itself fails.
  try {
    const { data, error } = await client.from("memberships").select("id")
      .eq("user_id", user.id).eq("active", true).limit(1);
    if (error) return "unavailable";
    if (data?.length) return "ready";
    return bootstrapUnavailable ? "unavailable" : "membership";
  } catch {
    return "unavailable";
  }
}
