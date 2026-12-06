"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { authUnavailableMessage, isRetryableAuthError } from "@/lib/supabase/auth-errors";
import { prepareWorkspace, redeemInvitation, type WorkspaceAccess } from "@/lib/supabase/workspace";
import { invitationUnavailableMessage } from "./feedback";

export type AuthResult = { error?: string; message?: string };
const credentials = z.object({ email: z.email().max(254), password: z.string().min(12).max(128) });
const invalidInvitation = "Einladung ungültig, abgelaufen oder für eine andere E-Mail-Adresse.";

function passwordError(error: { code?: string }, fallback: string) {
  return error.code === "weak_password"
    ? "Das Passwort erfüllt die Sicherheitsvorgaben des Anmeldedienstes nicht. Verwende ein längeres, einzigartiges Passwort mit Groß- und Kleinbuchstaben, Zahlen und Sonderzeichen."
    : fallback;
}

function workspaceError(access: Exclude<WorkspaceAccess, "ready">) {
  if (access === "unavailable") return "Arbeitsbereich konnte nicht geprüft werden. Bitte versuche es erneut.";
  if (access === "unconfirmed") return "Anmeldung nicht möglich. Prüfe Zugangsdaten und E-Mail-Bestätigung.";
  return "Keine aktive Mitgliedschaft oder Arbeitsbereich noch nicht verfügbar. Öffne deine Einladung oder kontaktiere deinen Administrator.";
}

function origin() {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (!configured && process.env.NODE_ENV === "production") throw new Error("App-URL nicht konfiguriert.");
  const url = new URL(configured ?? "http://localhost:3000");
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") throw new Error("HTTPS erforderlich.");
  return url.origin;
}

