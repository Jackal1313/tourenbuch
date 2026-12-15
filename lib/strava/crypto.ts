/**
 * Verschluesselung der Strava-Tokens (AES-256-GCM) und HMAC fuer den OAuth-State.
 *
 * Schluessel: `STRAVA_TOKEN_KEY` (32 Byte, base64 oder hex). Fehlt er, wird er per HKDF-SHA256
 * aus `AUTH_SECRET` abgeleitet (eigener `info`-Kontext, unabhaengig von anderen Ableitungen).
 * Achtung: Wird der Schluessel (bzw. AUTH_SECRET ohne STRAVA_TOKEN_KEY) geaendert, lassen sich
 * gespeicherte Tokens nicht mehr entschluesseln -> Nutzer muessen Strava neu verbinden.
 *
 * Format: `v1:<base64url(iv[12] | tag[16] | ciphertext)>`. Als AAD dient ein Kontext
 * (z. B. `access:<userId>`), damit Chiffrate nicht zwischen Nutzern/Feldern vertauscht werden koennen.
 */
import "server-only";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

const VERSION = "v1";

function decodeKey(raw: string): Buffer | null {
  const s = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(s)) return Buffer.from(s, "hex");
  try {
    const b = Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (b.length === 32) return b;
  } catch {
    // faellt unten durch
  }
  return null;
}

function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new Error("AUTH_SECRET fehlt (Strava-Schluessel kann nicht abgeleitet werden)");
  return secret;
}

function derive(info: string): Buffer {
  return Buffer.from(hkdfSync("sha256", authSecret(), "tourenbuch", info, 32));
}

/** 32-Byte-Schluessel fuer die Token-Verschluesselung. */
export function tokenKey(): Buffer {
  const raw = process.env.STRAVA_TOKEN_KEY;
  if (raw && raw.trim()) {
    const key = decodeKey(raw);
    if (!key) throw new Error("STRAVA_TOKEN_KEY muss 32 Byte lang sein (base64 oder 64 Hex-Zeichen)");
    return key;
  }
  return derive("strava-token-encryption-v1");
}

export function encryptToken(plain: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, ct]).toString("base64url")}`;
}

export class TokenDecryptError extends Error {
  constructor() {
    super("Strava-Token konnte nicht entschluesselt werden");
    this.name = "TokenDecryptError";
  }
}

export function decryptToken(enc: string, context: string): string {
  const [version, body] = enc.split(":", 2);
  if (version !== VERSION || !body) throw new TokenDecryptError();
  const buf = Buffer.from(body, "base64url");
  if (buf.length < 12 + 16 + 1) throw new TokenDecryptError();
  try {
    const decipher = createDecipheriv("aes-256-gcm", tokenKey(), buf.subarray(0, 12));
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new TokenDecryptError();
  }
}

// ---------------------------------------------------------------------------
// Signierte Werte (OAuth-State-Cookie)
// ---------------------------------------------------------------------------

function hmac(value: string): string {
  return createHmac("sha256", derive("strava-oauth-state-v1")).update(value).digest("base64url");
}

/** `<payload>.<signatur>`; payload ist base64url-JSON. */
export function signValue(data: unknown): string {
  const payload = Buffer.from(JSON.stringify(data), "utf8").toString("base64url");
  return `${payload}.${hmac(payload)}`;
}

/** Prueft die Signatur und liefert die Daten, sonst null. */
export function verifySignedValue<T>(signed: string | undefined | null): T | null {
  if (!signed) return null;
  const dot = signed.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = signed.slice(0, dot);
  const sig = Buffer.from(signed.slice(dot + 1));
  const expected = Buffer.from(hmac(payload));
  if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

/** Zeitkonstanter Stringvergleich. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}
