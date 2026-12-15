import { expect, test, toast } from "./fixtures";

test.describe("Einstellungen", () => {
  test("Desktop: kein Navbar-Eintrag, aber im Personenmenü; Admin ebenfalls nur dort", async ({ adminPage: page }) => {
    await page.goto("/tours");
    const nav = page.getByRole("navigation", { name: "Hauptnavigation" }).first();
    await expect(nav.getByRole("link", { name: "Touren" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Auswertung" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Tour hinzufügen" })).toHaveAttribute("href", "/tours/add");
    await expect(nav.getByRole("link", { name: "Einstellungen" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: /Admin|Einladungen/ })).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("link", { name: /Admin/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Benutzermenü" }).click();
    await expect(page.getByRole("menuitem", { name: /Einladungen/ })).toBeVisible();
    await page.getByRole("menuitem", { name: "Einstellungen" }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { level: 1, name: "Einstellungen" })).toBeVisible();
  });

  test("Profil: Anzeigename ändern und zurücksetzen", async ({ adminPage: page }) => {
    await page.goto("/settings");
    const input = page.getByLabel("Anzeigename");
    await input.fill("Axel E2E");
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(toast(page, "Anzeigename gespeichert.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Anzeigename")).toHaveValue("Axel E2E");
    await page.getByRole("button", { name: "Benutzermenü" }).click();
    await expect(page.getByRole("menu").getByText("Axel E2E")).toBeVisible();
    await page.keyboard.press("Escape");

    // zurueck: leer = Name aus dem Konto (andere Specs erwarten "Axel Admin")
    await page.getByLabel("Anzeigename").fill("");
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(toast(page, "Anzeigename gespeichert.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Anzeigename")).toHaveValue("");
  });

  test("Bereiche: Strava, Freigabe-Links, Daten, Konto, Darstellung; Importer-Status nur für Admins", async ({ adminPage, beaPage }) => {
    await adminPage.goto("/settings");
    for (const name of ["Profil", "Strava", "Freigabe-Links", "Darstellung", "Daten", "Konto"]) {
      await expect(adminPage.getByRole("heading", { name })).toBeVisible();
    }
    await expect(adminPage.getByText("Keine aktiven Links.")).toBeVisible();
    await expect(adminPage.getByRole("link", { name: "CSV" })).toHaveAttribute("href", "/api/export/tours.csv");
    await expect(adminPage.getByRole("link", { name: "GPX (ZIP)" })).toBeVisible();
    await expect(adminPage.getByText("e2e-admin@example.test")).toBeVisible();
    await expect(adminPage.getByRole("button", { name: "Abmelden" })).toBeVisible();
    await expect(adminPage.getByRole("heading", { name: "Importer-Status" })).toBeVisible();
    await expect(adminPage.getByRole("columnheader", { name: "Quote" })).toBeVisible();

    await beaPage.goto("/settings");
    await expect(beaPage.getByRole("heading", { name: "Konto" })).toBeVisible();
    await expect(beaPage.getByRole("heading", { name: "Importer-Status" })).toHaveCount(0);
  });

  test("Darstellung: Dunkel/Hell wählen", async ({ adminPage: page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/settings");
    const html = page.locator("html");
    await page.getByRole("button", { name: "Dunkel", exact: true }).click();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(page.getByRole("button", { name: "Dunkel", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Hell", exact: true }).click();
    await expect(html).not.toHaveClass(/\bdark\b/);
  });
});
