import { test as setup } from "@playwright/test";
import postgres from "postgres";
import { ADMIN_EMAIL, ADMIN_STATE, E2E_DATABASE_URL, USER_B_EMAIL, USER_B_STATE } from "./env";
import { loginViaMagicLink } from "./helpers/auth";

/** Meldet Admin und Nutzerin B einmalig per Magic Link an und legt den Browser-State ab. */
setup("Admin per Magic Link anmelden", async ({ page }) => {
  await loginViaMagicLink(page, ADMIN_EMAIL);
  await page.context().storageState({ path: ADMIN_STATE });
});

setup("Nutzerin B anlegen und anmelden", async ({ page }) => {
  // B existiert schon (der Einladungsweg selbst wird in 01-einladung.spec.ts getestet).
  const sql = postgres(E2E_DATABASE_URL, { max: 1, prepare: false });
  try {
    await sql`insert into users (id, email, name) values (gen_random_uuid()::text, ${USER_B_EMAIL}, 'Bea Berger') on conflict (email) do nothing`;
  } finally {
    await sql.end();
  }
  await loginViaMagicLink(page, USER_B_EMAIL);
  await page.context().storageState({ path: USER_B_STATE });
});
