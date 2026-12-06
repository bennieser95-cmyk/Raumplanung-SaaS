This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

The project uses Bun. Copy `.env.example` to `.env.local` and configure only
the development Supabase project. `NEXT_PUBLIC_APP_URL` must match the app
origin and the Supabase Auth redirect allowlist.

`bun run dev`, `bun run build`, `bun run typecheck`, and `bun run test`
generate the Prisma client before running. Client generation is offline and
does not introspect, migrate, or connect to a database. `DIRECT_URL` is required
for database introspection, not for client generation. SQL migrations remain
the source of truth; do not use `prisma migrate`.

## Buchung und Belegungszeitraum

`WorkspaceData.occupancyWindow` beschreibt ein konservativ nach innen gerundetes
halb offenes UTC-Intervall `[startsAt, endsAt)` innerhalb des serverseitig im
Snapshot abgefragten Belegungszeitraums. Ein fehlendes oder `null`-Fenster
bedeutet ungeprüfte Belegung, nicht freie Plätze. Die
Buchungssuche fragt Zeiträume außerhalb des Fensters mandantengeprüft erneut
ab; bis zum Ergebnis und bei Fehlern bleibt Buchen gesperrt. Der Grundriss
kennzeichnet solche Zeiträume als ungeprüft und verweist auf die Suche.
Anzeigen sind Momentaufnahmen; das Speichern prüft Konflikte und Regeln
erneut serverseitig.

Admins können zukünftige bestätigte Buchungen auf aktive Mitglieder übertragen;
Manager benötigen Zugriff auf die bisherige und die neue Person (eigene Person
oder verwaltetes Teammitglied). Verfügbarkeit, Teamzonen und Buchungsregeln
gelten für die neue Person. Beide Personen erhalten bei einer Übertragung eine
Benachrichtigung; der ursprüngliche Buchende bleibt dokumentiert. Die Migration
`transfer_booking_ownership` muss dafür auf dem Zielstand vorhanden sein.

Die Übersicht zeigt eine schematische räumliche Projektion der gespeicherten
Wandflächen und Öffnungen sowie Platzumrisse und Positionsmarkierungen; die
Wandstärke ist dort nicht dargestellt. Die 3D-Ansicht im Grundriss verwendet
die gespeicherte Wandstärke. Markierungen stehen für Positionen, nicht für
Möbel; eine Bodenplatte wird nicht aus einem rechteckigen Bildausschnitt
abgeleitet. Die Draufsicht und die textuelle Platzliste bleiben verfügbar.

Die Berechnung setzt die vorhandenen `workspace_snapshot`-Grenzen
`now() - interval '1 day'` und `now() + interval '730 days'` voraus. Bei
Änderungen an dieser Datenbankfunktion müssen die Servicegrenzen mitgeändert
werden; eine abweichend deployte Funktionsdefinition wird nicht erkannt.

## QR-Check-in

Administratoren können unter „Büro verwalten“ für jeden Platz einen QR-Code
lokal erzeugen und drucken. Der Code enthält nur die aktuelle App-Adresse und
die Platz-ID, keine Buchungsdaten, Zugangsdaten oder personenbezogenen Daten.
Die Adresse muss auf dem scannenden Gerät erreichbar sein; `localhost` zeigt
dort auf das Mobilgerät. Produktiv ist HTTPS erforderlich.

Der Scan öffnet eine geschützte Seite mit eigenen bestätigten Buchungen für
diesen Platz. Jede Buchung muss ausdrücklich ausgewählt werden; es wird keine
Buchung angelegt. Nach einer nötigen Anmeldung muss der Code erneut gescannt
werden. Der Server-Check-in prüft Berechtigung, Platz und Zeitfenster und speichert
den Status in Supabase; Fehler werden angezeigt. Dafür muss die zugehörige
SQL-Migration angewendet sein. Der Web-Check-in bleibt verfügbar. Gedruckte
Codes nach einem Wechsel der App-Adresse ersetzen.

## Grundriss-Editor: Aktualisierungen

