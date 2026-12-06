import { defineConfig, devices } from "@playwright/test";

const PORT = 3000;
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
const isCI = Boolean(process.env.CI);
const startServer = process.env.E2E_START_SERVER === "1";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results",
  preserveOutput: "never",
  use: {
    baseURL,
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    // Auth-Cookies, Passwörter und Nutzerdaten gehören nicht in Test-Artefakte.
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "tablet-chromium",
      testIgnore: "**/booking.live.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 768, height: 1024 },
        hasTouch: true,
      },
    },
    {
      name: "mobile-chromium",
      testIgnore: "**/booking.live.spec.ts",
      use: { ...devices["Pixel 5"], viewport: { width: 360, height: 740 } },
    },
  ],
  webServer: startServer
    ? {
        // Nur nach expliziter Freigabe; standardmäßig muss der Server bereits laufen.
        command: isCI ? "bun run build && bun run start" : "bun run dev",
        url: baseURL,
        reuseExistingServer: !isCI,
        timeout: 300_000,
        stdout: "ignore",
        stderr: "pipe",
      }
    : undefined,
});
