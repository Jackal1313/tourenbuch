/**
 * Rate-Limit fuer die oeffentlichen Link-Pfade (`/s/*`, `/api/s/*`), je Client-IP.
 * - Aufrufe: 60 pro Minute (Fotos/Vorschaubilder eigener Topf, 300 pro Minute, weil eine Galerie viele
 *   Bilder auf einmal laedt).
 * - Fehlgeschlagene Tokens (unbekannt, abgelaufen, widerrufen, kaputt): 20 pro Stunde. Wer das Limit
 *   erreicht hat, bekommt bis zum Ende des Fensters 429, auch mit gueltigem Token.
 * Die Pruefung laeuft im Proxy (`proxy.ts`, einzige Stelle, die fuer Seiten einen 429-Status setzen
 * kann); bei unbekannter IP ("unknown") entfaellt der Fehlversuch-Lockout. Das Zaehlen der Fehlversuche in den Seiten/Routen (`recordFailedToken`).
 */
import { hit, underLimit, type RateLimitRule } from "./rate-limit";

/** Platzhalter von `pickClientIp`, wenn keine vertrauenswuerdige IP ermittelbar ist. */
const UNKNOWN_IP = "unknown";

export const PUBLIC_PAGE_LIMIT = 60;
export const PUBLIC_PAGE_WINDOW_SEC = 60;
export const PUBLIC_PHOTO_LIMIT = 300;
export const PUBLIC_FAIL_LIMIT = 20;
export const PUBLIC_FAIL_WINDOW_SEC = 3600;

const pageRule = (ip: string): RateLimitRule => ({ key: `s:req:${ip}`, limit: PUBLIC_PAGE_LIMIT, windowSec: PUBLIC_PAGE_WINDOW_SEC });
const photoRule = (ip: string): RateLimitRule => ({ key: `s:img:${ip}`, limit: PUBLIC_PHOTO_LIMIT, windowSec: PUBLIC_PAGE_WINDOW_SEC });
const failRule = (ip: string): RateLimitRule => ({ key: `s:fail:${ip}`, limit: PUBLIC_FAIL_LIMIT, windowSec: PUBLIC_FAIL_WINDOW_SEC });

/** Zaehlt einen Aufruf. `retryAfterSec` bei Ueberschreitung (vereinfacht: ganzes Fenster). */
export async function checkPublicRequest(ip: string, kind: "page" | "photo"): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  // Unbekannte IP: Fehlversuch-Lockout ueberspringen (wuerde sonst alle Nutzer gemeinsam sperren); 60/min gilt weiter
  if (ip !== UNKNOWN_IP && !(await underLimit(failRule(ip)))) return { ok: false, retryAfterSec: PUBLIC_FAIL_WINDOW_SEC };
  const rule = kind === "photo" ? photoRule(ip) : pageRule(ip);
  if (!(await hit(rule))) return { ok: false, retryAfterSec: rule.windowSec };
  return { ok: true };
}

/** Fehlversuch (ungueltiger Token) zaehlen. */
export async function recordFailedToken(ip: string): Promise<void> {
  if (ip === UNKNOWN_IP) return;
  await hit(failRule(ip));
}
