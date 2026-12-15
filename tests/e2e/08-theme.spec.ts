import { expect, test } from "./fixtures";

test("Hell/Dunkel-Umschaltung", async ({ adminPage: page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/tours");
  const html = page.locator("html");
  const toggle = page.getByRole("button", { name: "Zwischen hellem und dunklem Design wechseln" });
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  await expect(html).not.toHaveClass(/\bdark\b/);
  const light = await bg();

  await toggle.click();
  await expect(html).toHaveClass(/\bdark\b/);
  const dark = await bg();
  expect(dark).not.toBe(light);

  // Auswahl bleibt nach Neuladen und Seitenwechsel erhalten
  await page.reload();
  await expect(html).toHaveClass(/\bdark\b/);
  await page.goto("/huts");
  await expect(html).toHaveClass(/\bdark\b/);

  await toggle.click();
  await expect(html).not.toHaveClass(/\bdark\b/);
  expect(await bg()).toBe(light);
});
