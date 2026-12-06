# E2E: echter Supabase-Prototyp

## Aktueller Nachweis

- Nachprüfung am 28.11.2026: C: hatte 49,68 GB freien Speicher (später 49,59 GB); kein erneuter Speicherabbruch. Discovery fand 78 nicht schreibende Tests, gezieltes ESLint bestand. Eigener Devserver auf `127.0.0.1:3107` antwortete HTTP 200; kein Datenbankdienst gestartet. Für diesen Lauf wurden Supabase-/DB-Ziele ausschließlich per Prozessumgebung auf Loopback/Testwerte gesetzt und externe HTTP-/Fetch-Aufrufe serverseitig sowie externe Browserverbindungen blockiert. Die bestehende `.env.local` blieb unverändert; ihre Supabase-URL ist nicht lokal. Kein Livecheck, Login, Formularabsenden oder Kontoanlage.
- **Bestanden am 28.11.:** alle vier Desktop-axe-Prüfungen (keine WCAG-2.1-A/AA-Verstöße); alle zwölf Responsive-Prüfungen bei 1280/768/360 px (Felder fokussierbar, Submit erreichbar, kein horizontaler Overflow); alle acht Formular-Smokes auf Tablet/Mobil. Desktop-Gast-Redirects für `/dashboard`, `/buchen`, `/meine-buchungen`, `/kalender`, `/grundriss`, `/editor`, `/mitarbeiter` und `/berichte` bestanden; `/buero-verwalten` bestand im gezielten Wiederholungslauf.
- **Nicht grün am 28.11.:** erster Desktoplauf 3 bestanden / 1 Timeout beim kalten Laden von `/passwort-zuruecksetzen`; anschließender 78-Test-Versuch 16 bestanden / 2 fehlgeschlagene Redirect-Warteprüfungen / 60 nicht ausgeführt. Wiederholung startete mit zwei axe-Ausführungs-Timeouts. Gezielt mit 90 s Testbudget und 30 s Assertion-Budget: Desktop 1 bestanden / 1 Timeout (`/`); Tablet/Mobil 16 bestanden / 2 Fehler beim Link-Smoke (Tablet: Registrierung nach Klick nicht binnen 30 s erreicht; Mobil: Passwort-Hilfe-Klick überschritt das Testbudget). Diese Link-/Root-Befunde bleiben offen; ohne stabile Laufzeiten ist ihre Produktursache nicht belegt. Keine Auth-Dateien geändert.
- Laufzeitgrenze am 28.11.: nur etwa 1,30 GB freier RAM von 15,35 GB gemessen; einzelne einfache Browsertests dauerten 40–90 s. Next-Dev meldete weiterhin `instant`-/`NEXT_REDIRECT`-Validierungsfehler für die Gastansicht von `/grundriss` und `/editor`, obwohl deren Redirect-Smokes bestanden. Keine spekulativen Produktfixes, keine vollständige grüne E2E-Abnahme. Eigener Server beendet; eigene Isolations-Hilfsdateien und Browserartefakte entfernt. Fremde Prozesse und gemeinsame Next-Caches nicht bereinigt.
- Implementiert: Gast-Redirects der App-Routen auf `/anmelden`; tatsächliche Formularfelder der vier Auth-Seiten; Registrierungs-/Passwort-Hilfe-Links; axe WCAG 2.1 A/AA; Bedienbarkeit/Overflow bei 360, 768 und 1280 px.
- Statische Prüfung: Playwright-Testdiscovery und gezieltes ESLint. Diese Prüfungen allein sind **keine bestandene Browser- oder Live-Prüfung**.
- Browserlauf nach Main-Freigabe am 27.11.2026: 78 Auth-/Gast-Tests mit einem Worker gestartet, vorhandenes Chromium, verwalteter Devserver; `/anmelden` antwortete HTTP 200. Die vier Desktop-axe-Tests meldeten Fehler. Dann **Speicherabbruch** bei 0,926 GiB auf C:; für die übrigen 74 Tests liegt kein vollständiges Ergebnis vor. Keine grüne E2E-Abnahme. Fehlerdetails wurden vor dem erzwungenen Stopp nicht mehr ausgegeben; axe-Verstöße sind daher noch nicht diagnostiziert.
- Nach dem Lauf am 27.11. meldete der Backend-Agent eine ergänzte `<main>`-Landmark im Auth-Layout als möglichen Fix. Damals **nicht nachgetestet**; die vier Desktop-axe-Prüfungen bestanden bei der Nachprüfung am 28.11., ohne das historische unvollständige Laufergebnis zu ersetzen.
- Der erste Versuch mit direkt über Bun gestartetem Playwright hing vor den Testergebnissen; der zweite Versuch nutzte Node. Beide eigenen Prozessfamilien wurden beendet; Port 3000 war anschließend frei. Next-Dev meldete außerdem einen Fehler bei der `instant`-Validierung von `/dashboard` durch `NEXT_REDIRECT` aus der Sitzungsprüfung.
- Weiterhin **nicht ausgeführt**: QA-Build, Anmeldung an Supabase, explizite DB-/Cloud-Aufrufe, Registrierung, Passwort-E-Mail/-Änderung und persistenter Buchungsflow. Keine Zugangsdaten gelesen oder angelegt. Vor einem erneuten Lauf muss ausreichend Speicher verfügbar sein; unter 1 GiB nicht starten.
- Ohne `E2E_LIVE=1` meldet der Desktop-Livecheck ausdrücklich **skipped / LIVE NICHT GEPRÜFT**. Grün gewertete Auth-Smokes belegen weder Datenbankverbindung noch Buchung, Mandantentrennung oder produktive Einsatzbereitschaft.

