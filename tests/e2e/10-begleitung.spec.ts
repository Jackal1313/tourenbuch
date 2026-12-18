import { readFileSync } from "node:fs";
import { expect, test, toast } from "./fixtures";
import { createTour } from "./helpers/tour";

const GPX = (name: string) => `tests/fixtures/gpx/${name}`;

test.describe("Begleitung", () => {
  test("Tour mit Begleitung Bea anlegen; Bea sieht sie unter „Geteilt mit mir“ nur lesend und trägt sich aus", async ({ adminPage: page, beaPage }) => {
    await page.goto("/tours/new");
    await page.getByLabel("Titel").fill("Begleitung Hochkönig E2E");
    await page.getByLabel("Datum", { exact: true }).fill("12.08.2026");

    // App-Nutzer aus der Auswahl, Freitext mit Enter; ein Chip wieder entfernen
    await page.getByLabel("App-Nutzer als Begleitung hinzufügen").selectOption({ label: "Bea Berger" });
    const chips = page.getByTestId("companion-chip");
    await expect(chips.filter({ hasText: "Bea Berger" })).toBeVisible();
    await page.getByLabel("Name als Begleitung").fill("Zufall Zuviel");
    await page.getByLabel("Name als Begleitung").press("Enter");
    await expect(chips.filter({ hasText: "Zufall Zuviel" })).toBeVisible();
    await page.getByRole("button", { name: "Zufall Zuviel entfernen" }).click();
    await expect(chips.filter({ hasText: "Zufall Zuviel" })).toHaveCount(0);
    await page.getByLabel("Name als Begleitung").fill("Karl Freund");
    await page.getByRole("button", { name: "Namen als Begleitung hinzufügen" }).click();
    await expect(chips).toHaveCount(2);

    await page.getByRole("button", { name: "Tour speichern" }).click();
    await expect(page).toHaveURL(/\/tours\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    const id = page.url().split("/").pop()!;
    const card = page.locator("div[data-slot=card]").filter({ hasText: "Begleitung" }).filter({ has: page.getByRole("button", { name: "Begleitung speichern" }) });
    await expect(card.getByTestId("companion-chip")).toHaveCount(2);
    await expect(card.getByText("Bea Berger")).toBeVisible();
    await expect(card.getByText("Karl Freund")).toBeVisible();

    // Bea: Reiter "Geteilt mit mir", lesend, Hinweis "Du bist als Begleitung eingetragen"
    await beaPage.goto("/tours?tab=shared");
    const row = beaPage.locator("li").filter({ hasText: "Begleitung Hochkönig E2E" });
    await expect(row).toBeVisible();
    await expect(row.getByText("von Axel Admin")).toBeVisible();
    await beaPage.goto(`/tours/${id}`);
    await expect(beaPage.getByRole("heading", { level: 1, name: "Begleitung Hochkönig E2E" })).toBeVisible();
    await expect(beaPage.getByText("Du bist als Begleitung eingetragen.")).toBeVisible();
    await expect(beaPage.getByText("Karl Freund")).toBeVisible();
    await expect(beaPage.getByRole("link", { name: "Bearbeiten" })).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: "Begleitung speichern" })).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: "Teilen" })).toHaveCount(0);
    expect((await beaPage.request.get(`/tours/${id}/edit`)).status()).toBe(404);

    // Austragen: zurück zur Liste, Tour verschwindet, kein Zugriff mehr
    await beaPage.getByRole("button", { name: "Mich austragen" }).click();
    await expect(beaPage).toHaveURL(/\/tours\?tab=shared/, { timeout: 30_000 });
    await expect(beaPage.locator("li").filter({ hasText: "Begleitung Hochkönig E2E" })).toHaveCount(0);
    expect((await beaPage.request.get(`/tours/${id}`)).status()).toBe(404);

    // Besitzer: Karl bleibt, Bea ist weg
    await page.reload();
    await expect(card.getByTestId("companion-chip")).toHaveCount(1);
    await expect(card.getByText("Karl Freund")).toBeVisible();
  });

  test("Besitzer bearbeitet die Begleitung auf der Tourdetailseite", async ({ adminPage: page, beaPage }) => {
    const id = await createTour(page, { title: "Begleitung Detail E2E", status: "Gemacht", date: "01.08.2026" });
    await expect(page.getByLabel("Name als Begleitung")).toBeVisible();
    await page.getByLabel("App-Nutzer als Begleitung hinzufügen").selectOption({ label: "Bea Berger" });
    await page.getByLabel("Name als Begleitung").fill("Anna Aus Freitext");
    await page.getByLabel("Name als Begleitung").press("Enter");
    await page.getByRole("button", { name: "Begleitung speichern" }).click();
    await expect(toast(page, "Begleitung gespeichert.")).toBeVisible();

    await beaPage.goto(`/tours/${id}`);
    await expect(beaPage.getByRole("heading", { level: 1, name: "Begleitung Detail E2E" })).toBeVisible();
    await expect(beaPage.getByText("Anna Aus Freitext")).toBeVisible();

    // Bea entfernen -> kein Zugriff mehr
    await page.getByRole("button", { name: "Bea Berger entfernen" }).click();
    await page.getByRole("button", { name: "Begleitung speichern" }).click();
    await expect(toast(page, "Begleitung gespeichert.").last()).toBeVisible();
    await expect.poll(async () => (await beaPage.request.get(`/tours/${id}`)).status()).toBe(404);

    // Vorschläge: der Freitext-Name ist jetzt als Vorschlag bekannt
    await page.goto("/tours/new");
    await expect(page.locator("datalist option[value='Anna Aus Freitext']")).toHaveCount(1);
  });

  test("Idee als gemacht eintragen: Begleitung im Dialog", async ({ adminPage: page, beaPage }) => {
    const id = await createTour(page, { title: "Begleitung Idee E2E", status: "Idee" });
    await page.getByRole("button", { name: "Als gemacht eintragen" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Datum").fill("10.08.2026");
    await dialog.getByLabel("App-Nutzer als Begleitung hinzufügen").selectOption({ label: "Bea Berger" });
    await expect(dialog.getByTestId("companion-chip")).toHaveCount(1);
    await dialog.getByRole("button", { name: "Eintragen" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });

    await beaPage.goto(`/tours/${id}`);
    await expect(beaPage.getByRole("heading", { level: 1, name: "Begleitung Idee E2E" })).toBeVisible();
    await expect(beaPage.getByText("Du bist als Begleitung eingetragen.")).toBeVisible();
  });

  test("Mehrfach-GPX: Begleitung je Zeile und „Für alle übernehmen“", async ({ adminPage: page, beaPage }) => {
    await page.goto("/tours/add?kind=done");
    const file = (name: string) => ({ name, mimeType: "application/gpx+xml", buffer: readFileSync(GPX(name)) });
    await page.locator("#batch-files").setInputFiles([file("zugspitze-summit.gpx"), file("alpine-climb.gpx")]);
    const rows = page.getByTestId("batch-row");
    await expect(rows).toHaveCount(2);
    await expect(page.getByLabel("Titel zugspitze-summit.gpx")).toHaveValue("Zugspitze Gipfeltour", { timeout: 30_000 });
    await page.getByLabel("Titel zugspitze-summit.gpx").fill("Batch Begleitung Eins E2E");
    await page.getByLabel("Titel alpine-climb.gpx").fill("Batch Begleitung Zwei E2E");

    await rows.nth(0).getByLabel("App-Nutzer als Begleitung hinzufügen").selectOption({ label: "Bea Berger" });
    await expect(rows.nth(0).getByTestId("companion-chip")).toHaveCount(1);
    await expect(rows.nth(1).getByTestId("companion-chip")).toHaveCount(0);
    await rows.nth(0).getByRole("button", { name: /für alle übernehmen/i }).click();
    await expect(rows.nth(1).getByTestId("companion-chip").filter({ hasText: "Bea Berger" })).toBeVisible();

    await page.getByRole("button", { name: /Alle speichern/ }).click();
    await expect(page.getByText("2 Touren gespeichert.")).toBeVisible({ timeout: 60_000 });

    await beaPage.goto("/tours?tab=shared");
    await expect(beaPage.locator("li").filter({ hasText: "Batch Begleitung Eins E2E" })).toBeVisible();
    await expect(beaPage.locator("li").filter({ hasText: "Batch Begleitung Zwei E2E" })).toBeVisible();
  });

  test("Hüttenbesuch mit Begleitung bleibt privat; CSV-Export enthält die Begleitung", async ({ adminPage: page, beaPage }) => {
    await page.goto("/huts?visited=all");
    await page.getByLabel("Hütte suchen").fill("Hütte");
    await page.getByLabel("Hütte suchen").press("Enter");
    const first = page.locator('ul a[href^="/huts/"]').first();
    await expect(first).toBeVisible({ timeout: 30_000 });
    const href = await first.getAttribute("href");
    await first.click();
    await expect(page).toHaveURL(/\/huts\/[^/]+$/);

    await page.getByRole("button", { name: "Besuch eintragen" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Datum").fill("16.07.2026");
    await dialog.getByLabel("App-Nutzer als Begleitung hinzufügen").selectOption({ label: "Bea Berger" });
    await dialog.getByLabel("Name als Begleitung").fill("Hüttenfreund Sepp");
    await dialog.getByLabel("Name als Begleitung").press("Enter");
    await expect(dialog.getByTestId("companion-chip")).toHaveCount(2);
    await dialog.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByTestId("visit-companions").filter({ hasText: "Bea Berger, Hüttenfreund Sepp" })).toBeVisible({ timeout: 30_000 });

    // Export
    const csv = await (await page.request.get("/api/export/huts.csv")).text();
    expect(csv).toContain("Begleitung");
    expect(csv).toContain("Bea Berger; Hüttenfreund Sepp");

    // Besuch bleibt privat: Bea sieht auf derselben Hütte keinen Besuch und keine Begleitung
    await beaPage.goto(href!);
    await expect(beaPage.getByText("Noch kein Besuch eingetragen.")).toBeVisible();
    await expect(beaPage.getByText("Hüttenfreund Sepp")).toHaveCount(0);
  });
});
