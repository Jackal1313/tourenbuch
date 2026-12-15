import postgres from "postgres";
import { expect, test, toast } from "./fixtures";
import { ADMIN_EMAIL, E2E_DATABASE_URL } from "./env";

/** Reihenfolge in der Liste: neueste zuerst. Zwei Wanderungen (Vorschlag, vorgewaehlt) und vier Radfahrten. */
const ROWS = [
  { name: "E2E Radrunde 1", type: "Ride", days: 1 },
  { name: "E2E Radrunde 2", type: "Ride", days: 2 },
  { name: "E2E Radrunde 3", type: "Ride", days: 3 },
  { name: "E2E Radrunde 4", type: "Ride", days: 4 },
  { name: "E2E Gipfeltour A", type: "Hike", days: 5 },
  { name: "E2E Gipfeltour B", type: "Hike", days: 6 },
];

test.beforeAll(async () => {
  const sql = postgres(E2E_DATABASE_URL, { max: 1, prepare: false });
  try {
    const [admin] = await sql`select id from users where email = ${ADMIN_EMAIL}`;
    await sql`delete from strava_inbox where user_id = ${admin.id}`;
    let activityId = 9_000_000_000;
    for (const r of ROWS) {
      await sql`insert into strava_inbox (user_id, activity_id, name, type, start_date, distance, elev_gain, moving_time)
        values (${admin.id}, ${activityId++}, ${r.name}, ${r.type}, now() - ${r.days} * interval '1 day', 12000, ${r.type === "Hike" ? 800 : 100}, 14400)`;
    }
  } finally {
    await sql.end();
  }
});

test("Strava-Eingang: Mehrfachauswahl, Shift-Klick, übernehmen und ignorieren", async ({ adminPage: page }) => {
  await page.goto("/strava/inbox");
  const row = (name: string) => page.getByRole("checkbox", { name: `${name} auswählen` });
  const counter = (n: number) => page.getByText(`${n} von 6 ausgewählt`);

  // Vorauswahl: nur die beiden Wanderungen (Vorschlag)
  await expect(counter(2)).toBeVisible();
  await expect(row("E2E Gipfeltour A")).toBeChecked();
  await expect(row("E2E Radrunde 1")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Ins Tourenbuch" })).toBeEnabled();

  // Alle auswaehlen / abwaehlen
  const all = page.getByRole("checkbox", { name: "Alle auswählen" });
  await all.check();
  await expect(counter(6)).toBeVisible();
  await all.uncheck();
  await expect(counter(0)).toBeVisible();
  await expect(page.getByRole("button", { name: "Ins Tourenbuch" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Ignorieren" })).toBeDisabled();

  // Shift-Klick: Radrunde 1 anklicken, mit Shift bis Radrunde 3 -> Bereich
  await row("E2E Radrunde 1").click();
  await row("E2E Radrunde 3").click({ modifiers: ["Shift"] });
  await expect(counter(3)).toBeVisible();
  await expect(row("E2E Radrunde 2")).toBeChecked();
  await expect(row("E2E Radrunde 4")).not.toBeChecked();

  // Nur die Auswahl uebernehmen
  await page.getByRole("button", { name: "Ins Tourenbuch" }).click();
  await expect(toast(page, "3 Aktivitäten werden übernommen.")).toBeVisible();
  await expect(page.getByText("3 Aktivitäten werden ins Tourenbuch übernommen")).toBeVisible();
  await expect(page.getByRole("link", { name: /In Arbeit \(3\)/ })).toBeVisible();
  // Uebernommene Zeilen verlassen "Offen", die uebrigen bleiben
  await expect(row("E2E Radrunde 1")).toHaveCount(0);
  await expect(row("E2E Radrunde 4")).toBeVisible();
  await expect(row("E2E Gipfeltour A")).toBeVisible();
  await expect(page.getByRole("link", { name: /Offen \(3\)/ })).toBeVisible();

  // Ignorieren
  await row("E2E Radrunde 4").check();
  await page.getByRole("button", { name: "Ignorieren" }).click();
  await expect(toast(page, "1 ignoriert.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Ignoriert \(1\)/ })).toBeVisible();
  await expect(row("E2E Radrunde 4")).toHaveCount(0);

  await page.getByRole("link", { name: /Ignoriert \(1\)/ }).click();
  await expect(row("E2E Radrunde 4")).toBeVisible();
  await expect(page.getByRole("button", { name: "Zurückholen" })).toBeDisabled();
});
