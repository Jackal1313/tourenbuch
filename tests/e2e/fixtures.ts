import { test as base, expect, type Page } from "@playwright/test";
import { ADMIN_STATE, USER_B_STATE } from "./env";

/** `adminPage` = Axel Admin, `beaPage` = Bea Berger (je eigener Browser-Kontext, angemeldet per Magic Link im Setup). */
export const test = base.extend<{ adminPage: Page; beaPage: Page }>({
  adminPage: async ({ browser }, use) => {
    const ctx = await browser.newContext({ storageState: ADMIN_STATE, locale: "de-DE", timezoneId: "Europe/Berlin" });
    await use(await ctx.newPage());
    await ctx.close();
  },
  beaPage: async ({ browser }, use) => {
    const ctx = await browser.newContext({ storageState: USER_B_STATE, locale: "de-DE", timezoneId: "Europe/Berlin" });
    await use(await ctx.newPage());
    await ctx.close();
  },
});

export { expect };

/** Formular-Toast (sonner) mit Text. */
export function toast(page: Page, text: string | RegExp) {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}
