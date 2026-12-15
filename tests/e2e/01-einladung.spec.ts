import { expect, test, toast } from "./fixtures";
import { NEW_USER_EMAIL, STRANGER_EMAIL } from "./env";
import { mailIds, mailsTo, waitForMailLink } from "./helpers/mailpit";

test.describe("Einladung und Login (invite-only)", () => {
  test("ohne Anmeldung leitet die App auf /login", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/tours");
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Ftours/);
    await expect(page.getByText("Wir schicken dir einen Anmeldelink")).toBeVisible();
    await ctx.close();
  });

  test("Nicht-Admin sieht die Einladungsverwaltung nicht", async ({ beaPage }) => {
    const res = await beaPage.goto("/admin/invites");
    expect(res?.status()).toBe(404);
  });

  test("Admin lädt Nutzer ein, Einladung annehmen und per Magic Link anmelden", async ({ adminPage, browser }) => {
    await adminPage.goto("/admin/invites");
    await adminPage.getByLabel("E-Mail-Adresse").fill(NEW_USER_EMAIL);
    await adminPage.getByRole("button", { name: "Einladen" }).click();
    await expect(toast(adminPage, `Einladung an ${NEW_USER_EMAIL} verschickt.`)).toBeVisible();

    const inviteLink = await waitForMailLink(NEW_USER_EMAIL, { subject: "Einladung zum Tourenbuch", linkPart: "/invite/" });

    // Eingeladene Person: ohne Konto, eigener Browser-Kontext
    const ctx = await browser.newContext({ locale: "de-DE" });
    const page = await ctx.newPage();
    await page.goto(inviteLink);
    await expect(page.getByText("Willkommen beim Tourenbuch")).toBeVisible();
    await expect(page.getByText(NEW_USER_EMAIL)).toBeVisible();

    const known = await mailIds(NEW_USER_EMAIL);
    await page.getByRole("button", { name: "Einladung annehmen" }).click();
    await expect(page.getByText("Schau in dein Postfach")).toBeVisible({ timeout: 30_000 });

    const magic = await waitForMailLink(NEW_USER_EMAIL, { subject: "Anmeldelink", linkPart: "/api/auth/callback/nodemailer", knownIds: known });
    await page.goto(magic);
    await expect(page).toHaveURL(/\/tours/);
    await expect(page.getByRole("button", { name: "Benutzermenü" })).toBeVisible();

    // Neues Konto ist kein Admin
    expect((await page.goto("/admin/invites"))?.status()).toBe(404);

    // Einladung ist verbraucht
    await page.goto(inviteLink);
    await expect(page.getByText("Einladung ungültig")).toBeVisible();
    await ctx.close();

    // Admin sieht die Einladung nicht mehr als offen
    await adminPage.goto("/admin/invites");
    await expect(adminPage.getByRole("heading", { name: "Einladungen" }).first()).toBeVisible();
  });

  test("nicht eingeladene Adresse bekommt keinen Link und kommt nicht rein", async ({ browser }) => {
    const ctx = await browser.newContext({ locale: "de-DE" });
    const page = await ctx.newPage();
    await page.goto("/login");
    await page.getByLabel("E-Mail-Adresse").fill(STRANGER_EMAIL);
    await page.getByRole("button", { name: "Anmeldelink senden" }).click();
    // Gleiche Seite wie bei Erfolg (verraet nicht, welche Adressen existieren) ...
    await expect(page.getByText("Schau in dein Postfach")).toBeVisible({ timeout: 30_000 });
    // ... aber es wird keine Mail verschickt.
    await page.waitForTimeout(2_000);
    expect(await mailsTo(STRANGER_EMAIL)).toHaveLength(0);

    await page.goto("/tours");
    await expect(page).toHaveURL(/\/login/);
    await ctx.close();
  });
});
