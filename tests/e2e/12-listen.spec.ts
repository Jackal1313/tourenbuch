import { expect, test } from "./fixtures";
import { createTour } from "./helpers/tour";

test.describe("Listen", () => {
  test("Liste anlegen, Touren hinzufügen und ordnen, teilen; Bea sieht Liste und Touren nur lesend", async ({ adminPage: page, beaPage }) => {
    await createTour(page, { title: "Listentour Eins E2E", status: "Gemacht", date: "05.08.2026" });
    await createTour(page, { title: "Listentour Zwei E2E", status: "Idee" });
    await createTour(page, { title: "Listentour Drei E2E", status: "Gemacht", date: "07.08.2026" });

    // Neue Liste
    await page.goto("/lists");
    await page.getByRole("button", { name: "Neue Liste" }).click();
    const newDialog = page.getByRole("dialog");
    await newDialog.getByLabel("Name").fill("Herbst E2E");
    await newDialog.getByLabel("Beschreibung (optional)").fill("Touren für den Herbst");
    await newDialog.getByRole("button", { name: "Anlegen" }).click();
    await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    const listUrl = page.url();
    await expect(page.getByRole("heading", { level: 1, name: "Herbst E2E" })).toBeVisible();
    await expect(page.getByText("Touren für den Herbst")).toBeVisible();
    await expect(page.getByText("Noch keine Tour in dieser Liste.")).toBeVisible();

    // Touren hinzufügen (Idee und Gemachte) per Suche
    await page.getByLabel("Eigene Touren durchsuchen").fill("Listentour");
    await page.getByRole("button", { name: "Listentour Eins E2E hinzufügen" }).click();
    await expect(page.getByTestId("list-tour")).toHaveCount(1);
    await page.getByRole("button", { name: "Listentour Zwei E2E hinzufügen" }).click();
    await expect(page.getByTestId("list-tour")).toHaveCount(2);
    await page.getByRole("button", { name: "Listentour Drei E2E hinzufügen" }).click();
    await expect(page.getByTestId("list-tour")).toHaveCount(3);
    const titles = () => page.getByTestId("list-tour").locator("a").allInnerTexts();
    await expect.poll(titles).toEqual(["Listentour Eins E2E", "Listentour Zwei E2E", "Listentour Drei E2E"]);

    // Reihenfolge ändern: Eins nach unten, Drei nach oben
    await page.getByRole("button", { name: "Listentour Eins E2E nach unten" }).click();
    await expect.poll(titles).toEqual(["Listentour Zwei E2E", "Listentour Eins E2E", "Listentour Drei E2E"]);
    await page.getByRole("button", { name: "Listentour Drei E2E nach oben" }).click();
    await expect.poll(titles).toEqual(["Listentour Zwei E2E", "Listentour Drei E2E", "Listentour Eins E2E"]);

    // Entfernen
    await page.getByRole("button", { name: "Listentour Zwei E2E aus der Liste entfernen" }).click();
    await expect.poll(titles).toEqual(["Listentour Drei E2E", "Listentour Eins E2E"]);
    await page.getByLabel("Eigene Touren durchsuchen").fill("Listentour Zwei");
    await page.getByRole("button", { name: "Listentour Zwei E2E hinzufügen" }).click();
    await expect.poll(titles).toEqual(["Listentour Drei E2E", "Listentour Eins E2E", "Listentour Zwei E2E"]);

    // Umbenennen
    await page.getByRole("button", { name: "Bearbeiten" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Herbstliste E2E");
    await page.getByRole("dialog").getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Herbstliste E2E" })).toBeVisible({ timeout: 30_000 });

    // Vor dem Teilen sieht Bea nichts
    await beaPage.goto("/lists");
    await expect(beaPage.getByText("Herbstliste E2E")).toHaveCount(0);
    expect((await beaPage.request.get(listUrl)).status()).toBe(404);

    // Teilen mit Bea
    await page.getByRole("button", { name: "Teilen", exact: true }).click();
    const share = page.getByRole("dialog");
    await expect(share.getByText("Wer die Liste lesen darf, darf auch alle enthaltenen Touren lesen.")).toBeVisible();
    await share.getByRole("checkbox", { name: "Bea Berger" }).check();
    await share.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Bea: Übersicht "Mit mir geteilt", Liste und Touren nur lesend
    await beaPage.goto("/lists");
    const shared = beaPage.getByRole("region", { name: "Mit mir geteilt" });
    await expect(shared.getByText("Herbstliste E2E")).toBeVisible();
    await expect(shared.getByText("von Axel Admin")).toBeVisible();
    await shared.getByRole("link", { name: /Herbstliste E2E/ }).click();
    await expect(beaPage).toHaveURL(listUrl);
    await expect(beaPage.getByRole("heading", { level: 1, name: "Herbstliste E2E" })).toBeVisible();
    await expect(beaPage.getByTestId("list-tour")).toHaveCount(3);
    await expect(beaPage.getByRole("button", { name: "Teilen", exact: true })).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: "Bearbeiten" })).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: "Löschen" })).toHaveCount(0);
    await expect(beaPage.getByLabel("Eigene Touren durchsuchen")).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: /nach oben|nach unten|aus der Liste entfernen/ })).toHaveCount(0);

    // Listentour ist für Bea lesbar (nur lesend), mit Listen-Chip
    await beaPage.getByRole("link", { name: "Listentour Eins E2E" }).click();
    await expect(beaPage.getByRole("heading", { level: 1, name: "Listentour Eins E2E" })).toBeVisible();
    await expect(beaPage.getByRole("link", { name: "Herbstliste E2E" })).toBeVisible();
    await expect(beaPage.getByRole("link", { name: "Bearbeiten" })).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: "Zu Liste hinzufügen" })).toHaveCount(0);

    // Freigabe widerrufen
    await page.getByRole("button", { name: "Teilen", exact: true }).click();
    await page.getByRole("dialog").getByRole("checkbox", { name: "Bea Berger" }).uncheck();
    await page.getByRole("dialog").getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => (await beaPage.request.get(listUrl)).status()).toBe(404);
  });

  test("„Zu Liste hinzufügen“ an der Tour, Listen-Chips, Liste löschen", async ({ adminPage: page }) => {
    const id = await createTour(page, { title: "Popover Tour E2E", status: "Gemacht", date: "06.08.2026" });
    await page.getByRole("button", { name: "Zu Liste hinzufügen" }).click();
    const pop = page.locator("[data-slot=popover-content]");
    // bestehende Liste ankreuzen
    await pop.getByRole("checkbox", { name: "Herbstliste E2E" }).check();
    await expect(page.getByRole("link", { name: "Herbstliste E2E" })).toBeVisible({ timeout: 30_000 });
    // neue Liste direkt anlegen
    await pop.getByLabel("Name der neuen Liste").fill("Wegwerf E2E");
    await pop.getByRole("button", { name: "Anlegen" }).click();
    await expect(pop.getByRole("checkbox", { name: "Wegwerf E2E" })).toBeChecked();
    await expect(page.getByRole("link", { name: "Wegwerf E2E" })).toBeVisible({ timeout: 30_000 });
    // Haken entfernen
    await pop.getByRole("checkbox", { name: "Herbstliste E2E" }).uncheck();
    await expect(page.getByRole("link", { name: "Herbstliste E2E" })).toHaveCount(0, { timeout: 30_000 });
    await page.keyboard.press("Escape");

    // Chip führt zur Liste; Liste löschen (Bestätigung), Tour bleibt
    await page.getByRole("link", { name: "Wegwerf E2E" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Wegwerf E2E" })).toBeVisible();
    await expect(page.getByTestId("list-tour")).toHaveCount(1);
    await page.getByRole("button", { name: "Löschen" }).click();
    await expect(page.getByRole("dialog").getByText("Die Touren in der Liste bleiben erhalten.")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Liste löschen" }).click();
    await expect(page).toHaveURL(/\/lists$/, { timeout: 30_000 });
    await expect(page.getByText("Wegwerf E2E")).toHaveCount(0);
    await page.goto(`/tours/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Popover Tour E2E" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Wegwerf E2E" })).toHaveCount(0);
  });
});
