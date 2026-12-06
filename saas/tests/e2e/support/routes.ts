import { expect, type Page } from "@playwright/test";

export const PROTECTED_ROUTES = [
  "/",
  "/dashboard",
  "/buchen",
  "/meine-buchungen",
  "/kalender",
  "/grundriss",
  "/editor",
  "/mitarbeiter",
  "/berichte",
  "/buero-verwalten",
  "/einstellungen",
  "/benachrichtigungen",
  "/hilfe",
] as const;

export const AUTH_ROUTES = [
  {
    path: "/anmelden",
    fields: ["E-Mail", "Passwort"],
    submit: "Anmelden",
  },
  {
    path: "/registrieren",
    fields: ["Name", "Firmenname", "E-Mail", "Passwort"],
    submit: "Firma registrieren",
  },
  {
    path: "/passwort-vergessen",
    fields: ["E-Mail"],
    submit: "Link anfordern",
  },
  {
    path: "/passwort-zuruecksetzen",
    fields: ["Neues Passwort"],
    submit: "Passwort speichern",
  },
] as const;

export async function gotoPage(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: "load" });
  if (!response) {
    throw new Error(`Keine HTTP-Antwort für ${path}`);
  }
  expect(response.status(), `HTTP-Status für ${path}`).toBeLessThan(400);
  return response;
}
