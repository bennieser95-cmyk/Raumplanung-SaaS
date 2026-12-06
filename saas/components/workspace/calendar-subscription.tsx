"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "./common";

export function CalendarSubscription() {
  const [pending, setPending] = useState(false);
  const [feedUrl, setFeedUrl] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function change(revoke: boolean) {
    if (!window.confirm(revoke ? "Kalenderzugang wirklich widerrufen? Bestehende Abonnements verlieren ihren Zugriff." : "Neuen Kalenderlink erstellen? Ein bisheriger Link wird dadurch ungültig.")) return;
    setPending(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/calendar/token", { method: revoke ? "DELETE" : "POST", cache: "no-store", credentials: "same-origin", redirect: "error" });
      const result = await response.json();
      if (!response.ok || !result.success || (!revoke && typeof result.feedUrl !== "string")) {
        setError(typeof result.error === "string" ? result.error : "Der Kalenderzugang konnte nicht geändert werden.");
        return;
      }
      setFeedUrl(revoke ? "" : result.feedUrl);
      setMessage(revoke ? "Der Kalenderzugang wurde widerrufen." : "Kalenderlink erstellt. Nur jetzt sichtbar – vertraulich in deinem Kalenderprogramm hinterlegen.");
    } catch { setError("Der Kalenderdienst ist nicht erreichbar. Es wurde kein Erfolg bestätigt."); }
    finally { setPending(false); }
  }
  return <section className="space-y-4"><h3 className="font-semibold">Persönliches ICS-Abonnement</h3><p className="text-sm text-muted-foreground">Lesezugriff auf deine eigenen aktiven Buchungen. Der geheime Link gewährt ohne Anmeldung Zugriff auf diese Daten. Nur in vertrauenswürdigen Kalenderprogrammen verwenden; nicht öffentlich teilen. Aktualisierungsintervalle bestimmt dein Kalenderprogramm.</p>
    <div className="flex flex-wrap gap-3"><Button className="min-h-11" disabled={pending} onClick={() => change(false)}>{pending ? "Bitte warten …" : "Neuen Kalenderlink erstellen"}</Button><Button variant="outline" className="min-h-11" disabled={pending} onClick={() => change(true)}>Kalenderzugang widerrufen</Button></div>
    {error && <p className="workspace-error" role="alert">{error}</p>}{message && <p className="workspace-success" role="status">{message}</p>}
    {feedUrl && <TextField label="Geheimer Kalenderlink" readOnly value={feedUrl} onFocus={e => e.currentTarget.select()} />}
  </section>;
}
