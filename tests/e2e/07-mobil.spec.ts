import { devices } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ADMIN_STATE } from "./env";

test.describe("Mobil 375x812", () => {
  test.use({ viewport: { width: 375, height: 812 }, storageState: ADMIN_STATE, hasTouch: true, userAgent: devices["Pixel 5"].userAgent });

  test("Navigation, Tourenliste und Tourformular", async ({ page }) => {
    // Das Next-Dev-Badge (nextjs-portal) liegt mobil ueber der unteren Navigation und faengt Klicks ab; nur im Dev-Modus vorhanden.
    await page.addInitScript(() => {
      const hide = () => document.head.insertAdjacentHTML("beforeend", "<style>nextjs-portal{display:none!important}</style>");
      if (document.head) hide();
      else document.addEventListener("DOMContentLoaded", hide);
    });
    await page.goto("/tours");
    const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link", { name: "Touren" })).toHaveAttribute("aria-current", "page");

    // Kein horizontales Scrollen
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(1);

    // Tourenliste
    await expect(page.getByRole("heading", { level: 1, name: "Touren" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Neue Tour" })).toBeVisible();

    // Navigation: Huetten, dann "Mehr"-Menue
    await nav.getByRole("link", { name: "Hütten" }).click();
    await expect(page).toHaveURL(/\/huts/);
    await nav.getByRole("button", { name: "Mehr" }).click();
    await expect(page.getByRole("menuitem", { name: "Statistik" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Einladungen" })).toBeVisible();
    await page.keyboard.press("Escape");
    await nav.getByRole("link", { name: "Touren" }).click();
    await expect(page).toHaveURL(/\/tours$/);

    // Tourformular: erreichbar, bedienbar, Speichern-Leiste sichtbar und nicht von der Navigation verdeckt
    await page.getByRole("link", { name: "Neue Tour" }).click();
    await expect(page).toHaveURL(/\/tours\/new/);
    await page.getByLabel("Titel").fill("Mobile Tour E2E");
    await page.getByLabel("Datum", { exact: true }).fill("01.09.2026");
    expect(await overflow()).toBeLessThanOrEqual(1);
    const save = page.getByRole("button", { name: "Tour speichern" });
    await expect(save).toBeInViewport();
    const [saveBox, navBox] = [await save.boundingBox(), await nav.boundingBox()];
    expect(saveBox!.y + saveBox!.height).toBeLessThanOrEqual(navBox!.y + 1);
    await save.click();
    await expect(page).toHaveURL(/\/tours\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Mobile Tour E2E" })).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
  });
});
