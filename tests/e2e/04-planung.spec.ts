import { expect, test } from "./fixtures";
import { createTour } from "./helpers/tour";

test("Planung: Teilnehmer-Zusage, Packliste, als gemacht markieren", async ({ adminPage, beaPage }) => {
  const id = await createTour(adminPage, { title: "Geplante Tour E2E", date: "20.08.2027", status: "Geplant", visibility: "Privat" });
  await expect(adminPage.getByText("Geplant", { exact: true }).first()).toBeVisible();

  // Bea einladen (Eingeladene sehen auch private Touren)
  await adminPage.getByLabel("Person einladen").selectOption({ label: "Bea Berger" });
  await adminPage.getByRole("button", { name: "Einladen", exact: true }).click();
  await expect(adminPage.getByText("Eingeladen", { exact: true })).toBeVisible();

  await beaPage.goto(`/tours/${id}`);
  await expect(beaPage.getByText("Du bist eingeladen:")).toBeVisible();
  await beaPage.getByRole("button", { name: "Zusagen" }).click();
  await expect(beaPage.getByText("Zugesagt", { exact: true }).first()).toBeVisible();

  await adminPage.reload();
  await expect(adminPage.getByText("Bea Berger")).toBeVisible();
  await expect(adminPage.getByText(/1 zugesagt/)).toBeVisible();

  // Packliste
  await adminPage.getByLabel("Neuer Punkt auf der Packliste").fill("Stirnlampe E2E");
  await adminPage.getByRole("button", { name: "Hinzufügen", exact: true }).click();
  const item = adminPage.getByRole("checkbox", { name: /Stirnlampe E2E/ });
  await expect(item).toHaveAttribute("aria-checked", "false");
  await item.click();
  await expect(adminPage.getByRole("checkbox", { name: /Stirnlampe E2E/ })).toHaveAttribute("aria-checked", "true");
  await expect(adminPage.getByText("1 von 1 gepackt")).toBeVisible();

  // Als gemacht markieren
  await adminPage.getByRole("button", { name: "Als gemacht markieren" }).click();
  const dialog = adminPage.getByRole("dialog");
  await dialog.getByLabel("Datum").fill("20.08.2026");
  await dialog.getByLabel("Strecke (km)").fill("12,5");
  await dialog.getByRole("button", { name: "Als gemacht markieren" }).click();
  await expect(adminPage.getByRole("button", { name: "Als gemacht markieren" })).toHaveCount(0, { timeout: 30_000 });
  await expect(adminPage.getByText("Gemacht", { exact: true }).first()).toBeVisible();
  await expect(adminPage.getByText("12,5 km").first()).toBeVisible();
});
