"use client";

import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import type { WorkspaceData } from "@/lib/workspace/types";
import { BookingSearch, MyBookings } from "./booking";
import { WorkspaceCalendar } from "./calendar";
import { Dashboard, Reports } from "./dashboard";
import { Blackouts, Help, Members, Notifications, OfficeAdmin, Rules, Settings, SystemStatus } from "./admin";

const headings: Record<string, [string, string]> = {
  dashboard: ["Übersicht", "Dein Überblick über Arbeitsplätze, Räume und deinen nächsten Bürotag."],
  buchen: ["Platz buchen", "Der richtige Arbeitsplatz für deinen Tag im Büro."],
  "meine-buchungen": ["Meine Buchungen", "Plane voraus, ändere deinen Zeitraum oder checke vor Ort ein."],
  kalender: ["Kalender", "Buchungen und Sperrzeiten in einem gemeinsamen Kalender."],
  mitarbeiter: ["Mitarbeiter & Teams", "Menschen, Zuständigkeiten und Rollen in deinem Arbeitsbereich."],
  berichte: ["Berichte & Analysen", "Nachvollziehbare Auswertungen aus tatsächlich gespeicherten Buchungen."],
  "buero-verwalten": ["Büro verwalten", "Standorte, Stockwerke, Plätze und Zonen an einem Ort."],
  einstellungen: ["Einstellungen", "Konto, Buchungsregeln und Integrationen."],
  regeln: ["Buchungsregeln", "Verbindliche Leitplanken für einen fair genutzten Arbeitsbereich."],
  sperrzeiten: ["Sperrzeiten", "Wartungszeiten und Schließtage verlässlich planen."],
  benachrichtigungen: ["Benachrichtigungen", "Aktuelle Informationen für dich und deine Buchungen."],
  hilfe: ["Hilfe & Support", "Antworten auf häufige Fragen rund um deinen Arbeitsbereich."],
  systemstatus: ["Systemstatus", "Transparenter Status ohne erfundene Verfügbarkeitswerte."],
};

export function Workspace({ data, page, now }: { data: WorkspaceData; page: string; now: string }) {
  const router = useRouter();
  const [title, description] = headings[page] || headings.dashboard;
  return <div className="workspace-root space-y-6"><PageHeader title={title} description={description} actions={<Button variant="outline" className="min-h-11 print:hidden" onClick={() => router.refresh()}><RefreshCw size={16} aria-hidden="true" />Aktualisieren</Button>} />
    {page === "dashboard" && <Dashboard data={data} now={now} />}
    {page === "buchen" && <BookingSearch data={data} now={now} />}
    {page === "meine-buchungen" && <MyBookings data={data} now={now} />}
    {page === "kalender" && <WorkspaceCalendar data={data} now={now} />}
    {page === "mitarbeiter" && <Members data={data} />}
    {page === "berichte" && <Reports data={data} now={now} />}
    {page === "buero-verwalten" && <OfficeAdmin data={data} />}
    {page === "einstellungen" && <Settings data={data} now={now} />}
    {page === "regeln" && <Rules data={data} />}
    {page === "sperrzeiten" && <Blackouts data={data} now={now} />}
    {page === "benachrichtigungen" && <Notifications data={data} />}
    {page === "hilfe" && <Help />}
    {page === "systemstatus" && <SystemStatus data={data} now={now} />}
  </div>;
}