Bei einer fremden Geometrie-, Maßstabs- oder Höhenänderung bleiben lokale
Entwürfe einschließlich nicht übernommener Formulareingaben erhalten.
Speichern ist dann gesperrt; Geometrie kann vor dem bestätigten Verwerfen als
JSON exportiert werden. Saubere Ansichten übernehmen Aktualisierungen automatisch.
Beim Löschen einer Wand oder beim Rückgängigmachen/Wiederholen einer Änderung
an der ausgewählten Wand werden unübernommene Wand- und Öffnungseingaben vor
dem Verwerfen bestätigt. Eingaben an einer anderen Wand bleiben erhalten.
Die vorbereitete SQL-Migration erhöht die Geometrieversion auch bei Änderungen
von Maßstab oder Höhe. Dadurch werden veraltete Geometrieentwürfe beim
Speichern serverseitig abgelehnt. Das gilt erst nach Anwendung der Migration.

## SVG-Wandvorschlag im Grundriss-Editor

Der Import liest die Datei **lokal**; er überträgt weder die Datei noch ihren
XML-Inhalt. Er erzeugt nur einen überprüfbaren Vorschlag aus geraden Kanten,
keine Erkennung von Wänden, Türen, Fenstern oder Räumen. Auch Möbel, gefüllte
Flächen und unsichtbare Kanten können vorgeschlagen werden. Farben, Füllungen
und SVG-Strichstärken beeinflussen den Vorschlag nicht. Alle vorgeschlagenen
Wände erhalten 0,15 m Stärke und die Stockwerkhöhe; Öffnungen werden nicht
erzeugt. Die SVG-Nutzerkoordinaten einschließlich negativer Koordinaten werden
1:1 zu Editor-Einheiten. Der bestehende Stockwerkmaßstab wird **nicht** aus der
SVG ermittelt und muss anhand des Originals überprüft werden.

Die Vorschau besteht ausschließlich aus neu erzeugten Linien, nicht aus
Datei-Markup. Erst nach Ankreuzen der Prüfung und Bestätigung ersetzt der
Vorschlag die aktuellen Wände und Öffnungen im lokalen Entwurf; Plätze und
Räume bleiben unverändert. „Geometrie speichern“ ist ein separater Schritt,
der die abgeleiteten Geometriedaten überträgt. Der bisherige JSON-Import,
Undo/Redo und der Konfliktschutz bleiben erhalten. Nicht übernommene Wand-
oder Öffnungseingaben werden vor dem Ersetzen ausdrücklich abgefragt und
bleiben bei Abbruch oder fehlgeschlagener Übernahme erhalten.

**Unterstützter, absichtlich strenger SVG-Teilumfang:**

- UTF-8/XML 1.0; optionaler XML-Header und Kommentare. Ein `<svg>` mit
  optionalem `xmlns="http://www.w3.org/2000/svg"`, einer positiven `viewBox`
  oder positiven numerischen `width` **und** `height`. Es gelten nur
  einheitenlose Zahlen bzw. `px`; insbesondere `%`, `mm`, `cm`, `pt` und `em`
  werden abgelehnt. `viewBox`-Nutzerkoordinaten werden nicht auf die
  Ausgabebreite/-höhe skaliert oder verschoben. Damit der Ausschnitt nicht
  falsch übernommen wird, müssen alle transformierten Kanten vollständig in
  der `viewBox` bzw. ohne `viewBox` im Rechteck `(0,0,width,height)` liegen.
  `preserveAspectRatio` unterstützt nur proportionale `meet`-Ausrichtungen.
- Gruppen `<g>` und `<line>`, `<polyline>`, `<polygon>`, nicht abgerundete
  `<rect>` sowie `<path>` mit absoluten oder relativen `M`, `L`, `H`, `V`, `Z`,
  wiederholten Koordinaten und mehreren Teilpfaden. Geschlossene Konturen
  ergeben einzelne Wandsegmente. Null-Längen, Segmente unter 1 cm im
  aktuellen Maßstab und exakt doppelte Kanten (auch in Gegenrichtung) werden
  abgelehnt.
- Auf Gruppen und Geometrieelementen `transform` mit `matrix`, `translate`,
  `scale`, `rotate` (auch um einen Mittelpunkt), `skewX` und `skewY`; Listen
  und verschachtelte Gruppen werden in SVG-Reihenfolge kombiniert. Singuläre
  oder nahezu singuläre Transformationen und Transformationen auf dem
  Wurzelelement werden abgelehnt.
