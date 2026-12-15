import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, E2E_PORT, SERVER_ENV } from "./tests/e2e/env";

/**
 * E2E gegen einen eigenen Next-Server (Port 3100) mit eigener Datenbank `tourenbuch_e2e`.
 * Voraussetzung: Postgres/PostGIS und Mailpit laufen (`npm run docker:up`, siehe README).
 * Lokal: `next dev`; mit E2E_BUILD=1 (CI): `next build` + `next start`.
 */
const useBuild = process.env.E2E_BUILD === "1";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // Die Specs bauen aufeinander auf (gemeinsame DB, Auth-State aus dem Setup) -> ein Worker, feste Reihenfolge.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      testIgnore: /auth\.setup\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: useBuild ? `npx next build && npx next start -p ${E2E_PORT}` : `npx next dev -p ${E2E_PORT}`,
    url: `${BASE_URL}/offline`,
    // Standard: nie einen fremden Server wiederverwenden (andere Datenbank). E2E_REUSE_SERVER=1 nur fuer einen selbst gestarteten E2E-Server.
    reuseExistingServer: process.env.E2E_REUSE_SERVER === "1",
    timeout: useBuild ? 600_000 : 180_000,
    env: SERVER_ENV,
    stdout: process.env.E2E_DEBUG ? "pipe" : "ignore",
    stderr: "pipe",
  },
});
