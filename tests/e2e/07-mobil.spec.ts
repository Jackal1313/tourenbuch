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
    await expect(page.getByRole("navigation", { name: "Bereich" }).getByRole("link", { name: /Ideen/ })).toBeVisible();

    // Bottom-Bar: Touren, Karte, hervorgehobenes Plus in der Mitte, Huetten, Mehr
    await expect(nav.getByRole("link", { name: "Karte" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Tour hinzufügen" })).toHaveAttribute("href", "/tours/add");
    const [mapBox, plusBox, hutBox] = [
      await nav.getByRole("link", { name: "Karte" }).boundingBox(),
      await nav.getByRole("link", { name: "Tour hinzufügen" }).boundingBox(),
      await nav.getByRole("link", { name: "Hütten" }).boundingBox(),
    ];
    expect(mapBox!.x).toBeLessThan(plusBox!.x);
    expect(plusBox!.x).toBeLessThan(hutBox!.x);

    // Navigation: Huetten, dann "Mehr"-Menue mit Einstellungen
    await nav.getByRole("link", { name: "Hütten" }).click();
    await expect(page).toHaveURL(/\/huts/);
    await nav.getByRole("button", { name: "Mehr" }).click();
    for (const name of ["Listen", "Auswertung", "Strava", "Einstellungen", "Einladungen"]) {
      await expect(page.getByRole("menuitem", { name })).toBeVisible();
    }
    await page.getByRole("menuitem", { name: "Einstellungen" }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { level: 1, name: "Einstellungen" })).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
    await nav.getByRole("link", { name: "Touren" }).click();
    await expect(page).toHaveURL(/\/tours/);

    // Tourformular (Von-Hand-Weg): bedienbar, Speichern-Leiste sichtbar und nicht von der Navigation verdeckt
    await page.goto("/tours/new");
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
