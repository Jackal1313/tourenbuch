import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const check = vi.fn<(ip: string, kind: "page" | "photo") => Promise<{ ok: true } | { ok: false; retryAfterSec: number }>>();
vi.mock("@/lib/public-link-guard", () => ({ checkPublicRequest: (ip: string, kind: "page" | "photo") => check(ip, kind) }));

import { config, proxy } from "@/proxy";

const req = (path: string, init: { cookie?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`http://localhost:3000${path}`, { headers: { ...(init.cookie ? { cookie: init.cookie } : {}), ...init.headers } });
const TOKEN = "A".repeat(43);

describe("proxy: geheime Freigabe-Links", () => {
  beforeEach(() => {
    check.mockReset();
    check.mockResolvedValue({ ok: true });
  });

  it("/s/* und /api/s/* sind ohne Login erreichbar (keine Weiterleitung)", async () => {
    for (const path of [`/s/${TOKEN}`, `/s/${TOKEN}/t/abc`, `/api/s/${TOKEN}/gpx`, `/api/s/${TOKEN}/photos/abc?thumb=1`]) {
      const res = await proxy(req(path));
      expect(res.status, path).toBe(200);
      expect(res.headers.get("location"), path).toBeNull();
    }
  });

  it("Angemeldete werden auf /s nicht umgeleitet", async () => {
    const res = await proxy(req(`/s/${TOKEN}`, { cookie: "authjs.session-token=x" }));
    expect(res.headers.get("location")).toBeNull();
  });

  it("zaehlt je Client-IP; Fotos im eigenen Topf", async () => {
    await proxy(req(`/s/${TOKEN}`, { headers: { "x-forwarded-for": "198.51.100.1" } }));
    await proxy(req(`/api/s/${TOKEN}/photos/x`, { headers: { "x-forwarded-for": "198.51.100.2" } }));
    await proxy(req(`/api/s/${TOKEN}/gpx`, { headers: { "x-forwarded-for": "198.51.100.3" } }));
    expect(check.mock.calls).toEqual([
      ["198.51.100.1", "page"],
      ["198.51.100.2", "photo"],
      ["198.51.100.3", "page"],
    ]);
  });

  it("Ueberschreitung -> 429 mit Retry-After und Schutz-Headern", async () => {
    check.mockResolvedValue({ ok: false, retryAfterSec: 60 });
    const res = await proxy(req(`/s/${TOKEN}`));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin");
  });

  it("Rate-Limit-Speicher faellt aus -> nicht blockieren", async () => {
    check.mockRejectedValue(new Error("db down"));
    expect((await proxy(req(`/s/${TOKEN}`))).status).toBe(200);
  });

  it("alles andere bleibt geschuetzt: ohne Session -> /login, /login und /invite frei", async () => {
    const res = await proxy(req("/tours/abc?x=1"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    expect(new URL(res.headers.get("location")!).searchParams.get("callbackUrl")).toBe("/tours/abc?x=1");
    expect((await proxy(req("/login"))).headers.get("location")).toBeNull();
    expect((await proxy(req("/invite/abc"))).headers.get("location")).toBeNull();
    expect((await proxy(req("/tours", { cookie: "authjs.session-token=x" }))).headers.get("location")).toBeNull();
    // aehnlich benannte Pfade sind nicht oeffentlich
    expect((await proxy(req("/settings"))).status).toBe(307);
    expect((await proxy(req("/sx/abc"))).status).toBe(307);
    expect(check).not.toHaveBeenCalled();
  });

  it("Matcher deckt /api/s/* ab, /s/* faellt unter den allgemeinen Matcher", () => {
    expect(config.matcher).toContain("/api/s/:path*");
    const general = config.matcher.find((m) => m.startsWith("/(("))!;
    const re = new RegExp(`^${general}$`);
    expect(re.test(`/s/${TOKEN}`)).toBe(true);
    expect(re.test("/api/s/x")).toBe(false);
  });
});