## Kleine, explizite Ausführung

Aus `saas` (PowerShell), nur vorhandene Dependencies/Browser verwenden:

```powershell
node node_modules\@playwright\test\cli.js test --list
bun node_modules\eslint\bin\eslint.js playwright.config.ts tests\e2e
```

Nach Integrationsfreigabe gegen einen bereits laufenden App-Server:

```powershell
$env:E2E_BASE_URL = "http://localhost:3000"
node node_modules\@playwright\test\cli.js test --project=desktop-chromium --grep-invert "@live" --workers=1 --max-failures=1
# Anschließend Auth-Smokes/a11y/responsive in allen drei Viewports:
node node_modules\@playwright\test\cli.js test --grep-invert "@live" --workers=1
```

Standardmäßig startet Playwright **keinen** Server/Build. Nur nach Freigabe mit `E2E_START_SERVER=1` wird der vorhandene `webServer`-Befehl aktiviert (lokal Devserver, bei CI Build/Start). Fehlender Server/Browser bedeutet Fehler, keinen automatischen Skip/Download. Ein Worker; keine HTML-Reports, Screenshots, Videos oder Traces (auch zum Schutz von Sitzungsdaten). Fehlerausgaben dennoch nicht öffentlich teilen.

## Isolierter Livecheck: Voraussetzungen

Nur nach ausdrücklicher Freigabe für einen **isolierten Entwicklungsmandanten**, niemals für Produktivdaten. Keine Konten/Organisationen/Plätze werden durch diese Tests eingerichtet.

Von einer berechtigten Person vorab konfigurieren, keine Werte ins Repository eintragen:

| Laufzeitvariable | Voraussetzung |
|---|---|
| `E2E_LIVE=1` | Explizite Aktivierung des schreibenden Livechecks |
| `E2E_ISOLATED=1` | Bestätigung: App nutzt nur die freigegebene isolierte Entwicklungsdatenbank |
| `E2E_AUTH_STATE` | Pfad zu einem bereits vorhandenen, gültigen Playwright-Storage-State eines bestätigten Testnutzers mit Mitgliedschaft; vertraulich behandeln, niemals committen |
| `E2E_LOCATION_ID` | Vorhandener isolierter Standort |
| `E2E_FLOOR_ID` | Vorhandenes Stockwerk dieses Standorts |
| `E2E_SPACE_NAME` | Eindeutig suchbarer, aktiver, freier Testplatz auf diesem Stockwerk |
| `E2E_BOOKING_START` | Freier zukünftiger Beginn in Standort-Lokalzeit, Format `YYYY-MM-DDTHH:mm` |
| `E2E_BOOKING_END` | Späteres Ende am selben Tag, im zulässigen Buchungsfenster |

Die Testdatei lädt keine `.env`-Dateien. Testkonto, Supabase-Appkonfiguration, Auth-State und Fixture-IDs werden hier weder erzeugt noch geprüft/eingesehen.

Bei gesetztem `E2E_LIVE=1` führen fehlende Konfiguration, ungültige Sitzung, fehlende Fixtures, Verbindungsfehler und Speicherfehler zu **Fehlern**, nicht zu einem Skip oder Fallback:

```powershell
# Erst ausführen, wenn alle obigen Variablen sicher bereitgestellt wurden:
node node_modules\@playwright\test\cli.js test --project=desktop-chromium --grep "@live" --workers=1
```

Nachweis im Livecheck: UI-Buchung mit eindeutigem Testtitel → stabile Buchungs-ID und Status „Bestätigt“ nach vollständigem Reload → derselbe Platz/Zeitraum nicht erneut buchbar → Kalendereintrag mit derselben Buchungs-ID und Titel → bestätigtes Storno → dieselbe ID mit „Storniert“ nach Reload → Platz wieder buchbar und Kalendereintrag entfernt. Keine HTTP-Mocks, kein lokaler Demozustand und kein reiner Überschriftentest.

Aufräumen erfolgt ausschließlich per UI für den eindeutigen eigenen Testtitel, auch nach Zwischenfehlern. Stornierte Zeilen/Audit-Einträge verbleiben absichtlich als echte Historie. Bei abgebrochenem Prozess oder unerreichbarem Backend muss eine berechtigte Person ausstehende `E2E-…`-Buchungen im isolierten Mandanten kontrollieren und gegebenenfalls stornieren.

## Weiterhin offen

Mehrbenutzer-Konflikte, mandanten-/rollenübergreifende Zugriffe, tatsächliche Registrierung/E-Mail-Recovery, Kalender-/Grundriss-Synchronisierung über mehrere Sitzungen, Editor-Persistenz, Uploads und WebGL-Rendering sind damit **nicht verifiziert**. Insbesondere gibt es keine Behauptung eines vollständigen End-to-End-Abnahmetests aller Anforderungen.
