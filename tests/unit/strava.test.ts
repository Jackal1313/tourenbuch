/**
 * Strava ohne Datenbank und ohne Netz: Token-Verschluesselung, OAuth-State, Rate-Limit-Auswertung,
 * Vorauswahl/Zuordnung, Mini-Karte, Webhook-Validierung, Streams -> Trackpunkte.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canAccessStravaInboxItem } from "@/lib/authz";
import { encodePolyline } from "@/lib/gpx";
import {
  inboxSummaryFromActivity,
  isSuggestedActivity,
  polylineToSvgPath,
  tourTypeForSport,
} from "@/lib/strava/activities";
import { decryptToken, encryptToken, signValue, tokenKey, verifySignedValue } from "@/lib/strava/crypto";
import { parseImportOptions, streamsToTrackPoints, tourFieldsFromActivity } from "@/lib/strava/import";
import { authorizeUrl, createOAuthState, scopeAllowsActivities, verifyOAuthState } from "@/lib/strava/oauth";
import { budgetRetryAt, dayStart, parseRateLimitHeaders, quarterStart, retryAtFor } from "@/lib/strava/rate-limit";
import { verifySubscription, webhookEventSchema } from "@/lib/strava/webhook";

const ENV_KEYS = ["AUTH_SECRET", "STRAVA_TOKEN_KEY", "STRAVA_WEBHOOK_VERIFY_TOKEN"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  process.env.AUTH_SECRET = "unit-test-secret-0123456789abcdef";
  delete process.env.STRAVA_TOKEN_KEY;
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("Token-Verschluesselung (AES-256-GCM)", () => {
  it("verschluesselt nicht-deterministisch und entschluesselt mit gleichem Kontext", () => {
    const a = encryptToken("geheimes-token", "strava:access:u1");
    const b = encryptToken("geheimes-token", "strava:access:u1");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^v1:/);
    expect(a).not.toContain("geheimes-token");
    expect(decryptToken(a, "strava:access:u1")).toBe("geheimes-token");
  });

  it("lehnt falschen Kontext (anderer Nutzer/Feld) und Manipulation ab", () => {
    const enc = encryptToken("tok", "strava:access:u1");
    expect(() => decryptToken(enc, "strava:access:u2")).toThrow();
    expect(() => decryptToken(enc, "strava:refresh:u1")).toThrow();
    const body = Buffer.from(enc.slice(3), "base64url");
    body[body.length - 1] ^= 1;
    expect(() => decryptToken(`v1:${body.toString("base64url")}`, "strava:access:u1")).toThrow();
    expect(() => decryptToken("v0:abc", "strava:access:u1")).toThrow();
  });

  it("nutzt STRAVA_TOKEN_KEY (hex/base64), sonst HKDF aus AUTH_SECRET", () => {
    const derived = tokenKey();
    expect(derived).toHaveLength(32);
    const enc = encryptToken("x", "c");
    process.env.STRAVA_TOKEN_KEY = "11".repeat(32);
    expect(tokenKey().equals(Buffer.alloc(32, 0x11))).toBe(true);
    expect(() => decryptToken(enc, "c")).toThrow(); // anderer Schluessel
    process.env.STRAVA_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
    expect(tokenKey().equals(Buffer.alloc(32, 7))).toBe(true);
    process.env.STRAVA_TOKEN_KEY = "zu-kurz";
    expect(() => tokenKey()).toThrow(/32 Byte/);
    delete process.env.STRAVA_TOKEN_KEY;
    process.env.AUTH_SECRET = "anderes-secret-0123456789abcdef";
    expect(tokenKey().equals(derived)).toBe(false);
  });
});

describe("OAuth-State", () => {
  it("bindet State an Nutzer und Ablaufzeit", () => {
    const now = 1_700_000_000_000;
    const { state, cookie } = createOAuthState("user-a", now);
    expect(verifyOAuthState(cookie, state, "user-a", now + 1000)).toBe(true);
    expect(verifyOAuthState(cookie, state, "user-b", now + 1000)).toBe(false);
    expect(verifyOAuthState(cookie, `${state}x`, "user-a", now + 1000)).toBe(false);
    expect(verifyOAuthState(cookie, null, "user-a", now + 1000)).toBe(false);
    expect(verifyOAuthState(undefined, state, "user-a", now + 1000)).toBe(false);
    expect(verifyOAuthState(cookie, state, "user-a", now + 11 * 60_000)).toBe(false);
  });

  it("erkennt manipulierte Cookies", () => {
    const { state, cookie } = createOAuthState("user-a");
    const [payload, sig] = cookie.split(".");
    const forged = Buffer.from(JSON.stringify({ s: state, u: "user-b", e: Date.now() + 60_000 })).toString("base64url");
    expect(verifyOAuthState(`${forged}.${sig}`, state, "user-b")).toBe(false);
    expect(verifySignedValue(`${payload}.x${sig}`)).toBeNull();
    expect(verifySignedValue(signValue({ a: 1 }))).toEqual({ a: 1 });
  });

  it("baut die Autorisierungs-URL mit Scope und Callback", () => {
    const url = new URL(authorizeUrl({ clientId: "123", clientSecret: "s", appUrl: "https://tourenbuch.example" }, "st"));
    expect(url.origin + url.pathname).toBe("https://www.strava.com/oauth/authorize");
    expect(url.searchParams.get("scope")).toBe("activity:read_all");
    expect(url.searchParams.get("redirect_uri")).toBe("https://tourenbuch.example/api/strava/callback");
    expect(url.searchParams.get("state")).toBe("st");
    expect(url.toString()).not.toContain("client_secret");
  });

  it("prueft den akzeptierten Scope", () => {
    expect(scopeAllowsActivities("read,activity:read_all")).toBe(true);
    expect(scopeAllowsActivities("read,activity:read")).toBe(true);
    expect(scopeAllowsActivities("read")).toBe(false);
    expect(scopeAllowsActivities(null)).toBe(false);
  });
});

describe("Rate-Limit", () => {
  const h = (o: Record<string, string>) => new Headers(o);

  it("liest Auslastung aus allgemeinen und Lese-Headern (Maximum)", () => {
    expect(parseRateLimitHeaders(h({}))).toBeNull();
    expect(parseRateLimitHeaders(h({ "X-RateLimit-Limit": "200,2000", "X-RateLimit-Usage": "50,100" }))).toEqual({ short: 0.25, daily: 0.05 });
    const u = parseRateLimitHeaders(
      h({ "X-RateLimit-Limit": "200,2000", "X-RateLimit-Usage": "50,100", "X-ReadRateLimit-Limit": "100,1000", "X-ReadRateLimit-Usage": "90,200" }),
    )!;
    expect(u.short).toBeCloseTo(0.9);
    expect(u.daily).toBeCloseTo(0.2);
    expect(parseRateLimitHeaders(h({ "X-RateLimit-Limit": "abc", "X-RateLimit-Usage": "1,2" }))).toBeNull();
  });

  it("verschiebt ab 80 % bis zum naechsten Fenster; alte Fenster zaehlen nicht", () => {
    const now = new Date("2026-12-15T10:07:00Z");
    expect(quarterStart(now).toISOString()).toBe("2026-12-15T10:00:00.000Z");
    expect(dayStart(now).toISOString()).toBe("2026-12-15T00:00:00.000Z");
    expect(budgetRetryAt({ short: { windowStart: quarterStart(now), permille: 799 } }, now)).toBeNull();
    expect(budgetRetryAt({ short: { windowStart: quarterStart(now), permille: 800 } }, now)?.toISOString()).toBe("2026-12-15T10:15:30.000Z");
    expect(budgetRetryAt({ short: { windowStart: new Date("2026-12-15T09:45:00Z"), permille: 1000 } }, now)).toBeNull();
    expect(budgetRetryAt({ daily: { windowStart: dayStart(now), permille: 950 } }, now)?.toISOString()).toBe("2026-12-16T00:00:30.000Z");
    expect(retryAtFor("short", now) < retryAtFor("daily", now)).toBe(true);
  });
});

describe("Aktivitaeten", () => {
  it("Vorauswahl: Bergsport immer, Lauf/Rad nur ueber 300 Hm", () => {
    for (const t of ["Hike", "Walk", "TrailRun", "BackcountrySki", "NordicSki", "Snowshoe", "RockClimbing"]) {
      expect(isSuggestedActivity(t, 0)).toBe(true);
    }
    expect(isSuggestedActivity("Run", 300)).toBe(false);
    expect(isSuggestedActivity("Run", 301)).toBe(true);
    expect(isSuggestedActivity("Ride", 1200)).toBe(false);
    expect(isSuggestedActivity("MountainBikeRide", 1200)).toBe(false);
    expect(isSuggestedActivity("EBikeRide", null)).toBe(false);
    expect(isSuggestedActivity("Swim", 5000)).toBe(false);
    expect(isSuggestedActivity("WeightTraining", 0)).toBe(false);
  });

  it("ordnet Sportarten Tourtypen zu", () => {
    expect(tourTypeForSport("Hike")).toBe("mountain_hike");
    expect(tourTypeForSport("BackcountrySki")).toBe("ski_tour");
    expect(tourTypeForSport("EBikeRide")).toBe("bike");
    expect(tourTypeForSport("Kitesurf")).toBe("other");
  });

  it("baut Eingangszeilen aus der Uebersicht und verwirft Unbrauchbares", () => {
    const s = inboxSummaryFromActivity({
      id: 123,
      name: "  Zugspitze ",
      type: "Hike",
      sport_type: "Hike",
      start_date: "2026-08-01T05:30:00Z",
      distance: 21000.4,
      total_elevation_gain: 2200,
      moving_time: 30000.6,
      map: { summary_polyline: "abc" },
    })!;
    expect(s).toMatchObject({ activityId: 123, name: "Zugspitze", type: "Hike", distance: 21000.4, elevGain: 2200, movingTime: 30001, summaryPolyline: "abc" });
    expect(inboxSummaryFromActivity({ id: 1, start_date: "kaputt" })).toBeNull();
    expect(inboxSummaryFromActivity({ id: 1, name: "", start_date: "2026-01-01T00:00:00Z" })!.name).toBe("Strava-Aktivität");
  });

  it("zeichnet die Mini-Karte innerhalb der viewBox", () => {
    const poly = encodePolyline([
      { lat: 47.4, lon: 10.9 },
      { lat: 47.42, lon: 10.95 },
      { lat: 47.41, lon: 10.99 },
    ]);
    const path = polylineToSvgPath(poly)!;
    expect(path.startsWith("M")).toBe(true);
    const nums = path.match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect(Math.min(...nums)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...nums)).toBeLessThanOrEqual(64);
    expect(polylineToSvgPath(null)).toBeNull();
    expect(polylineToSvgPath("")).toBeNull();
  });
});

describe("Import-Hilfen", () => {
  it("Streams -> Trackpunkte mit absoluter Zeit; fehlende Streams -> leer", () => {
    const start = new Date("2026-08-01T05:00:00Z");
    const pts = streamsToTrackPoints(
      { latlng: { data: [[47.1, 11.1], [47.2, 11.2]] }, altitude: { data: [1000, 1100] }, time: { data: [0, 60] } },
      start,
    );
    expect(pts).toEqual([
      { lat: 47.1, lon: 11.1, ele: 1000, time: start.getTime() },
      { lat: 47.2, lon: 11.2, ele: 1100, time: start.getTime() + 60_000 },
    ]);
    expect(streamsToTrackPoints(null, start)).toEqual([]);
    expect(streamsToTrackPoints({ altitude: { data: [1] } }, start)).toEqual([]);
  });

  it("Tour-Felder ohne Track aus Summary-Daten (manuelle Aktivitaet)", () => {
    const f = tourFieldsFromActivity(
      { activityId: 99, name: "Manuell", type: "BackcountrySki", startDate: new Date("2026-02-01T23:30:00Z"), distance: 12000, elevGain: 1500.4, movingTime: 18000 },
      null,
      {},
    );
    expect(f).toMatchObject({
      title: "Manuell",
      status: "done",
      date: "2026-02-02", // Berliner Kalendertag
      type: "ski_tour",
      visibility: "private",
      distanceM: 12000,
      ascentM: 1500,
      durationS: 18000,
      track: null,
      source: "strava",
      externalId: "99",
    });
  });

  it("Import-Optionen nur aus erlaubten Werten", () => {
    expect(parseImportOptions({ tourType: "alpine", visibility: "all_users" })).toEqual({ tourType: "alpine", visibility: "all_users" });
    expect(parseImportOptions({ tourType: "drop table", visibility: "public" })).toEqual({ tourType: undefined, visibility: undefined });
  });
});

describe("Webhook", () => {
  it("validiert die Subscription nur mit richtigem Token", () => {
    process.env.STRAVA_WEBHOOK_VERIFY_TOKEN = "verify-me";
    const p = (o: Record<string, string>) => new URLSearchParams(o);
    expect(verifySubscription(p({ "hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "abc" }))).toBe("abc");
    expect(verifySubscription(p({ "hub.mode": "subscribe", "hub.verify_token": "falsch", "hub.challenge": "abc" }))).toBeNull();
    expect(verifySubscription(p({ "hub.mode": "unsubscribe", "hub.verify_token": "verify-me", "hub.challenge": "abc" }))).toBeNull();
    expect(verifySubscription(p({ "hub.mode": "subscribe", "hub.verify_token": "verify-me" }))).toBeNull();
    delete process.env.STRAVA_WEBHOOK_VERIFY_TOKEN;
    expect(verifySubscription(p({ "hub.mode": "subscribe", "hub.verify_token": "", "hub.challenge": "abc" }))).toBeNull();
  });

  it("prueft die Ereignisstruktur", () => {
    const ok = { object_type: "activity", object_id: 1, aspect_type: "create", owner_id: 2, subscription_id: 3, event_time: 1 };
    expect(webhookEventSchema.safeParse(ok).success).toBe(true);
    expect(webhookEventSchema.safeParse({ ...ok, object_type: "club" }).success).toBe(false);
    expect(webhookEventSchema.safeParse({ ...ok, owner_id: "2" }).success).toBe(false);
    expect(webhookEventSchema.safeParse({ ...ok, object_id: -1 }).success).toBe(false);
  });
});

describe("authz Strava-Eingang", () => {
  it("nur der eigene Nutzer", () => {
    expect(canAccessStravaInboxItem("a", { userId: "a" })).toBe(true);
    expect(canAccessStravaInboxItem("b", { userId: "a" })).toBe(false);
    expect(canAccessStravaInboxItem(null, { userId: "a" })).toBe(false);
  });
});
