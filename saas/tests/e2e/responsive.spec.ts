import { expect, test } from "@playwright/test";
import { AUTH_ROUTES, gotoPage } from "./support/routes";

// Läuft in jedem Playwright-Projekt, also für Desktop (1280), Tablet (768) und Mobil (360).
for (const { path, fields, submit } of AUTH_ROUTES) {
  test(`${path} scrollt nicht horizontal`, async ({ page }) => {
    await gotoPage(page, path);
    await expect(page.getByRole("main")).toBeVisible();

    for (const field of fields) {
      const input = page.getByLabel(field, { exact: true });
      await input.scrollIntoViewIfNeeded();
      await expect(input).toBeInViewport();
      await input.focus();
      await expect(input).toBeFocused();
    }
    const button = page.getByRole("button", { name: submit, exact: true });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport();

    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    expect(scrollWidth, `scrollWidth bei Viewport-Breite ${innerWidth}px`).toBeLessThanOrEqual(
      innerWidth,
    );
  });
}
