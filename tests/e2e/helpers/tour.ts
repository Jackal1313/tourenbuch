import { expect, type Page } from "@playwright/test";

export interface TourInput {
  title: string;
  /** TT.MM.JJJJ */
  date?: string;
  status?: "Idee" | "Gemacht";
  visibility?: "Privat" | "Alle Nutzer";
}

/**
 * Tour ohne Track ueber das Formular anlegen (Von-Hand-Weg); liefert die Tour-ID aus der URL.
 * Ideen brauchen kein Datum.
 */
export async function createTour(page: Page, t: TourInput): Promise<string> {
  await page.goto("/tours/new");
  await page.getByLabel("Titel").fill(t.title);
  if (t.status) await page.getByLabel("Status").selectOption({ label: t.status });
  if (t.date) await page.getByLabel("Datum", { exact: true }).fill(t.date);
  if (t.visibility) await page.getByLabel("Sichtbarkeit").selectOption({ label: t.visibility });
  await page.getByRole("button", { name: "Tour speichern" }).click();
  await expect(page).toHaveURL(/\/tours\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: t.title })).toBeVisible();
  return page.url().split("/").pop()!;
}
