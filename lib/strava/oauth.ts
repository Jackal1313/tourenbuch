/**
 * OAuth mit Strava: Autorisierungs-URL mit State (signiertes Cookie), Code-Tausch,
 * Token-Refresh vor Ablauf, Deauthorize. Tokens werden nur verschluesselt gespeichert.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { stravaAccounts } from "../db/schema";
import { handleRateLimitResponse, StravaApiError, StravaAuthError, type StravaTokenResponse } from "./api";
import { STRAVA_OAUTH_BASE, STRAVA_SCOPE, stravaConfig, stravaRedirectUri, type StravaConfig } from "./config";
import { decryptToken, encryptToken, safeEqual, signValue, TokenDecryptError, verifySignedValue } from "./crypto";

export const STATE_COOKIE = "tb_strava_oauth";
export const STATE_TTL_S = 10 * 60;
/** Token wird erneuert, wenn er in weniger als dieser Zeit ablaeuft. */
export const REFRESH_MARGIN_MS = 10 * 60_000;

export type StravaAccountRow = typeof stravaAccounts.$inferSelect;

interface StatePayload {
  s: string;
  u: string;
  e: number;
}

/** Erzeugt State + signiertes Cookie (bindet den State an Nutzer und Ablaufzeit). */
export function createOAuthState(userId: string, now = Date.now()): { state: string; cookie: string } {
  const state = randomBytes(24).toString("base64url");
  return { state, cookie: signValue({ s: state, u: userId, e: now + STATE_TTL_S * 1000 } satisfies StatePayload) };
}

/** Prueft State aus der Query gegen das Cookie und den angemeldeten Nutzer. */
export function verifyOAuthState(cookie: string | undefined, state: string | null, userId: string, now = Date.now()): boolean {
  if (!state) return false;
  const p = verifySignedValue<StatePayload>(cookie);
  if (!p || typeof p.s !== "string" || typeof p.u !== "string" || typeof p.e !== "number") return false;
  if (p.e < now) return false;
  return safeEqual(p.s, state) && safeEqual(p.u, userId);
}

export function authorizeUrl(cfg: StravaConfig, state: string): string {
  const url = new URL(`${STRAVA_OAUTH_BASE}/authorize`);
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", stravaRedirectUri(cfg.appUrl));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("approval_prompt", "auto");
  url.searchParams.set("scope", STRAVA_SCOPE);
  url.searchParams.set("state", state);
  return url.toString();
}

/** Akzeptierter Scope reicht zum Lesen der Aktivitaeten? */
export function scopeAllowsActivities(scope: string | null | undefined): boolean {
  const parts = (scope ?? "").split(/[,\s]+/);
  return parts.includes("activity:read_all") || parts.includes("activity:read");
}

