"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { workspaceAction } from "@/lib/workspace/actions";
import type { ActionResult, WorkspaceActionName } from "@/lib/workspace/types";

export function Panel({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return <section className={`workspace-panel ${className}`}>{title && <h2 className="mb-4 text-lg font-semibold">{title}</h2>}{children}</section>;
}

export function ScrollableTable({ label, children }: { label: string; children: ReactNode }) {
  return <div className="workspace-table-scroll focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" role="region" aria-label={`${label} (bei Bedarf horizontal scrollen)`} tabIndex={0}>{children}</div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="workspace-field"><span>{label}</span>{children}</label>;
}

export function TextField({ label, ...props }: React.ComponentProps<typeof Input> & { label: string }) {
  return <Field label={label}><Input {...props} /></Field>;
}

export function SelectField({ label, children, ...props }: React.ComponentProps<"select"> & { label: string }) {
  return <Field label={label}><select {...props} className="workspace-select">{children}</select></Field>;
}

export function ActionForm({ action, children, submit = "Speichern", submitAriaLabel, values = {}, onSuccess, transform, confirm, className = "" }: {
  action: WorkspaceActionName; children?: ReactNode; submit?: string; submitAriaLabel?: string;
  values?: Record<string, string>; onSuccess?: (result: ActionResult) => void;
  transform?: (data: FormData) => void; confirm?: string; className?: string;
}) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const inFlight = useRef(false);
  const router = useRouter();
  const id = useId();
  return <form className={`space-y-4 ${className}`} aria-describedby={result ? id : undefined} onSubmit={async event => {
    event.preventDefault();
    if (inFlight.current) return;
    if (confirm && !window.confirm(confirm)) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    inFlight.current = true;
    setPending(true);
    setResult(null);
    try {
      data.set("action", action);
      Object.entries(values).forEach(([key, value]) => data.set(key, value));
      try { transform?.(data); }
      catch (error) {
        setResult({ action, success: false, error: error instanceof Error ? error.message : "Bitte Eingaben prüfen." });
        return;
      }
      const response = await workspaceAction(data);
      let displayedResponse = response;
      if (action === "inviteMember" && response.success) {
        const path = response.data?.invitationUrl;
        if (path && /^\/einladung\/[0-9a-f]{64}$/i.test(path)) {
          displayedResponse = { ...response, data: { ...response.data, invitationUrl: new URL(path, window.location.origin).href } };
        } else {
          displayedResponse = { ...response, data: { ...response.data, invitationUrl: undefined }, error: "Einladung wurde erstellt, aber der Link konnte nicht angezeigt werden. Bitte eine neue Einladung erstellen." };
        }
      }
      setResult(displayedResponse);
      if (response.success) {
        if (!displayedResponse.error) form.reset();
        router.refresh();
        onSuccess?.(displayedResponse);
      }
    } catch { setResult({ action, success: false, error: "Die Anfrage konnte nicht abgeschlossen werden. Bitte erneut versuchen." }); }
    finally { inFlight.current = false; setPending(false); }
  }}>
    <fieldset disabled={pending} className="min-w-0 space-y-4">
      {children}
      <Button type="submit" className="min-h-11 max-w-full whitespace-normal" aria-label={pending ? undefined : submitAriaLabel} disabled={pending}>{pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}{pending ? "Wird gespeichert …" : submit}</Button>
    </fieldset>
    {result && <div id={id} role={result.success && !result.error ? "status" : "alert"} className={result.success && !result.error ? "workspace-success" : "workspace-error"}>
      {result.success ? action === "inviteMember" ? result.error || "Einladung erstellt – Link sicher weitergeben." : "Gespeichert." : result.error || "Die Änderung wurde abgelehnt."}
      {result.data?.invitationUrl && <p className="mt-2 break-all">Einladungslink (vertraulich weitergeben): <a className="underline" href={result.data.invitationUrl}>{result.data.invitationUrl}</a></p>}
    </div>}
  </form>;
}

export function Empty({ children = "Für diese Auswahl sind keine Einträge vorhanden." }: { children?: ReactNode }) {
  return <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">{children}</p>;
}

export function Status({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "green" | "orange" | "blue" }) {
  return <span className={`workspace-status workspace-status-${tone}`}>{children}</span>;
}
