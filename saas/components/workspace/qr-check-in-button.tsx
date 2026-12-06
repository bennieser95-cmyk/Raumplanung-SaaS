"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/workspace/types";
import { qrCheckInAction } from "./qr-check-in-action";

export function QrCheckInButton({ spaceId, bookingId, startsLabel }: { spaceId: string; bookingId: string; startsLabel: string }) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const inFlight = useRef(false);
  const router = useRouter();
  const resultId = useId();

  return <form aria-describedby={result ? resultId : undefined} onSubmit={async event => {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setResult(null);
    try {
      const data = new FormData(event.currentTarget);
      const response = await qrCheckInAction(data);
      setResult(response);
      if (response.success) router.refresh();
    } catch {
      setResult({ action: "checkIn", success: false, error: "Der Check-in konnte nicht bestätigt werden. Bitte aktualisiere die Seite und prüfe den Buchungsstatus." });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }}>
    <input type="hidden" name="spaceId" value={spaceId} />
    <input type="hidden" name="bookingId" value={bookingId} />
    <Button type="submit" className="min-h-11 max-w-full whitespace-normal" disabled={pending} aria-label={`Für Buchung ab ${startsLabel} einchecken`}>
      {pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
      {pending ? "Check-in wird geprüft …" : "Für diese Buchung einchecken"}
    </Button>
    {result && <p id={resultId} role={result.success ? "status" : "alert"} className={`mt-3 ${result.success ? "workspace-success" : "workspace-error"}`}>
      {result.success ? "Erfolgreich eingecheckt." : result.error || "Der Check-in wurde abgelehnt."}
    </p>}
  </form>;
}
