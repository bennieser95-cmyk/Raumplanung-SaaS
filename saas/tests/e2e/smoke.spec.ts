import { expect, test } from "@playwright/test";
import { AUTH_ROUTES, PROTECTED_ROUTES, gotoPage } from "./support/routes";

test.use({ storageState: { cookies: [], origins: [] } });

for (const path of PROTECTED_ROUTES) {
  test(`Gast wird von ${path} zur Anmeldung weitergeleitet`, async ({ page }) => {
    await gotoPage(page, path);
    await expect(page).toHaveURL(/\/anmelden(?:\?[^#]*)?$/);
    await expect(page.getByLabel("E-Mail", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Passwort", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Anmelden", exact: true })).toBeVisible();
  });
}

for (const route of AUTH_ROUTES) {
  test(`${route.path} zeigt das echte deutschsprachige Auth-Formular`, async ({
    page,
  }) => {
    await gotoPage(page, route.path);
    expect(new URL(page.url()).pathname).toBe(route.path);
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByRole("main")).toHaveCount(1);
    for (const field of route.fields) {
      await expect(page.getByLabel(field, { exact: true })).toBeVisible();
      await expect(page.getByLabel(field, { exact: true })).toBeEditable();
    }
    await expect(page.getByRole("button", { name: route.submit, exact: true })).toBeVisible();
  });
}

test("Anmeldung bietet Registrierung und Passwort-Hilfe ohne Auth-Aufruf an", async ({ page }) => {
  await gotoPage(page, "/anmelden");
  await page.locator('a[href="/registrieren"]').click();
  await expect(page).toHaveURL(/\/registrieren$/);
  await gotoPage(page, "/anmelden");
  await page.locator('a[href="/passwort-vergessen"]').click();
  await expect(page).toHaveURL(/\/passwort-vergessen$/);
});
