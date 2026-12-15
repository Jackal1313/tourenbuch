import { expect, test, toast } from "./fixtures";
import { createTour } from "./helpers/tour";

test.describe("Teilen", () => {
  test("Tour mit Nutzer Bea teilen: Bea sieht sie nur lesend, Widerruf entzieht den Zugriff", async ({ adminPage: page, beaPage }) => {
    const id = await createTour(page, { title: "Teilen Einzeln E2E", status: "Gemacht", date: "03.08.2026", visibility: "Privat" });

    // Privat: Bea sieht nichts
    expect((await beaPage.request.get(`/tours/${id}`)).status()).toBe(404);

    await page.getByRole("button", { name: "Teilen" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio", { name: /^Privat/ })).toBeChecked();
    await expect(dialog.getByText("Begleitung hat automatisch Lesezugriff auf die Tour.")).toBeVisible();
    await expect(dialog.getByText("Teilen ist immer nur lesend.")).toBeVisible();
    await dialog.getByRole("checkbox", { name: "Bea Berger" }).check();
    await dialog.getByRole("button", { name: "Speichern" }).click();
    await expect(toast(page, "Freigabe gespeichert.")).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // Bea: unter "Geteilt mit mir", lesend
    await beaPage.goto("/tours?tab=shared");
    const row = beaPage.locator("li").filter({ hasText: "Teilen Einzeln E2E" });
    await expect(row).toBeVisible();
    await expect(row.getByText("von Axel Admin")).toBeVisible();
    await beaPage.goto(`/tours/${id}`);
    await expect(beaPage.getByRole("heading", { level: 1, name: "Teilen Einzeln E2E" })).toBeVisible();
    await expect(beaPage.getByRole("link", { name: "Bearbeiten" })).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: "Löschen" })).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: "Teilen" })).toHaveCount(0);
    await expect(beaPage.getByRole("button", { name: "Zu Liste hinzufügen" })).toHaveCount(0);
    expect((await beaPage.request.get(`/tours/${id}/edit`)).status()).toBe(404);

    // Dialog zeigt den gespeicherten Stand; Widerruf
    await page.reload();
    await page.getByRole("button", { name: "Teilen" }).click();
    await expect(page.getByRole("dialog").getByRole("checkbox", { name: "Bea Berger" })).toBeChecked();
    await page.getByRole("dialog").getByRole("checkbox", { name: "Bea Berger" }).uncheck();
    await page.getByRole("dialog").getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => (await beaPage.request.get(`/tours/${id}`)).status()).toBe(404);
  });

  test("Sichtbarkeit „Alle Nutzer“ und zurück auf „Privat“", async ({ adminPage: page, beaPage }) => {
    const id = await createTour(page, { title: "Teilen Alle E2E", status: "Gemacht", date: "04.08.2026", visibility: "Privat" });
    expect((await beaPage.request.get(`/tours/${id}`)).status()).toBe(404);

    await page.getByRole("button", { name: "Teilen" }).click();
    await page.getByRole("dialog").getByRole("radio", { name: /^Alle Nutzer/ }).check();
    await page.getByRole("dialog").getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Alle Nutzer · Quelle")).toBeVisible();

    await beaPage.goto("/tours?tab=shared");
    await expect(beaPage.locator("li").filter({ hasText: "Teilen Alle E2E" })).toBeVisible();
    await beaPage.goto(`/tours/${id}`);
    await expect(beaPage.getByRole("heading", { level: 1, name: "Teilen Alle E2E" })).toBeVisible();
    await expect(beaPage.getByRole("link", { name: "Bearbeiten" })).toHaveCount(0);

    await page.getByRole("button", { name: "Teilen" }).click();
    await page.getByRole("dialog").getByRole("radio", { name: /^Privat/ }).check();
    await page.getByRole("dialog").getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => (await beaPage.request.get(`/tours/${id}`)).status()).toBe(404);
  });
});
