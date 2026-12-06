"use client";

import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";

export function SpaceQrCode({ spaceId, spaceName, floorName, locationName, open, onOpen, onClose }: {
  spaceId: string; spaceName: string; floorName?: string; locationName?: string;
  open: boolean; onOpen: () => void; onClose: () => void;
}) {
  const httpsRequired = open && typeof window !== "undefined"
    && process.env.NODE_ENV === "production" && window.location.protocol !== "https:";
  const url = open && !httpsRequired && typeof window !== "undefined"
    ? new URL(`/check-in/${encodeURIComponent(spaceId)}`, window.location.origin).href
    : null;
  const label = [locationName, floorName, spaceName].filter(Boolean).join(" · ");

  return <div className="mt-5 border-t pt-5">
    <Button type="button" variant="outline" className="min-h-11" aria-expanded={open} aria-controls={`space-qr-${spaceId}`} onClick={open ? onClose : onOpen}>
      {open ? "QR-Code schließen" : "QR-Code anzeigen"}
    </Button>
    <section id={`space-qr-${spaceId}`} hidden={!open} aria-label={`QR-Code für ${spaceName}`} className="mt-4 space-y-3">
      {httpsRequired && <p role="alert" className="workspace-error">In Produktion muss die App über HTTPS geöffnet werden, bevor ein QR-Code erzeugt werden kann.</p>}
      {url && <>
        <p className="text-sm text-muted-foreground">Der QR-Code enthält nur den Link zu diesem Platz – keine Zugangsdaten oder persönlichen Daten.</p>
        <QRCodeSVG value={url} size={208} level="M" marginSize={4} title={`QR-Code für ${spaceName}`} />
        <p className="break-all text-sm"><a className="text-primary underline" href={url}>{url}</a></p>
        <p className="text-xs text-muted-foreground">Die Adresse muss auf dem scannenden Gerät erreichbar sein. „localhost“ bezeichnet auf dem Mobilgerät dieses Gerät selbst. In Produktion HTTPS verwenden.</p>
        <Button type="button" className="min-h-11" onClick={() => window.print()}>QR-Code drucken</Button>
      </>}
    </section>
    {url && createPortal(<div className="workspace-space-qr-print" aria-hidden="true">
      <style>{`
        .workspace-space-qr-print { display: none; }
        @media print {
          body > :not(.workspace-space-qr-print) { display: none !important; }
          body > .workspace-space-qr-print {
            display: flex !important; flex-direction: column; align-items: center;
            gap: 12pt; padding: 20pt !important; color: black; background: white;
            font-family: sans-serif; text-align: center;
          }
          .workspace-space-qr-print p { margin: 0; overflow-wrap: anywhere; }
        }
      `}</style>
      <h1>QR-Check-in</h1>
      <p>{label}</p>
      <QRCodeSVG value={url} size={300} level="M" marginSize={4} />
      <p>{url}</p>
      <p>Scannen, anmelden und die eigene Buchung auswählen. Falls die Anmeldung geöffnet wird, den QR-Code danach erneut scannen.</p>
    </div>, document.body)}
  </div>;
}