- `id` sowie einfache `fill`, `stroke`, `stroke-width`, `stroke-linecap`,
  `stroke-linejoin`, `stroke-miterlimit` und `fill-rule`, auch als entsprechende
  Inline-`style`-Angaben. Akzeptierte Farbnamen sind `none`, `black`, `white`,
  `red`, `green`, `blue`, `gray`, `grey`, `silver`, `yellow`, `orange`,
  `brown`, `teal`, `purple`, `navy`, `lime`, `aqua`, `maroon`, `olive` und
  `fuchsia`, außerdem `#rgb`, `#rrggbb` und kommasepariertes `rgb(...)`.
  Diese Darstellung wird nicht in Wandattribute umgerechnet.

Ein importierbares Beispiel (der reale Maßstab ist frei zu prüfen):

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">
  <g transform="translate(5 5)" fill="none" stroke="#333">
    <rect x="0" y="0" width="80" height="40"/>
    <path d="M40 0 V40"/>
  </g>
</svg>
```

Es gibt keinen Teilimport: unbekannte Elemente, Attribute, CSS-Eigenschaften
und nicht sicher interpretierbare Geometrie führen zu einer Fehlermeldung.
Nicht unterstützt sind u. a. Kreise/Ellipsen, Kurven und Bögen in Pfaden,
abgerundete Rechtecke, Text, Bilder, `use`/`defs`, CSS-Stylesheets, Rasterdaten,
Masken, Clipping, gestrichelte Linien, Sichtbarkeits-/Transparenzeffekte,
externe Ressourcen und SVG-Namespaces mit Präfix. DOCTYPE, XML-Entities,
Verarbeitungsanweisungen, Skripte und Event-Handler sind verboten; es wird kein
Browser-XML/HTML-Parser für die Datei aufgerufen.

Grenzen: 1 MiB UTF-8, 5.000 XML-Tags/Kommentare, 32 Verschachtelungsebenen und
32 Attribute je Element, 2.000 Wandsegmente, 10.000 Zahlen/Befehle je Liste und
64 Transformationen je Element. Eingabezahlen sind auf ±1.000.000.000,
Transformationsparameter auf ±1.000.000 und resultierende Koordinaten wie beim
JSON-Validator auf ±100.000 begrenzt. Diese Grenzen und der Umfang garantieren
weder Vollständigkeit noch einen korrekten realen Maßstab.

## DXF-Wandvorschlag im Grundriss-Editor

Der DXF-Import liest die Datei ausschließlich lokal und erzeugt eine Vorschau
aus neuen Linien. Unterstützt werden ASCII-/UTF-8-Textdateien mit einem
`ENTITIES`-Abschnitt und geraden `LINE`- und `LWPOLYLINE`-Objekten im
Modellbereich. Geschlossene Polylinien werden geschlossen; Bögen, Blöcke und
alle anderen Objekttypen werden mit einer Fehlermeldung abgelehnt. Es gibt
keinen stillen Teilimport. `HEADER`, Tabellen und andere Abschnitte werden
nicht zur Erkennung oder Umrechnung ausgewertet.

Die DXF-X-Koordinaten werden unverändert übernommen, die Y-Achse wird für den
Editor umgekehrt. Zeichnungseinheiten einschließlich `$INSUNITS` werden nicht
automatisch umgerechnet: Der bestehende Stockwerkmaßstab muss anhand des
Originals geprüft werden. Jedes Segment erhält 0,15 m Wandstärke und die
Stockwerkhöhe. Layer, deren Sichtbarkeit und Farben werden nicht ausgewertet;
auch Möbel- und sonstige Linien können daher als Wände erscheinen. Explizit
unsichtbare Einzelobjekte, Papierbereich, 3D-Koordinaten, abweichende
Extrusionsrichtungen sowie Polylinien mit Breite, Höhenlage oder Krümmung
werden abgelehnt. Türen, Fenster und Räume werden nicht automatisch erkannt.

Wie beim SVG-Import muss der Vorschlag einschließlich Maßstab in der Vorschau
ausdrücklich bestätigt werden. Erst das anschließende Speichern überträgt die
abgeleitete Geometrie; die Originaldatei wird nicht hochgeladen. Die Grenzen
sind 1 MiB, 50.000 Gruppencode-Wert-Paare und 2.000 Wandsegmente. Null-Längen,
Segmente unter 1 cm, Koordinaten außerhalb ±100.000 und exakt doppelte Kanten
(auch in Gegenrichtung) werden abgelehnt. PDF und Rasterbilder werden derzeit
nicht verarbeitet; dieser Teilumfang ersetzt keine vollständige CAD- oder
PDF-Importpipeline.

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Sentry tracing and conversations

Authentication callback parameters and invitation/calendar-feed tokens are
redacted by the shared SDK hooks, including streamed spans and breadcrumbs.
Configure the hosting platform's access-log redaction separately before using
real invitation or calendar-feed links; SDK hooks cannot sanitize hosting logs.

Sentry targets the existing `benjamin-9p/raumplanung-saas` project. The public
DSN and shared collection options live in `sentry.common.ts`. Browser, Node.js,
and Edge SDKs initialize separately through the Next.js instrumentation files.
Tracing samples 100% in development and 10% otherwise. A dropped root trace
also drops its AI spans; adjust production sampling to your traffic and budget.
Source-map uploads are disabled; no authentication token is needed to run or build.

The installed Sentry 11 SDK automatically instruments supported server-side AI
SDKs. Do not add a second AI exporter or duplicate integrations. This starter has
no AI SDK or chat handler yet, so it does not produce real agent conversations.

When adding a handler that makes AI calls, set the conversation ID **before**
those calls, on every request:

```typescript
import * as Sentry from "@sentry/nextjs";

