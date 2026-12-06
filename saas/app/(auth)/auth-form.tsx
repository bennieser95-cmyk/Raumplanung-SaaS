"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { authAction } from "./actions";

export function AuthForm({ mode, token, initialError }: { mode: "login" | "register" | "reset" | "updatePassword" | "acceptInvitation" | "registerInvitee" | "resendConfirmation"; token?: string; initialError?: string }) {
  const [state, action, pending] = useActionState(authAction, {});
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const registration = mode === "register" || mode === "registerInvitee";
  const title = { login: "Anmelden", register: "Firma registrieren", reset: "Link anfordern", updatePassword: "Passwort speichern", acceptInvitation: "Einladung annehmen", registerInvitee: "Konto für Einladung erstellen", resendConfirmation: "Bestätigungslink erneut senden" }[mode];
  const error = state.error ?? (state.message ? undefined : initialError);
  return <section className="auth-card">
    <div className="mb-8 flex items-center gap-3"><span className="auth-brand-icon"><LayoutGrid aria-hidden="true" /></span><span className="text-lg font-bold text-heading">Raumplanung</span></div>
    <p className="dashboard-eyebrow">Dein Arbeitsbereich</p>
    <h1 className="mt-2 mb-6 text-2xl font-bold">{title}</h1>
    <form action={action} className="grid gap-4">
      <input type="hidden" name="action" value={mode} />
      {token && <input type="hidden" name="token" value={token} />}
      {registration && <label className="grid gap-1">Name<input className="rounded border p-3" name="displayName" autoComplete="name" required maxLength={120} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>}
      {mode === "register" && <label className="grid gap-1">Firmenname<input className="rounded border p-3" name="organizationName" autoComplete="organization" required maxLength={120} value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} /></label>}
      {mode !== "updatePassword" && mode !== "acceptInvitation" && <label className="grid gap-1">E-Mail<input className="rounded border p-3" name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>}
      {mode !== "reset" && mode !== "acceptInvitation" && mode !== "resendConfirmation" && <label className="grid gap-1">{mode === "updatePassword" ? "Neues Passwort" : "Passwort"}<input className="rounded border p-3" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "login" ? 1 : 12} maxLength={128} /></label>}
      {registration && <p className="text-sm text-muted-foreground">Mindestens 12 Zeichen. Der Anmeldedienst kann weitere Passwortregeln prüfen. Die E-Mail-Adresse muss bestätigt werden.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {state.message && <p role="status" className="text-sm text-green-800">{state.message}</p>}
      <button className="min-h-11 rounded-lg bg-primary p-3 font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50" disabled={pending}>{pending ? "Bitte warten …" : title}</button>
    </form>
    <nav className="mt-6 flex flex-wrap gap-4 border-t pt-5 text-sm font-medium text-primary underline-offset-4 [&_a:hover]:underline" aria-label="Konto">
      <Link href="/anmelden">Anmelden</Link><Link href="/registrieren">Firma registrieren</Link><Link href="/passwort-vergessen">Passwort vergessen?</Link><Link href="/bestaetigung-erneut">Bestätigung erneut senden</Link>
    </nav>
  </section>;
}