async function tokenRequest(body: Record<string, string>): Promise<StravaTokenResponse> {
  const cfg = stravaConfig();
  if (!cfg) throw new StravaApiError(0, "Strava ist nicht konfiguriert");
  let res: Response;
  try {
    res = await fetch(`${STRAVA_OAUTH_BASE}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...body }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new StravaApiError(0, `Strava nicht erreichbar (${(e as Error).name})`);
  }
  await handleRateLimitResponse(res);
  // 400/401: Code bzw. Refresh-Token ungueltig oder widerrufen
  if (res.status === 400 || res.status === 401 || res.status === 403) throw new StravaAuthError("Strava-Token-Anfrage abgelehnt");
  if (!res.ok) throw new StravaApiError(res.status, `Strava-Token-Anfrage fehlgeschlagen (${res.status})`);
  const json = (await res.json()) as Partial<StravaTokenResponse>;
  if (typeof json.access_token !== "string" || typeof json.refresh_token !== "string" || typeof json.expires_at !== "number") {
    throw new StravaApiError(res.status, "Unerwartete Token-Antwort von Strava");
  }
  return json as StravaTokenResponse;
}

export function exchangeCode(code: string): Promise<StravaTokenResponse> {
  return tokenRequest({ code, grant_type: "authorization_code" });
}

const ctx = (kind: "access" | "refresh", userId: string) => `strava:${kind}:${userId}`;

export function encryptTokens(userId: string, t: Pick<StravaTokenResponse, "access_token" | "refresh_token">) {
  return {
    accessTokenEnc: encryptToken(t.access_token, ctx("access", userId)),
    refreshTokenEnc: encryptToken(t.refresh_token, ctx("refresh", userId)),
  };
}

export function decryptAccessToken(acct: Pick<StravaAccountRow, "userId" | "accessTokenEnc">): string {
  return decryptToken(acct.accessTokenEnc, ctx("access", acct.userId));
}

export function decryptRefreshToken(acct: Pick<StravaAccountRow, "userId" | "refreshTokenEnc">): string {
  return decryptToken(acct.refreshTokenEnc, ctx("refresh", acct.userId));
}

export type ConnectResult = { ok: true } | { ok: false; reason: "athlete-taken" | "no-athlete" };

/** Verbindung speichern (neu oder erneuert). Ein Strava-Konto gehoert hoechstens einem Nutzer. */
export async function saveConnection(userId: string, t: StravaTokenResponse, scope: string | null): Promise<ConnectResult> {
  const athleteId = t.athlete?.id;
  if (!athleteId || !Number.isSafeInteger(athleteId)) return { ok: false, reason: "no-athlete" };
  const [other] = await db
    .select({ userId: stravaAccounts.userId })
    .from(stravaAccounts)
    .where(eq(stravaAccounts.athleteId, athleteId))
    .limit(1);
  if (other && other.userId !== userId) return { ok: false, reason: "athlete-taken" };

  const values = {
    athleteId,
    ...encryptTokens(userId, t),
    expiresAt: new Date(t.expires_at * 1000),
    scope,
    reauthRequired: false,
  };
  const [existing] = await db.select().from(stravaAccounts).where(eq(stravaAccounts.userId, userId)).limit(1);
  if (existing && existing.athleteId !== athleteId) {
    // Anderes Strava-Konto verbunden: Erstbefuellung neu beginnen
    await db
      .update(stravaAccounts)
      .set({ ...values, backfillPage: 1, backfillDone: false, connectedAt: new Date() })
      .where(eq(stravaAccounts.userId, userId));
  } else if (existing) {
    await db.update(stravaAccounts).set(values).where(eq(stravaAccounts.userId, userId));
  } else {
    await db.insert(stravaAccounts).values({ userId, ...values });
  }
  return { ok: true };
}

export async function getStravaAccount(userId: string): Promise<StravaAccountRow | null> {
  const [row] = await db.select().from(stravaAccounts).where(eq(stravaAccounts.userId, userId)).limit(1);
  return row ?? null;
}

export async function markReauthRequired(userId: string): Promise<void> {
  await db.update(stravaAccounts).set({ reauthRequired: true }).where(eq(stravaAccounts.userId, userId));
}

/**
 * Gueltiger Access-Token fuer den Nutzer; erneuert ihn bei Bedarf.
 * Wirft `StravaAuthError` (und markiert die Verbindung als "neu verbinden noetig"), wenn der
 * Refresh endgueltig scheitert oder die gespeicherten Tokens unbrauchbar sind.
 */
export async function getValidAccessToken(acct: StravaAccountRow, now = Date.now()): Promise<string> {
  if (acct.reauthRequired) throw new StravaAuthError("Strava muss neu verbunden werden");
  try {
    if (acct.expiresAt.getTime() - now > REFRESH_MARGIN_MS) return decryptAccessToken(acct);
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decryptRefreshToken(acct) });
    await db
      .update(stravaAccounts)
      .set({ ...encryptTokens(acct.userId, t), expiresAt: new Date(t.expires_at * 1000) })
      .where(eq(stravaAccounts.userId, acct.userId));
    return t.access_token;
  } catch (e) {
    if (e instanceof StravaAuthError || e instanceof TokenDecryptError) {
      await markReauthRequired(acct.userId);
      throw e instanceof StravaAuthError ? e : new StravaAuthError("Gespeicherte Strava-Tokens unlesbar");
    }
    throw e;
  }
}

/**
 * Trennen: Zugriff bei Strava widerrufen (best effort) und Tokens loeschen.
 * Der Eingang bleibt erhalten (ignorierte/importierte Eintraege sollen nicht wiederkommen).
 */
export async function disconnectStrava(userId: string): Promise<void> {
  const acct = await getStravaAccount(userId);
  if (!acct) return;
  try {
    const token = await getValidAccessToken(acct);
    await fetch(`${STRAVA_OAUTH_BASE}/deauthorize`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ access_token: token }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Widerruf fehlgeschlagen (z. B. schon widerrufen): Tokens trotzdem loeschen
  }
  await deleteStravaAccount(userId);
}

export async function deleteStravaAccount(userId: string): Promise<void> {
  await db.delete(stravaAccounts).where(eq(stravaAccounts.userId, userId));
}
