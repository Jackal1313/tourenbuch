import { expect, test } from "./fixtures";

test("Hüttenbesuch im Katalog eintragen", async ({ adminPage: page }) => {
  await page.goto("/huts");
  await page.getByLabel("Hütte suchen").fill("Hütte");
  await page.getByLabel("Hütte suchen").press("Enter");
  const first = page.locator('ul a[href^="/huts/"]').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await first.click();
  await expect(page).toHaveURL(/\/huts\/[^/]+$/);
  const hutName = (await page.getByRole("heading", { level: 1 }).innerText()).trim();

  await expect(page.getByText("Noch kein Besuch eingetragen.")).toBeVisible();
  await page.getByRole("button", { name: "Besuch eintragen" }).click();
  const dialog = page.getByRole("dialog");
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
