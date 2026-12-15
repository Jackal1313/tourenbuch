import { expect, test, toast } from "./fixtures";
import { USER_B_EMAIL } from "./env";
import { createTour } from "./helpers/tour";

test("Tour mit Gruppe teilen: Mitglied sieht sie, private Tour bleibt verborgen", async ({ adminPage, beaPage }) => {
  const group = "Bergfreunde E2E";

  await adminPage.goto("/groups");
  await adminPage.getByLabel("Name").first().fill(group);
  await adminPage.getByRole("button", { name: "Anlegen" }).click();
  await expect(toast(adminPage, /angelegt/i)).toBeVisible();
  await expect(adminPage.getByText(group).first()).toBeVisible();

  await adminPage.getByLabel(/Mitglied hinzufügen/).fill(USER_B_EMAIL);
  await adminPage.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(adminPage.getByText("Bea Berger")).toBeVisible();

  const sharedId = await createTour(adminPage, { title: "Geteilte Tour E2E", date: "05.06.2026", status: "Gemacht", visibility: "Gruppen", groups: [group] });
  const privateId = await createTour(adminPage, { title: "Private Tour E2E", date: "06.06.2026", status: "Gemacht", visibility: "Privat" });

  // Bea: sieht die geteilte Tour in der Liste und im Detail ...
  await beaPage.goto("/tours");
  await expect(beaPage.getByText("Geteilte Tour E2E").first()).toBeVisible();
  await expect(beaPage.getByText("Private Tour E2E")).toHaveCount(0);
  await beaPage.goto(`/tours/${sharedId}`);
  await expect(beaPage.getByRole("heading", { level: 1, name: "Geteilte Tour E2E" })).toBeVisible();
  await expect(beaPage.getByText(/von Axel Admin/)).toBeVisible();
  // ... aber nicht die private
  const res = await beaPage.goto(`/tours/${privateId}`);
  expect(res?.status()).toBe(404);
  // und kann die fremde Tour nicht bearbeiten
  await beaPage.goto(`/tours/${sharedId}`);
  await expect(beaPage.getByRole("link", { name: "Bearbeiten" })).toHaveCount(0);
});
