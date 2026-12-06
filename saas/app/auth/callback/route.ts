import { NextResponse, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isRetryableAuthError } from "@/lib/supabase/auth-errors";
import { prepareWorkspace, redeemInvitation } from "@/lib/supabase/workspace";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  const invitationValue = params.get("invitation");
  const invitation = invitationValue && /^[a-f0-9]{64}$/.test(invitationValue) ? invitationValue : null;
  let destination = invitation ? `/einladung/${invitation}?error=callback` : "/anmelden?error=callback";

  try {
    if (code || (tokenHash && (type === "signup" || type === "recovery" || type === "invite" || type === "email"))) {
      const supabase = await createClient({ cookieWrites: "required" });
      let user: User | null = null;
      let recovery = false;
      if (code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (isRetryableAuthError(error)) destination = invitation ? `/einladung/${invitation}?error=unavailable` : "/anmelden?error=unavailable";
        if (!error && data.session) {
          user = data.user;
          recovery = "redirectType" in data && data.redirectType === "recovery";
        }
      } else if (tokenHash && (type === "signup" || type === "recovery" || type === "invite" || type === "email")) {
        const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
        if (isRetryableAuthError(error)) destination = invitation ? `/einladung/${invitation}?error=unavailable` : "/anmelden?error=unavailable";
        if (!error && data.session) {
          user = data.user;
          recovery = type === "recovery";
        }
      }

      if (user) {
        if (recovery) destination = "/passwort-zuruecksetzen";
        else if (invitation && user.email_confirmed_at) {
          destination = `/einladung/${invitation}?error=invitation`;
          const result = await redeemInvitation(supabase, invitation);
          if (result === "accepted") destination = "/dashboard";
          else if (result === "unavailable") destination = `/einladung/${invitation}?error=invitation-unavailable`;
        } else if (!invitation) {
          destination = "/anmelden?error=workspace";
          const access = await prepareWorkspace(supabase, user);
          if (access === "ready") destination = "/dashboard";
          else if (access === "membership") destination = "/anmelden?error=membership";
          else if (access === "unconfirmed") destination = "/anmelden?error=callback";
        }
      }
    }
  } catch {
    // Keep the safe destination for the stage that failed.
  }
  const response = NextResponse.redirect(new URL(destination, request.url));
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
