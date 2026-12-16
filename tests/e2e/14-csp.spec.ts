import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Sammelt CSP-Verstoesse (securitypolicyviolation-Event und Konsolenmeldungen) einer Seite. */
async function watchCsp(ctx: BrowserContext, page: Page): Promise<string[]> {
  const found: string[] = [];
  await ctx.exposeBinding("__cspViolation", (_src, msg: string) => void found.push(msg));
  await ctx.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __cspViolation: (m: string) => void }).__cspViolation(
        `${e.violatedDirective} blocked ${e.blockedURI} (${e.sourceFile}:${e.lineNumber})`,
      );
    });
  });
  page.on("console", (m) => {
    if (/content security policy|encountered a script tag/i.test(m.text())) found.push(`console: ${m.text()}`);
  });
  return found;
}

test.describe("CSP erzwungen", () => {
  test("Header ist Content-Security-Policy (nicht Report-Only)", async ({ request }) => {
    const res = await request.get("/login");
    expect(res.headers()["content-security-policy"]).toContain("default-src 'self'");
    expect(res.headers()["content-security-policy-report-only"]).toBeUndefined();
  });

  test("Login-Seite ohne Verstoesse", async ({ browser }) => {
    const ctx = await browser.newContext({ locale: "de-DE" });
    const page = await ctx.newPage();
    const found = await watchCsp(ctx, page);
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Anmeldelink senden" })).toBeVisible();
    await page.waitForTimeout(500);
    expect(found).toEqual([]);
    await ctx.close();
  });

  test("Angemeldete Seiten, Karte, Huetten, Erfassen, Einstellungen, oeffentliche Ansicht ohne Verstoesse", async ({ browser }) => {
    test.setTimeout(180_000);
    const ctx = await browser.newContext({ storageState: (await import("./env")).ADMIN_STATE, locale: "de-DE", timezoneId: "Europe/Berlin" });
    const page = await ctx.newPage();
    const found = await watchCsp(ctx, page);

    await page.goto("/tours");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();

    // Tour mit Track anlegen -> Detail mit MapLibre-Karte (Worker/blob:, Kacheln)
    await page.goto("/tours/new");
    await page.locator("#track").setInputFiles("tests/fixtures/gpx/zugspitze-summit.gpx");
    await expect(page.getByText(/Track gelesen \(\d+ Punkte/)).toBeVisible({ timeout: 30_000 });
    await page.getByLabel("Titel").fill("CSP Karte E2E");
    await page.getByLabel("Status").selectOption({ label: "Gemacht" });
    await page.getByRole("button", { name: "Tour speichern" }).click();
    await expect(page).toHaveURL(/\/tours\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await expect(page.locator(".maplibregl-map").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".maplibregl-canvas").first()).toBeVisible();
    await page.waitForTimeout(2000);

    // Geheimen Link erzeugen und oeffentliche Ansicht (ohne Login) pruefen
    await page.getByRole("button", { name: "Teilen" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Link erstellen" }).click();
    const url = await dialog.getByTestId("created-link-url").inputValue();
    await page.keyboard.press("Escape");

    for (const path of ["/huts", "/tours/add", "/settings", "/map", "/stats", "/lists"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(500);
    }

    const anon = await browser.newContext({ locale: "de-DE" });
    const anonPage = await anon.newPage();
    const anonFound = await watchCsp(anon, anonPage);
    await anonPage.goto(url);
    await expect(anonPage.locator(".maplibregl-map").first()).toBeVisible({ timeout: 30_000 });
    await anonPage.waitForTimeout(2000);
    await anon.close();

    expect([...found, ...anonFound]).toEqual([]);
    await ctx.close();
  });
});
