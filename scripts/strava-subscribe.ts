/**
 * Strava-Webhook-Subscription verwalten (einmalig je Strava-App; pro App ist nur eine erlaubt).
 *
 *   npx tsx scripts/strava-subscribe.ts            Subscription anlegen (Callback: $APP_URL/api/strava/webhook)
 *   npx tsx scripts/strava-subscribe.ts --list     bestehende Subscription anzeigen
 *   npx tsx scripts/strava-subscribe.ts --delete <id>
 *
 * Liest STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_WEBHOOK_VERIFY_TOKEN und APP_URL aus
 * .env.local/.env (oder der Umgebung; fuer Produktion z. B. ENV_FILE=.env.production.local).
 * Die App muss unter APP_URL erreichbar sein: Strava ruft beim Anlegen sofort
 * GET /api/strava/webhook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=... auf.
 * Gibt keine Secrets aus.
 */
import { config } from "dotenv";

config({ path: process.env.ENV_FILE ? [process.env.ENV_FILE] : [".env.local", ".env"], quiet: true });

const API = "https://www.strava.com/api/v3/push_subscriptions";

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) {
    console.error(`Umgebungsvariable ${name} fehlt.`);
    process.exit(1);
  }
  return v;
}

async function main() {
  const clientId = need("STRAVA_CLIENT_ID");
  const clientSecret = need("STRAVA_CLIENT_SECRET");
  const args = process.argv.slice(2);

  if (args[0] === "--list") {
    const url = new URL(API);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("client_secret", clientSecret);
    const res = await fetch(url);
    console.log(res.status, JSON.stringify(await res.json(), null, 2));
    return;
  }

  if (args[0] === "--delete") {
    const id = Number(args[1]);
    if (!Number.isInteger(id) || id <= 0) {
      console.error("Aufruf: --delete <subscription-id>");
      process.exit(1);
    }
    const url = new URL(`${API}/${id}`);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("client_secret", clientSecret);
    const res = await fetch(url, { method: "DELETE" });
    console.log(res.status === 204 ? `Subscription ${id} geloescht.` : `Fehler ${res.status}: ${await res.text()}`);
    return;
  }

  const verifyToken = need("STRAVA_WEBHOOK_VERIFY_TOKEN");
  const callbackUrl = new URL("/api/strava/webhook", need("APP_URL")).toString();
  if (!callbackUrl.startsWith("https://")) console.warn("Hinweis: Strava verlangt eine oeffentlich erreichbare URL (https).");
  const res = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, callback_url: callbackUrl, verify_token: verifyToken }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: number };
  if (res.ok && body.id) {
    console.log(`Subscription angelegt: id=${body.id}, callback=${callbackUrl}`);
    console.log("Optional als STRAVA_WEBHOOK_SUBSCRIPTION_ID setzen (Ereignisse anderer Subscriptions werden dann ignoriert).");
  } else {
    console.error(`Fehler ${res.status}:`, JSON.stringify(body));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
