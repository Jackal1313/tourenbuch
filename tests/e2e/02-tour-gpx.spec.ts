import { expect, test } from "./fixtures";

test("Tour mit GPX anlegen: Vorschau, Gipfelvorschlag, Speichern, Detail mit Karte", async ({ adminPage: page }) => {
  await page.goto("/tours/new");
  await page.locator("#track").setInputFiles("tests/fixtures/gpx/zugspitze-summit.gpx");
  await expect(page.getByText(/Track gelesen \(\d+ Punkte/)).toBeVisible({ timeout: 30_000 });

  // Werte aus der Datei
  await expect(page.getByLabel("Titel")).toHaveValue("Zugspitze Gipfeltour");
  await expect(page.getByLabel("Datum", { exact: true })).toHaveValue("12.07.2026");
  await expect(page.getByLabel("Strecke (km)")).not.toHaveValue("");
  await expect(page.getByLabel("Aufstieg (m)")).not.toHaveValue("");

  // Datumsfelder im Format TT.MM.JJJJ: ungueltige Eingabe wird markiert, gueltige uebernommen
  const date = page.getByLabel("Datum", { exact: true });
  await date.fill("31.02.2026");
  await expect(date).toHaveAttribute("aria-invalid", "true");
  await date.fill("12.07.2026");
  await expect(date).not.toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Enddatum (Mehrtagestour)").fill("13.07.2026");

  await page.getByLabel("Status").selectOption({ label: "Gemacht" });
  await page.getByLabel("Tourtyp").selectOption({ label: "Bergwandern" });

  // Gipfelvorschlag aus dem Track
  await expect(page.getByText("Gipfel am Track gefunden")).toBeVisible();
  await page.getByRole("button", { name: /Zugspitze \(2962 m\)/ }).click();
  await expect(page.getByRole("button", { name: "Zugspitze entfernen" })).toBeVisible();

  await page.getByRole("button", { name: "Tour speichern" }).click();
  await expect(page).toHaveURL(/\/tours\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  // Detail: Titel, Datum, Gipfel, Kennzahlen, Karte
  await expect(page.getByRole("heading", { level: 1, name: "Zugspitze Gipfeltour" })).toBeVisible();
  await expect(page.getByText("12.07.2026 – 13.07.2026")).toBeVisible();
  await expect(page.getByText("Gipfel, Routen und Schwierigkeit")).toBeVisible();
  await expect(page.getByText("Zugspitze", { exact: true })).toBeVisible();
  await expect(page.getByText("Strecke", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "GPX herunterladen" })).toBeVisible();
  await expect(page.locator(".maplibregl-map").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".maplibregl-canvas").first()).toBeVisible();

  // Taucht in der Liste auf
  await page.goto("/tours");
  await expect(page.getByText("Zugspitze Gipfeltour").first()).toBeVisible();
});
