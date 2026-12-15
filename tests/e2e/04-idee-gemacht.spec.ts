import { expect, test } from "./fixtures";
import { createTour } from "./helpers/tour";

test.describe("Ideen und gemachte Touren", () => {
  test("Idee anlegen, Packliste, aus der Ideenkarte als gemacht (abgebrochen) eintragen", async ({ adminPage: page }) => {
    const id = await createTour(page, { title: "Idee Ahornspitze E2E", status: "Idee", visibility: "Privat" });
    await expect(page.getByText("Idee", { exact: true }).first()).toBeVisible();

    // Packliste (nur Besitzer)
    await page.getByLabel("Neuer Punkt auf der Packliste").fill("Stirnlampe E2E");
    await page.getByRole("button", { name: "Hinzufügen", exact: true }).click();
    const item = page.getByRole("checkbox", { name: /Stirnlampe E2E/ });
    await expect(item).toHaveAttribute("aria-checked", "false");
    await item.click();
    await expect(page.getByRole("checkbox", { name: /Stirnlampe E2E/ })).toHaveAttribute("aria-checked", "true");

    // Standard-Reiter ist "Gemacht" (aus 02 gibt es gemachte Touren); die Idee steht unter "Ideen"
    await page.goto("/tours");
    const tabs = page.getByRole("navigation", { name: "Bereich" });
    await expect(tabs.getByRole("link", { name: /Gemacht/ })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("Idee Ahornspitze E2E")).toHaveCount(0);
    await tabs.getByRole("link", { name: /Ideen/ }).click();
    await expect(page).toHaveURL(/tab=ideas/);
    const card = page.locator("li").filter({ hasText: "Idee Ahornspitze E2E" });
    await expect(card).toBeVisible();

    await card.getByRole("button", { name: "Als gemacht eintragen" }).click();
    const dialog = page.getByRole("dialog");

    // Zukunft ist nicht erlaubt
    await dialog.getByLabel("Datum").fill("01.01.2099");
    await dialog.getByRole("button", { name: "Eintragen" }).click();
    await expect(dialog.getByText("Das Datum liegt in der Zukunft.")).toBeVisible();

    await dialog.getByLabel("Datum").fill("20.08.2026");
    await dialog.getByLabel(/Abgebrochen/).check();
    await dialog.getByRole("button", { name: "Eintragen" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator("li").filter({ hasText: "Idee Ahornspitze E2E" })).toHaveCount(0);

    // Unter "Gemacht" mit Abgebrochen-Badge, Abgebrochen-Filter greift
    await tabs.getByRole("link", { name: /Gemacht/ }).click();
    const done = page.locator("li").filter({ hasText: "Idee Ahornspitze E2E" });
    await expect(done.getByText("Abgebrochen", { exact: true })).toBeVisible();
    await page.getByLabel("Abgebrochene").selectOption({ label: "Ohne abgebrochene" });
    await expect(page).toHaveURL(/aborted=0/);
    await expect(page.getByText("Idee Ahornspitze E2E")).toHaveCount(0);
    await page.waitForLoadState("load");
    await page.getByLabel("Abgebrochene").selectOption({ label: "Nur abgebrochene" });
    await expect(page).toHaveURL(/aborted=1/);
    await expect(page.getByText("Idee Ahornspitze E2E")).toBeVisible();

    // Detail: gemacht, keine Aktion "Als gemacht eintragen" mehr
    await page.goto(`/tours/${id}`);
    await expect(page.getByText("Abgebrochen", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("20.08.2026").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Als gemacht eintragen" })).toHaveCount(0);
  });

  test("Idee auf der Tourdetailseite als gemacht eintragen", async ({ adminPage: page }) => {
    const id = await createTour(page, { title: "Idee Schneibstein E2E", status: "Idee" });
    await page.getByRole("button", { name: "Als gemacht eintragen" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Datum").fill("05.09.2026");
    await dialog.getByRole("button", { name: "Eintragen" }).click();
    await expect(page.getByRole("button", { name: "Als gemacht eintragen" })).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByText("Gemacht", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("05.09.2026").first()).toBeVisible();

    // Export-Menue auf der Tourenseite
    await page.goto("/tours?tab=done");
    await page.getByRole("button", { name: "Exportieren" }).click();
    await expect(page.getByRole("menuitem", { name: "CSV", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "CSV mit Dezimalkomma" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "GPX (ZIP)" })).toBeVisible();
    expect(id).toBeTruthy();
  });

  test("Geteilt mit mir: Idee für alle Nutzer, Leerzustand mit Verweis auf Tour hinzufügen", async ({ adminPage, beaPage }) => {
    // Bea hat noch nichts: Standard-Reiter "Ideen", Leerzustand verweist auf /tours/add
    await beaPage.goto("/tours");
    const tabs = beaPage.getByRole("navigation", { name: "Bereich" });
    await expect(tabs.getByRole("link", { name: /Ideen/ })).toHaveAttribute("aria-current", "page");
    await expect(beaPage.getByRole("link", { name: "Idee hinzufügen" })).toHaveAttribute("href", "/tours/add");
    await tabs.getByRole("link", { name: /Geteilt mit mir/ }).click();
    await expect(beaPage.getByText("Noch nichts mit dir geteilt.")).toBeVisible();

    const id = await createTour(adminPage, { title: "Idee Geteilt E2E", status: "Idee", visibility: "Alle Nutzer" });
    await beaPage.reload();
    const card = beaPage.locator("li").filter({ hasText: "Idee Geteilt E2E" });
    await expect(card).toBeVisible();
    await expect(card.getByText("von Axel Admin")).toBeVisible();

    // Bea darf nicht als gemacht eintragen und nicht bearbeiten
    await beaPage.goto(`/tours/${id}`);
    await expect(beaPage.getByRole("heading", { level: 1, name: "Idee Geteilt E2E" })).toBeVisible();
    await expect(beaPage.getByRole("button", { name: "Als gemacht eintragen" })).toHaveCount(0);
    await expect(beaPage.getByRole("link", { name: "Bearbeiten" })).toHaveCount(0);
  });
});
