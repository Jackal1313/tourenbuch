import type { Browser, Page } from "@playwright/test";
import { BASE_URL, ADMIN_EMAIL } from "./env";
import { expect, test } from "./fixtures";
import { createTour } from "./helpers/tour";

/** Kleinstes gueltiges PNG (1x1) fuer den Foto-Upload. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/** Browser-Kontext ohne Anmeldung (wie ein Aussenstehender). */
async function anonymous(browser: Browser) {
  const ctx = await browser.newContext({ locale: "de-DE", timezoneId: "Europe/Berlin" });
  return { ctx, page: await ctx.newPage() };
}

/** Teilen-Dialog oeffnen, Optionen setzen, Link erzeugen; liefert die Klartext-Adresse. */
async function createLinkViaDialog(
  page: Page,
  opts: { notes?: boolean; photos?: boolean; companions?: boolean; gpx?: boolean; expiry?: string } = {},
): Promise<string> {
  const dialog = page.getByRole("dialog");
  if (!(await dialog.isVisible())) await page.getByRole("button", { name: "Teilen", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Geheimer Link" })).toBeVisible();
  const set = async (label: string, on: boolean | undefined) => {
    if (on === undefined) return;
    const box = dialog.getByLabel(label);
    if (on) await box.check();
    else await box.uncheck();
  };
  await set("Notizen anzeigen", opts.notes);
  await set("Fotos anzeigen", opts.photos);
  await set("Begleitung anzeigen (nur Namen)", opts.companions);
  await set("GPX-Download erlauben", opts.gpx);
  await dialog.getByLabel("Gültig bis (optional)").fill(opts.expiry ?? "");
  await dialog.getByRole("button", { name: "Link erstellen" }).click();
  const url = dialog.getByTestId("created-link-url");
  await expect(url).toBeVisible();
  return url.inputValue();
}

const tokenOf = (url: string) => url.split("/s/")[1]!;

test.describe("Geheime Links", () => {
  test("Tour-Link: ohne Login lesbar, Header, Optionen (Notizen/Fotos/GPX), Widerruf, Einstellungen", async ({ adminPage: page, browser }) => {
    test.setTimeout(150_000);
    // Tour mit Track, Notizen und einem Foto
    await page.goto("/tours/new");
    await page.locator("#track").setInputFiles("tests/fixtures/gpx/zugspitze-summit.gpx");
    await expect(page.getByText(/Track gelesen \(\d+ Punkte/)).toBeVisible({ timeout: 30_000 });
    await page.getByLabel("Titel").fill("Link GPX Tour E2E");
    await page.getByLabel("Status").selectOption({ label: "Gemacht" });
    await page.getByLabel("Notizen").fill("Geheime Notiz fuer Link E2E");
    await page.getByRole("button", { name: "Tour speichern" }).click();
    await expect(page).toHaveURL(/\/tours\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    const tourUrl = page.url();

    await page.getByLabel("Fotos auswählen").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByText("Fotos (1)", { exact: true })).toBeVisible({ timeout: 30_000 });
    const photoSrc = await page.locator('img[src^="/api/photos/"]').first().getAttribute("src");
    const photoId = photoSrc!.match(/\/api\/photos\/([0-9a-f-]{36})/)![1]!;

    // Zu kleines/ungueltiges Ablaufdatum wird abgelehnt
    await page.getByRole("button", { name: "Teilen", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Notizen anzeigen")).toBeChecked();
    await expect(dialog.getByLabel("Fotos anzeigen")).toBeChecked();
    await expect(dialog.getByLabel("Begleitung anzeigen (nur Namen)")).not.toBeChecked();
    await expect(dialog.getByLabel("GPX-Download erlauben")).not.toBeChecked();
    await dialog.getByLabel("Gültig bis (optional)").fill("01.01.2020");
    await dialog.getByRole("button", { name: "Link erstellen" }).click();
    await expect(dialog.getByText("Das Ablaufdatum muss in der Zukunft liegen.")).toBeVisible();
    await expect(dialog.getByTestId("created-link")).toHaveCount(0);

    // Link 1: Voreinstellung (Notizen + Fotos), mit Ablaufdatum
    const url1 = await createLinkViaDialog(page, { expiry: "31.12.2099" });
    expect(url1.startsWith(`${BASE_URL}/s/`)).toBe(true);
    await expect(dialog.getByText("Die Adresse wird nur jetzt angezeigt.")).toBeVisible();
    await expect(dialog.getByTestId("dialog-link-row")).toHaveCount(1);
    await expect(dialog.getByTestId("dialog-link-row").first()).toContainText("gültig bis 31.12.2099");
    const token1 = tokenOf(url1);

    // Aussenstehender (kein Login)
    const anon = await anonymous(browser);
    const res = await anon.page.goto(url1);
    expect(res!.status()).toBe(200);
    expect(res!.headers()["x-robots-tag"]).toContain("noindex");
    expect(res!.headers()["referrer-policy"]).toBe("strict-origin");
    expect(res!.headers()["cache-control"]).toContain("no-store");
    expect(res!.headers()["x-content-type-options"]).toBe("nosniff");
    expect(anon.page.url()).toBe(url1);
    await expect(anon.page.getByRole("heading", { level: 1, name: "Link GPX Tour E2E" })).toBeVisible();
    await expect(anon.page.getByText("Geteilt mit dir")).toBeVisible();
    await expect(anon.page.getByText("von Axel Admin")).toBeVisible();
    await expect(anon.page.getByText("Geheime Notiz fuer Link E2E")).toBeVisible();
    await expect(anon.page.getByText("Fotos (1)", { exact: true })).toBeVisible();
    await expect(anon.page.locator(".maplibregl-canvas").first()).toBeVisible({ timeout: 30_000 });
    await expect(anon.page.getByRole("link", { name: "GPX herunterladen" })).toHaveCount(0);
    await expect(anon.page.getByRole("link", { name: "Bearbeiten" })).toHaveCount(0);
    await expect(anon.page.getByRole("button", { name: "Teilen", exact: true })).toHaveCount(0);
    await expect(anon.page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    // nie E-Mail-Adressen oder die Tour-/Foto-IDs der App im Dokument
    const html = await anon.page.content();
    expect(html).not.toContain(ADMIN_EMAIL);
    expect(html).not.toContain("@example.test");
    expect(html).not.toContain("/api/photos/");

    // Foto ueber den Link; GPX ist aus -> 404; Foto ueber die Session-Route bleibt fuer Aussenstehende 401
    const photo = await anon.ctx.request.get(`${BASE_URL}/api/s/${token1}/photos/${photoId}?thumb=1`);
    expect(photo.status()).toBe(200);
    expect(photo.headers()["content-type"]).toMatch(/^image\//);
    expect(photo.headers()["cache-control"]).toContain("no-store");
    expect(photo.headers()["x-robots-tag"]).toContain("noindex");
    expect(photo.headers()["referrer-policy"]).toBe("strict-origin");
    expect((await anon.ctx.request.get(`${BASE_URL}/api/s/${token1}/gpx`)).status()).toBe(404);
    expect((await anon.ctx.request.get(`${BASE_URL}/api/photos/${photoId}`)).status()).toBe(401);

    // Angemeldeter Nutzer wird auf /s nicht umgeleitet
    await page.goto(url1);
    await expect(page).toHaveURL(url1);
    await expect(page.getByRole("heading", { level: 1, name: "Link GPX Tour E2E" })).toBeVisible();

    // Link 2: ohne Notizen und Fotos, mit GPX
    await page.goto(tourUrl);
    const url2 = await createLinkViaDialog(page, { notes: false, photos: false, gpx: true });
    const token2 = tokenOf(url2);
    expect(token2).not.toBe(token1);
    await anon.page.goto(url2);
    await expect(anon.page.getByRole("heading", { level: 1, name: "Link GPX Tour E2E" })).toBeVisible();
    await expect(anon.page.getByText("Geheime Notiz fuer Link E2E")).toHaveCount(0);
    await expect(anon.page.getByText(/^Fotos \(/)).toHaveCount(0);
    await expect(anon.page.getByRole("link", { name: "GPX herunterladen" })).toBeVisible();
    // Foto gehoert zur Tour, aber Link 2 erlaubt keine Fotos
    expect((await anon.ctx.request.get(`${BASE_URL}/api/s/${token2}/photos/${photoId}`)).status()).toBe(404);
    const gpx = await anon.ctx.request.get(`${BASE_URL}/api/s/${token2}/gpx`);
    expect(gpx.status()).toBe(200);
    expect(gpx.headers()["content-type"]).toContain("gpx");
    expect(gpx.headers()["cache-control"]).toContain("no-store");
    expect(await gpx.text()).toContain("<gpx");

    // Einstellungen: beide Links mit Ziel-Titel, Widerruf dort
    await page.goto("/settings");
    const rows = page.getByTestId("share-link-row").filter({ hasText: "Link GPX Tour E2E" });
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("GPX");
    await rows.first().getByRole("button", { name: "Widerrufen" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Widerrufen" }).click();
    await expect(rows).toHaveCount(1);
    // Neuester Link (2) ist widerrufen, Link 1 noch aktiv
    expect((await anon.ctx.request.get(`${BASE_URL}/s/${token2}`)).status()).toBe(404);
    expect((await anon.ctx.request.get(`${BASE_URL}/api/s/${token2}/gpx`)).status()).toBe(404);
    expect((await anon.ctx.request.get(url1)).status()).toBe(200);

    // Widerruf im Teilen-Dialog
    await page.goto(tourUrl);
    await page.getByRole("button", { name: "Teilen", exact: true }).click();
    const row = page.getByRole("dialog").getByTestId("dialog-link-row").filter({ hasText: "Aktiv" });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: "Widerrufen" }).click();
    await expect(page.getByRole("dialog").getByTestId("dialog-link-row").filter({ hasText: "Aktiv" })).toHaveCount(0);
    const gone = await anon.page.goto(url1);
    expect(gone!.status()).toBe(404);
    expect(gone!.headers()["x-robots-tag"]).toContain("noindex");
    expect(gone!.headers()["cache-control"]).toContain("no-store");
    await expect(anon.page.getByText("Link nicht gefunden")).toBeVisible();
    expect((await anon.ctx.request.get(`${BASE_URL}/api/s/${token1}/photos/${photoId}`)).status()).toBe(404);

    // Einheitliches 404: falscher Token, widerrufener Token und kaputter Token haben denselben Status
    // und (bis auf den Token selbst) denselben Inhalt
    const strip = (body: string, token: string) =>
      body
        .split(token)
        .join("TOKEN")
        .replace(/__next_r="[^"]*"/g, "__next_r"); // zufaellige Kennung je Antwort (Dev-Server)
    const wrong = "A".repeat(43);
    const bodies: string[] = [];
    for (const t of [token1, wrong, "kurz"]) {
      const r = await anon.ctx.request.get(`${BASE_URL}/s/${t}`);
      expect(r.status()).toBe(404);
      bodies.push(strip(await r.text(), t));
    }
    // Der Dev-Server haengt Stacktraces an die 404-Seite; Byte-Gleichheit gilt nur im Produktions-Build.
    if (process.env.E2E_BUILD === "1") {
      expect(bodies[1]).toBe(bodies[0]);
      expect(bodies[2]).toBe(bodies[0]);
    }
    for (const b of bodies) expect(b).toContain("Link nicht gefunden");
    await anon.ctx.close();
  });

  test("Listen-Link: Karte, Tourenkarten, Tour nur wenn in der Liste, Widerruf", async ({ adminPage: page, browser }) => {
    const inList = await createTour(page, { title: "Listenlink Drin E2E", status: "Gemacht", date: "06.08.2026" });
    const idea = await createTour(page, { title: "Listenlink Idee E2E", status: "Idee", date: "07.09.2026" });
    const outside = await createTour(page, { title: "Listenlink Draussen E2E", status: "Gemacht", date: "08.08.2026" });

    await page.goto("/lists");
    await page.getByRole("button", { name: "Neue Liste" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Listenlink Liste E2E");
    await page.getByRole("dialog").getByLabel("Beschreibung (optional)").fill("Öffentliche Beschreibung E2E");
    await page.getByRole("dialog").getByRole("button", { name: "Anlegen" }).click();
    await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await page.getByLabel("Eigene Touren durchsuchen").fill("Listenlink");
    await page.getByRole("button", { name: "Listenlink Drin E2E hinzufügen" }).click();
    await expect(page.getByTestId("list-tour")).toHaveCount(1);
    await page.getByRole("button", { name: "Listenlink Idee E2E hinzufügen" }).click();
    await expect(page.getByTestId("list-tour")).toHaveCount(2);

    const url = await createLinkViaDialog(page);
    const token = tokenOf(url);

    const anon = await anonymous(browser);
    const res = await anon.page.goto(url);
    expect(res!.status()).toBe(200);
    expect(res!.headers()["referrer-policy"]).toBe("strict-origin");
    await expect(anon.page.getByRole("heading", { level: 1, name: "Listenlink Liste E2E" })).toBeVisible();
    await expect(anon.page.getByText("Öffentliche Beschreibung E2E")).toBeVisible();
    await expect(anon.page.getByText("von Axel Admin").first()).toBeVisible();
    const cards = anon.page.getByTestId("public-list-tour");
    await expect(cards).toHaveCount(2);
    await expect(cards.filter({ hasText: "Listenlink Drin E2E" })).toContainText("06.08.2026");
    // Ideen zeigen kein Datum
    await expect(cards.filter({ hasText: "Listenlink Idee E2E" })).not.toContainText("07.09.2026");
    await expect(anon.page.getByText("Listenlink Draussen E2E")).toHaveCount(0);
    expect(await anon.page.content()).not.toContain(ADMIN_EMAIL);

    // Klick auf die Tourenkarte
    await cards.filter({ hasText: "Listenlink Drin E2E" }).getByRole("link", { name: "Listenlink Drin E2E" }).click();
    await expect(anon.page).toHaveURL(new RegExp(`/s/${token}/t/${inList}$`));
    await expect(anon.page.getByRole("heading", { level: 1, name: "Listenlink Drin E2E" })).toBeVisible();
    await expect(anon.page.getByRole("link", { name: "Zur Liste" })).toBeVisible();

    // Tour ausserhalb der Liste (eigene Tour des Besitzers) und Tour ohne Listenbezug -> 404
    const out = await anon.ctx.request.get(`${BASE_URL}/s/${token}/t/${outside}`);
    expect(out.status()).toBe(404);
    expect((await anon.ctx.request.get(`${BASE_URL}/api/s/${token}/t/${outside}/gpx`)).status()).toBe(404);
    expect((await anon.ctx.request.get(`${BASE_URL}/s/${token}/t/${idea}`)).status()).toBe(200);

    // Widerruf -> 404 fuer Liste und Tour
    await page.reload();
    await page.getByRole("button", { name: "Teilen", exact: true }).click();
    await page.getByRole("dialog").getByTestId("dialog-link-row").first().getByRole("button", { name: "Widerrufen" }).click();
    await expect(page.getByRole("dialog").getByTestId("dialog-link-row").first()).toContainText("Widerrufen");
    expect((await anon.ctx.request.get(url)).status()).toBe(404);
    expect((await anon.ctx.request.get(`${BASE_URL}/s/${token}/t/${inList}`)).status()).toBe(404);
    await anon.ctx.close();
  });

  test("Rate-Limit: nach 20 falschen Tokens je IP 429 mit Retry-After; andere IP unbeeintraechtigt", async ({ browser }) => {
    const anon = await anonymous(browser);
    const ipA = { "x-real-ip": "198.51.100.77" };
    const bad = (i: number) => `${BASE_URL}/api/s/${String(i).padStart(43, "x")}/gpx`;
    for (let i = 0; i < 20; i++) expect((await anon.ctx.request.get(bad(i), { headers: ipA })).status()).toBe(404);
    const limited = await anon.ctx.request.get(bad(99), { headers: ipA });
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
    expect(limited.headers()["cache-control"]).toContain("no-store");
    // auch Seiten sind gesperrt, eine andere IP nicht
    expect((await anon.ctx.request.get(`${BASE_URL}/s/${"y".repeat(43)}`, { headers: ipA })).status()).toBe(429);
    expect((await anon.ctx.request.get(`${BASE_URL}/s/${"y".repeat(43)}`, { headers: { "x-real-ip": "198.51.100.78" } })).status()).toBe(404);
    await anon.ctx.close();
  });
});

