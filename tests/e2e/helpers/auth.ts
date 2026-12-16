import { expect, type Page } from "@playwright/test";
import { mailIds, waitForMailLink } from "./mailpit";

/** Magic Link anfordern, aus Mailpit lesen und aufrufen. Endet auf /tours (angemeldet). */
export async function loginViaMagicLink(page: Page, email: string): Promise<void> {
  const known = await mailIds(email);
  await page.goto("/login");
  await page.getByLabel("E-Mail-Adresse").fill(email);
  await page.getByRole("button", { name: "Anmeldelink senden" }).click();
  await expect(page).toHaveURL(/\/login\/check-email/, { timeout: 60_000 });
  await expect(page.getByText("Schau in dein Postfach")).toBeVisible({ timeout: 60_000 });
  const link = await waitForMailLink(email, { subject: "Anmeldelink", linkPart: "/api/auth/callback/nodemailer", knownIds: known });
  await page.goto(link);
  await expect(page).toHaveURL(/\/tours/, { timeout: 60_000 });
}