// Use the chat's existing, validated opaque ID, not a new ID for each message.
Sentry.setConversationId(chat.id);
// Make the supported AI SDK call here, in the same request isolation scope.
```

Reuse the ID across all turns, even across separate traces. Use a short UUID or
alphanumeric ID with dashes/underscores, never an email or URL. Do not set a
global conversation ID during SDK initialization, which could group unrelated
users together.

AI inputs and outputs are enabled for **non-sensitive content only**. This
includes system instructions, tool arguments, and tool results, not just chat
messages. Before adding AI calls, ensure those values contain no credentials,
confidential source, or personal data; redact at the application boundary.
Sentry's default server scrubbers are not a substitute for that policy. To
disable content collection, set `dataCollection.genAI.inputs` and `outputs` to
`false` in `sentry.common.ts`; metadata such as tokens and timing remains, but
conversation transcripts and generated titles will be unavailable.
Automatic user info, HTTP bodies, headers, cookies, URL query values, source
context lines, and stack-frame variable collection are disabled.

Verify with a non-sensitive test conversation once a handler exists: send two
turns with the same chat ID, then check **Explore > Agents > Conversations** in
Sentry for one conversation containing both turns. Supported integrations supply
message and token attributes. Manual spans must use the
[GenAI conventions](https://docs.sentry.io/platforms/javascript/guides/nextjs/agent-tracing/manual-instrumentation/)
and OTEL-shaped user messages for titles.

- [Next.js Agent Tracing](https://docs.sentry.io/platforms/javascript/guides/nextjs/agent-tracing/)
- [Conversations](https://docs.sentry.io/product/agents/conversations/)
- [AI data privacy](https://docs.sentry.io/product/agents/privacy/)

### GitHub Copilot plugin

The official [Sentry Copilot plugin](https://github.com/getsentry/plugin-copilot)
provides debugging skills and the hosted Sentry MCP server. Install it for your
own account:

```bash
copilot plugin marketplace add getsentry/plugin-copilot
copilot plugin install sentry@sentry-copilot-marketplace
copilot plugin list
```

VS Code discovers plugins installed through Copilot CLI; this workspace enables
`chat.plugins.enabled`. Restart Copilot/VS Code to load the plugin and approve
Sentry's OAuth sign-in when prompted. Then ask Copilot to find recent issues in
`benjamin-9p/raumplanung-saas`. No token belongs in the repository.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
