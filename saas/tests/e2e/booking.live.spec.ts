import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { gotoPage } from "./support/routes";

const liveEnabled = process.env.E2E_LIVE === "1";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Livecheck aktiviert, aber ${name} fehlt. Kein Live-Erfolg nachgewiesen.`);
  return value;
}

async function showBookings(page: Page, filter: "all" | "cancelled") {
  await gotoPage(page, "/meine-buchungen");
  await expect(page).toHaveURL(/\/meine-buchungen$/);
  await page.getByLabel("Buchungen anzeigen", { exact: true }).selectOption(filter);
}

test.describe("Echter Supabase-Buchungsflow @live", () => {
  test.describe.configure({ retries: 0 });
  test.skip(
    !liveEnabled,
    "LIVE NICHT GEPRÜFT: E2E_LIVE=1 und isolierter Entwicklungsmandant mit bestehender Sitzung/Testplatz erforderlich.",
  );

  test("bucht persistent, synchronisiert den Kalender und storniert persistent", async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    expect(
      process.env.E2E_ISOLATED,
      "Live-Mutationen sind nur mit E2E_ISOLATED=1 im ausdrücklich isolierten Entwicklungsmandanten erlaubt.",
    ).toBe("1");
    const state = required("E2E_AUTH_STATE");
    const location = required("E2E_LOCATION_ID");
    const floor = required("E2E_FLOOR_ID");
    const space = required("E2E_SPACE_NAME");
    const start = required("E2E_BOOKING_START");
    const end = required("E2E_BOOKING_END");
    const localDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
    expect(start, "Beginn als lokale Standortzeit YYYY-MM-DDTHH:mm konfigurieren.").toMatch(localDateTime);
    expect(end, "Ende als lokale Standortzeit YYYY-MM-DDTHH:mm konfigurieren.").toMatch(localDateTime);
    expect(end > start, "Buchungsende muss nach Beginn liegen.").toBe(true);
    expect(end.slice(0, 10), "Dieser Test benötigt ein freies Zeitfenster innerhalb eines Tages.").toBe(start.slice(0, 10));

    const context = await browser.newContext({
      baseURL,
      storageState: state,
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
    });
    const page = await context.newPage();
    const title = `E2E-${randomUUID()}`;
    const entry = () => page.getByTestId(/^booking-/).filter({ hasText: title });

    async function findSpace() {
      await gotoPage(page, "/buchen");
      await expect(page).toHaveURL(/\/buchen$/);
      await page.getByLabel("Standort", { exact: true }).selectOption(location);
      await page.getByLabel("Stockwerk", { exact: true }).selectOption(floor);
      await page.getByLabel("Datum", { exact: true }).fill(start.slice(0, 10));
      await page.getByLabel("Von", { exact: true }).fill(start.slice(11));
      await page.getByLabel("Bis", { exact: true }).fill(end.slice(11));
      await page.getByLabel("Platz suchen", { exact: true }).fill(space);
      // Es darf genau einen Treffer geben; niemals einen beliebigen freien Platz buchen.
      await expect(page.getByRole("heading", { name: space, exact: true })).toHaveCount(1);
      return page.getByRole("button", { name: /^Buchen: / });
    }

    try {
      const book = await findSpace();
      await expect(book).toHaveCount(1);
      await expect(book).toBeEnabled();
      await book.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByLabel("Beginn", { exact: true }).fill(start);
      await dialog.getByLabel("Ende", { exact: true }).fill(end);
      await dialog.getByLabel("Titel (optional)", { exact: true }).fill(title);
      await dialog.getByRole("button", { name: "Verbindlich buchen", exact: true }).click();
      await expect(dialog).not.toBeVisible();

      await showBookings(page, "all");
      await expect(entry()).toHaveCount(1);
      await expect(entry().getByRole("heading", { name: space, exact: true })).toBeVisible();
      await expect(entry().getByText("Bestätigt", { exact: true })).toBeVisible();
      const bookingId = await entry().getAttribute("data-testid");
      expect(bookingId).toMatch(/^booking-[0-9a-f-]+$/i);

      await page.reload();
      await page.getByLabel("Buchungen anzeigen", { exact: true }).selectOption("all");
      await expect(entry()).toHaveAttribute("data-testid", bookingId!);
      await expect(entry().getByText("Bestätigt", { exact: true })).toBeVisible();
      await expect(await findSpace()).toBeDisabled();

      await gotoPage(page, "/kalender");
      await expect(page).toHaveURL(/\/kalender$/);
      await page.getByLabel("Kalenderstandort", { exact: true }).selectOption(location);
      await page.getByLabel("Kalenderdatum", { exact: true }).fill(start.slice(0, 10));
      const event = page.getByTestId(`calendar-${bookingId}`);
      await expect(event).toContainText(title);
      await expect(event).toContainText(space);

      await showBookings(page, "all");
      page.once("dialog", confirmation => confirmation.accept());
      await entry().getByRole("button", { name: /^Stornieren: / }).click();
      await page.getByLabel("Buchungen anzeigen", { exact: true }).selectOption("cancelled");
      await expect(entry().getByText("Storniert", { exact: true })).toBeVisible();
      await page.reload();
      await page.getByLabel("Buchungen anzeigen", { exact: true }).selectOption("cancelled");
      await expect(entry()).toHaveAttribute("data-testid", bookingId!);
      await expect(entry().getByText("Storniert", { exact: true })).toBeVisible();
      await expect(await findSpace()).toBeEnabled();
      await gotoPage(page, "/kalender");
      await page.getByLabel("Kalenderstandort", { exact: true }).selectOption(location);
      await page.getByLabel("Kalenderdatum", { exact: true }).fill(start.slice(0, 10));
      await expect(page.getByTestId(`calendar-${bookingId}`)).toHaveCount(0);
    } finally {
      try {
        // Auch bei einer fehlgeschlagenen Zwischenprüfung nur die eigene Testbuchung aufräumen.
        await showBookings(page, "all");
        const cancel = entry().getByRole("button", { name: /^Stornieren: / });
        if (await cancel.count()) {
          page.once("dialog", confirmation => confirmation.accept());
          await cancel.click();
          await expect(entry().getByText("Storniert", { exact: true })).toBeVisible();
        }
      } finally {
        await context.close();
      }
    }
  });
});
