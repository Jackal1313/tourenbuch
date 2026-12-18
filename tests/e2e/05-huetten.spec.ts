import { expect, test } from "./fixtures";

test("Hüttenbesuch im Katalog eintragen", async ({ adminPage: page }) => {
  await page.goto("/huts?visited=all");
  await page.getByLabel("Hütte suchen").fill("Hütte");
  await page.getByLabel("Hütte suchen").press("Enter");
  const first = page.locator('ul a[href^="/huts/"]').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await first.click();
  await expect(page).toHaveURL(/\/huts\/[^/]+$/);
  const hutName = (await page.getByRole("heading", { level: 1 }).innerText()).trim();

  await expect(page.getByText("Noch kein Besuch eingetragen.")).toBeVisible();
  const dialog = page.getByRole("dialog");
  // Klick kann vor der Hydration ins Leere gehen (Dialog oeffnet sich dann nie): Klick wiederholen, bis er offen ist.
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.getByRole("button", { name: "Besuch eintragen" }).click();
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await dialog.getByLabel("Datum").fill("15.07.2026");
  await expect(dialog.getByLabel("Saison")).toHaveValue("summer");
  await dialog.getByLabel("Nächte").fill("2");
  await dialog.getByLabel("Notizen (privat)").fill("Super Kaiserschmarrn (E2E)");
  await dialog.getByRole("button", { name: "Speichern" }).click();

  await expect(page.getByText(/Meine Besuche \(1, 2 Nächte\)/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Super Kaiserschmarrn (E2E)")).toBeVisible();

  // Im Katalog als besucht erkennbar
  await page.goto("/huts");
  await page.getByLabel("Hütte suchen").fill(hutName);
  await page.getByLabel("Hütte suchen").press("Enter");
  await expect(page.locator("ul").getByText(/1× · 2 N/).first()).toBeVisible();
});

test("Kommentar für alle, Änderungsvorschlag vom Nutzer, Übernahme durch Admin", async ({ adminPage, beaPage }) => {
  await beaPage.goto("/huts?visited=all");
  await beaPage.getByLabel("Hütte suchen").fill("Hütte");
  await beaPage.getByLabel("Hütte suchen").press("Enter");
  const first = beaPage.locator('ul a[href^="/huts/"]').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await first.click();
  await expect(beaPage).toHaveURL(/\/huts\/[^/]+$/);
  const url = beaPage.url();
  const stamp = Date.now();

  // Kommentar: fuer alle sichtbar
  await beaPage.getByLabel("Kommentar", { exact: true }).fill(`Wasser nur am Brunnen ${stamp}`);
  await beaPage.getByRole("button", { name: "Kommentar senden" }).click();
  await expect(beaPage.getByTestId("hut-comments").getByText(`Wasser nur am Brunnen ${stamp}`)).toBeVisible({ timeout: 30_000 });
  await adminPage.goto(url);
  await expect(adminPage.getByTestId("hut-comments").getByText(`Wasser nur am Brunnen ${stamp}`)).toBeVisible();

  // Vorschlag
  await beaPage.getByLabel("Feld").selectOption({ label: "Betten" });
  await beaPage.getByLabel("Neuer Wert").fill("4321");
  await beaPage.getByRole("button", { name: "Vorschlag senden" }).click();
  await expect(beaPage.getByTestId("own-suggestions").getByText("wartet auf Prüfung").first()).toBeVisible({ timeout: 30_000 });

  // Admin uebernimmt
  await adminPage.goto("/admin/suggestions");
  const row = adminPage.getByTestId("open-suggestions").locator("li", { hasText: "4321" });
  await row.getByRole("button", { name: "Übernehmen" }).click();
  await expect(row).toHaveCount(0, { timeout: 30_000 });
  await beaPage.goto(url);
  await expect(beaPage.getByText("4321 Betten")).toBeVisible();
});