export async function authAction(_previous: AuthResult, formData: FormData): Promise<AuthResult> {
  const action = formData.get("action");
  let destination: string | null = null;
  try {
    const supabase = await createClient({ cookieWrites: "required" });
    if (action === "login") {
      // Existing accounts may have shorter legacy passwords.
      const email = z.email().max(254).parse(formData.get("email"));
      const password = z.string().min(1).max(128).parse(formData.get("password"));
      const invitation = formData.get("token");
      if (invitation !== null && (typeof invitation !== "string" || !/^[a-f0-9]{64}$/.test(invitation))) return { error: invalidInvitation };
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (isRetryableAuthError(error)) return { error: authUnavailableMessage };
      if (error || !data.user || !data.session) return { error: "Anmeldung nicht möglich. Prüfe Zugangsdaten und E-Mail-Bestätigung." };
      if (!data.user.email_confirmed_at) return { error: workspaceError("unconfirmed") };
      if (typeof invitation === "string") {
        const result = await redeemInvitation(supabase, invitation);
        if (result !== "accepted") return { error: result === "unavailable" ? invitationUnavailableMessage : invalidInvitation };
      }
      const access = await prepareWorkspace(supabase, data.user);
      if (access !== "ready") return { error: workspaceError(access) };
      destination = "/dashboard";
    } else if (action === "register") {
      const { email, password } = credentials.parse(Object.fromEntries(formData));
      const displayName = z.string().trim().min(1).max(120).parse(formData.get("displayName"));
      const organizationName = z.string().trim().min(1).max(120).parse(formData.get("organizationName"));
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { data: { display_name: displayName, organization_name: organizationName }, emailRedirectTo: `${origin()}/auth/callback` },
      });
      if (isRetryableAuthError(error)) return { error: authUnavailableMessage };
      if (error) return { error: passwordError(error, "Registrierung nicht möglich. Bitte später erneut versuchen.") };
      if (!data.user?.id) return { error: "Registrierung nicht möglich. Bitte später erneut versuchen." };
      if (data.session) {
        const access = await prepareWorkspace(supabase, data.user);
        if (access !== "ready") return { error: workspaceError(access) };
        destination = "/dashboard";
      } else return { message: "Falls die Registrierung möglich ist, erhältst du eine E-Mail. Öffne den zuletzt angeforderten Bestätigungslink im gleichen Browser und auf demselben Gerät." };
    } else if (action === "resendConfirmation") {
      const email = z.email().max(254).parse(formData.get("email"));
      const tokenValue = formData.get("token");
      const token = tokenValue === null ? null : z.string().regex(/^[a-f0-9]{64}$/).parse(tokenValue);
      const emailRedirectTo = `${origin()}/auth/callback${token ? `?invitation=${token}` : ""}`;
      const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo } });
      if (isRetryableAuthError(error)) return { error: authUnavailableMessage };
      return { message: "Falls ein unbestätigtes Konto vorhanden ist und der Versand möglich war, erhältst du eine E-Mail. Öffne den zuletzt angeforderten Link im gleichen Browser und auf demselben Gerät; versuche es später erneut, falls keine E-Mail ankommt." };
    } else if (action === "reset") {
      const email = z.email().max(254).parse(formData.get("email"));
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin()}/auth/callback?flow=recovery` });
      if (isRetryableAuthError(error)) return { error: authUnavailableMessage };
      if (error) return { error: "Anfrage nicht möglich. Bitte später erneut versuchen." };
      return { message: "Anfrage angenommen. Falls ein Konto existiert, prüfe dein Postfach und öffne den Link im gleichen Browser und auf demselben Gerät." };
    } else if (action === "updatePassword") {
      const password = z.string().min(12).max(128).parse(formData.get("password"));
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (isRetryableAuthError(userError)) return { error: authUnavailableMessage };
      if (userError || !user) return { error: "Dieser Link ist ungültig oder abgelaufen. Fordere einen neuen Link an." };
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return { error: passwordError(error, "Passwort konnte nicht gespeichert werden.") };
      const { error: logoutError } = await supabase.auth.signOut({ scope: "global" });
      if (logoutError) return { error: "Passwort geändert, aber Sitzungen konnten nicht abgemeldet werden. Bitte melde dich erneut ab." };
      destination = "/anmelden";
    } else if (action === "acceptInvitation") {
      const token = z.string().regex(/^[a-f0-9]{64}$/).parse(formData.get("token"));
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (isRetryableAuthError(userError)) return { error: authUnavailableMessage };
      if (userError || !user) return { error: "Melde dich zuerst mit der eingeladenen E-Mail-Adresse an oder erstelle unten dein Konto." };
      if (!user.email_confirmed_at) return { error: "Bestätige zuerst deine E-Mail-Adresse, bevor du die Einladung annimmst." };
      const result = await redeemInvitation(supabase, token);
      if (result !== "accepted") return { error: result === "unavailable" ? invitationUnavailableMessage : invalidInvitation };
      destination = "/dashboard";
    } else if (action === "registerInvitee") {
      const { email, password } = credentials.parse(Object.fromEntries(formData));
      const displayName = z.string().trim().min(1).max(120).parse(formData.get("displayName"));
      const token = z.string().regex(/^[a-f0-9]{64}$/).parse(formData.get("token"));
      const { data, error } = await supabase.auth.signUp({
        email, password, options: { data: { display_name: displayName }, emailRedirectTo: `${origin()}/auth/callback?invitation=${token}` },
      });
      if (isRetryableAuthError(error)) return { error: authUnavailableMessage };
      if (error) return { error: passwordError(error, "Konto konnte nicht angelegt werden.") };
      if (!data.user?.id) return { error: "Konto konnte nicht angelegt werden." };
      if (data.session) {
        if (!data.user.email_confirmed_at) return { error: workspaceError("unconfirmed") };
        const result = await redeemInvitation(supabase, token);
        if (result === "unavailable") return { error: invitationUnavailableMessage };
        if (result === "invalid") return { error: "Konto angelegt, Einladung aber noch nicht verfügbar. Bestätige deine E-Mail und öffne die Einladung erneut." };
        destination = "/dashboard";
      }
      else return { message: "Falls die Kontoanfrage möglich ist, erhältst du eine E-Mail. Öffne den zuletzt angeforderten Bestätigungslink im gleichen Browser und auf demselben Gerät. Öffne danach bei Bedarf diese Einladung erneut." };
    } else return { error: "Unbekannte Aktion." };
  } catch {
    return { error: "Anfrage nicht möglich. Bitte Eingaben und Konfiguration prüfen." };
  }
  if (destination) redirect(destination);
  return {};
}

export async function signOut(): Promise<void> {
  const supabase = await createClient({ cookieWrites: "required" });
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) throw new Error("Abmeldung fehlgeschlagen.");
  redirect("/anmelden");
}
