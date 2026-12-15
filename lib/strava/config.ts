/**
 * Strava-Konfiguration aus der Umgebung. Werte werden nie geloggt.
 *
 * - STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET   OAuth-App (strava.com/settings/api)
 * - STRAVA_WEBHOOK_VERIFY_TOKEN             frei gewaehltes Geheimnis fuer die Webhook-Subscription
 * - STRAVA_TOKEN_KEY (optional)              32 Byte als base64 oder hex fuer die Token-Verschluesselung;
 *                                            fehlt er, wird per HKDF aus AUTH_SECRET abgeleitet
 * - APP_URL                                  Basis fuer die Callback-URL
 */
import "server-only";

export const STRAVA_OAUTH_BASE = "https://www.strava.com/oauth";
export const STRAVA_API_BASE = "https://www.strava.com/api/v3";
/** Angefragter OAuth-Scope (private Aktivitaeten eingeschlossen). */
export const STRAVA_SCOPE = "activity:read_all";

export interface StravaConfig {
  clientId: string;
  clientSecret: string;
  appUrl: string;
}

/** Liefert die OAuth-Konfiguration oder null, wenn Strava nicht eingerichtet ist. */
export function stravaConfig(): StravaConfig | null {
  const clientId = process.env.STRAVA_CLIENT_ID?.trim();
  const clientSecret = process.env.STRAVA_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, appUrl: process.env.APP_URL || "http://localhost:3000" };
}

export function isStravaConfigured(): boolean {
  return stravaConfig() !== null;
}

export function stravaRedirectUri(appUrl: string): string {
  return new URL("/api/strava/callback", appUrl).toString();
}

/** Absolute URL fuer Redirects (APP_URL, sonst Host der Anfrage). */
export function appRedirectUrl(path: string, req: Request): URL {
  return new URL(path, process.env.APP_URL || req.url);
}
