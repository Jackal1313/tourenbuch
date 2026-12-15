import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";

const GPX = (name: string) => `tests/fixtures/gpx/${name}`;

test("Tour hinzufügen: Standard ist Idee, unterstützte Seiten sichtbar, alter Import leitet um", async ({ adminPage: page }) => {
  await page.goto("/tours/add");
  await expect(page.getByRole("heading", { level: 1, name: "Tour hinzufügen" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Tourenidee" })).toHaveAttribute("aria-current", "page");

  // Reihenfolge: 1. URL (gross), 2. GPX/FIT, 3. Von Hand
  await expect(page.getByLabel("Link zur Tour")).toBeVisible();
  const sites = page.getByTestId("supported-sites");
  for (const label of ["Komoot", "bergtour-online.de", "hoehenrausch.de", "tourentipp.com"]) {
    await expect(sites.getByText(new RegExp(label, "i")).first()).toBeVisible();
  }
  await expect(sites).not.toContainText(/open ?graph/i);
  await expect(sites).toContainText("alpenvereinaktiv");
  await expect(sites).toContainText("GPX");
  await expect(page.getByText("2. GPX/FIT hochladen (auch mehrere)")).toBeVisible();
  await expect(page.getByRole("link", { name: "Von Hand eintragen (Notfall)" })).toHaveAttribute("href", "/tours/new?status=idea");

  // alter Einstieg
  await page.goto("/tours/import");
  await expect(page).toHaveURL(/\/tours\/add$/);
});

test("Von Hand: Idee ohne Datum, Gemacht mit heutigem Datum", async ({ adminPage: page }) => {
  await page.goto("/tours/new?status=idea");
  await expect(page.getByLabel("Status")).toHaveValue("idea");
  await expect(page.getByLabel("Datum", { exact: true })).toHaveValue("");
  await page.goto("/tours/new");
  await expect(page.getByLabel("Status")).toHaveValue("done");
  await expect(page.getByLabel("Datum", { exact: true })).not.toHaveValue("");
});

test("Gemacht: Strava-Karte (nicht verbunden)", async ({ adminPage: page }) => {
  await page.goto("/tours/add?kind=done");
  await expect(page.getByRole("link", { name: "Schon gemacht" })).toHaveAttribute("aria-current", "page");
  const card = page.getByTestId("add-strava-card");
  await expect(card).toContainText("Nicht verbunden");
  await expect(card.getByRole("link", { name: "Mit Strava verbinden" })).toHaveAttribute("href", "/api/strava/connect");
  await expect(page.getByText("2. GPX/FIT hochladen, mehrere gleichzeitig")).toBeVisible();
  await expect(page.getByRole("link", { name: "Von Hand eintragen" })).toHaveAttribute("href", "/tours/new?status=done");
});

test("3 GPX gleichzeitig als gemachte Touren speichern, Dublette und Teilfehler", async ({ adminPage: page }) => {
  await page.goto("/tours/add?kind=done");
  const rows = page.getByTestId("batch-row");

  // zwei Dateien + eine ungueltige Datei in einem Zug
  const file = (name: string) => ({ name, mimeType: "application/gpx+xml", buffer: readFileSync(GPX(name)) });
  await page.locator("#batch-files").setInputFiles([
    file("zugspitze-summit.gpx"),
    file("alpine-climb.gpx"),
    file("no-metadata.gpx"),
    { name: "notiz.txt", mimeType: "text/plain", buffer: Buffer.from("kein Track") },
  ]);
  await expect(rows).toHaveCount(4);
  await expect(rows.filter({ hasText: "notiz.txt" })).toContainText("Nur GPX- oder FIT-Dateien");
  await expect(page.getByLabel("Titel zugspitze-summit.gpx")).toHaveValue("Zugspitze Gipfeltour", { timeout: 30_000 });
  await expect(page.getByLabel("Titel alpine-climb.gpx")).toHaveValue("Alpine climb");
  await expect(page.getByLabel("Titel no-metadata.gpx")).toHaveValue("Bare track");

  // Datum aus der GPX-Zeit vorbelegt; ohne Zeit leer und Pflicht
  await expect(page.getByLabel("Datum zugspitze-summit.gpx")).toHaveValue("12.07.2026");
  await expect(page.getByLabel("Datum alpine-climb.gpx")).toHaveValue("12.05.2026");
  await expect(page.getByLabel("Datum no-metadata.gpx")).toHaveValue("");
  const save = page.getByRole("button", { name: /Alle speichern/ });
  await expect(save).toBeDisabled();
  await expect(rows.filter({ hasText: "no-metadata.gpx" })).toContainText("Datum fehlt");

  // ungueltiges Datum wird markiert
  const bare = page.getByLabel("Datum no-metadata.gpx");
  await bare.fill("31.02.2026");
  await expect(bare).toHaveAttribute("aria-invalid", "true");
  await bare.fill("01.06.2026");
  await expect(save).toBeEnabled();
  await expect(save).toHaveText("Alle speichern (3)");

  // Vorschlaege sind Chips, nichts ist vorgewaehlt; Auswahl per Klick
  const zug = rows.filter({ hasText: "zugspitze-summit.gpx" });
  const chip = zug.getByRole("button", { name: /Zugspitze \(2962 m\)/ });
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");

  // Titel editierbar, Tourtyp waehlbar
  await page.getByLabel("Titel alpine-climb.gpx").fill("E2E Kletterei");
  await page.getByLabel("Tourtyp alpine-climb.gpx").selectOption({ label: "Hochtour" });
  await page.getByLabel("Titel no-metadata.gpx").fill("E2E Flachstueck");

  await save.click();
  await expect(page.getByText("3 Touren gespeichert.")).toBeVisible({ timeout: 60_000 });
  for (const t of ["Zugspitze Gipfeltour", "E2E Kletterei", "E2E Flachstueck"]) {
    await expect(rows.getByRole("link", { name: t })).toBeVisible();
  }
  await expect(rows.filter({ hasText: "notiz.txt" })).toBeVisible();

  // Detail der ersten Tour: Gipfel uebernommen, Original-GPX da
  await rows.getByRole("link", { name: "Zugspitze Gipfeltour" }).click();
  await expect(page).toHaveURL(/\/tours\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "Zugspitze Gipfeltour" })).toBeVisible();
  await expect(page.getByText("Zugspitze", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "GPX herunterladen" })).toBeVisible();

  // Dublettenhinweis: dieselbe Datei erneut
  await page.goto("/tours/add?kind=done");
  await page.locator("#batch-files").setInputFiles(GPX("zugspitze-summit.gpx"));
  const again = page.getByTestId("batch-row").first();
  await expect(again).toContainText("Mögliche Dublette", { timeout: 30_000 });
  await expect(again.getByRole("link", { name: /Zugspitze Gipfeltour/ }).first()).toBeVisible();
  // Zeile abwaehlbar: dann nichts zu speichern
  await again.getByRole("checkbox", { name: /übernehmen/ }).uncheck();
  await expect(page.getByRole("button", { name: /Alle speichern/ })).toBeDisabled();
});

test("Idee per GPX: Datum optional, wird als Idee gespeichert", async ({ adminPage: page }) => {
  await page.goto("/tours/add?kind=idea");
  await page.locator("#batch-files").setInputFiles(GPX("alpine-climb.gpx"));
  const date = page.getByLabel("Datum alpine-climb.gpx");
  await expect(date).toBeVisible({ timeout: 30_000 });
  await expect(date).toHaveValue("");
  await page.getByLabel("Titel alpine-climb.gpx").fill("E2E Ideen-Track");
  await page.getByRole("button", { name: /Alle speichern/ }).click();
  const link = page.getByTestId("batch-row").getByRole("link", { name: "E2E Ideen-Track" });
  await expect(link).toBeVisible({ timeout: 60_000 });
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Ideen-Track" })).toBeVisible();
  await expect(page.getByText(/Idee/).first()).toBeVisible();
});
