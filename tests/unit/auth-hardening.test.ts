import { describe, expect, it } from "vitest";
import { pickClientIp } from "@/lib/client-ip";
import { normalizeLoginIdentifier } from "@/lib/invite-token";
import { authUrlFromAppUrl, pinMagicLinkOrigin } from "@/lib/magic-link";

const hdrs = (h: Record<string, string>) => new Headers(h);

describe("Magic Link: Host-Header-Poisoning", () => {
  const app = "https://tourenbuch.example.org";

  it("AUTH_URL ist nur der Origin von APP_URL", () => {
    expect(authUrlFromAppUrl("https://tourenbuch.example.org/irgendwo/")).toBe(app);
    expect(authUrlFromAppUrl(undefined)).toBe("http://localhost:3000");
  });

  it("schreibt Link mit vergiftetem Host auf APP_URL um", () => {
    const poisoned =
      "http://evil.attacker.test/api/auth/callback/nodemailer?callbackUrl=http%3A%2F%2Fevil.attacker.test%2Ftours%3Fx%3D1&token=abc&email=a%40b.de";
    const u = new URL(pinMagicLinkOrigin(poisoned, app));
    expect(u.origin).toBe(app);
    expect(u.pathname).toBe("/api/auth/callback/nodemailer");
    expect(u.searchParams.get("token")).toBe("abc");
    expect(u.searchParams.get("email")).toBe("a@b.de");
    expect(u.searchParams.get("callbackUrl")).toBe(`${app}/tours?x=1`);
  });

  it("laesst korrekte Links unveraendert und entschaerft protokollrelative Ziele", () => {
    const ok = `${app}/api/auth/callback/nodemailer?callbackUrl=${encodeURIComponent(`${app}/tours`)}&token=t`;
    expect(pinMagicLinkOrigin(ok, app)).toBe(ok);
    const tricky = `${app}/api/auth/callback/nodemailer?callbackUrl=${encodeURIComponent("https://x.de//evil.test/p")}`;
    expect(new URL(new URL(pinMagicLinkOrigin(tricky, app)).searchParams.get("callbackUrl")!).origin).toBe(app);
  });
});

describe("Client-IP je Deployment", () => {
  const spoof = { "cf-connecting-ip": "6.6.6.6", "x-real-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.7, 2.2.2.2" };

  it("Vercel: x-vercel-forwarded-for, cf-connecting-ip wird ignoriert", () => {
    expect(pickClientIp(hdrs({ ...spoof, "x-vercel-forwarded-for": "3.3.3.3" }), { VERCEL: "1" })).toBe("3.3.3.3");
    expect(pickClientIp(hdrs(spoof), { VERCEL: "1" })).toBe("1.1.1.1");
  });

  it("cf-connecting-ip nur mit TRUST_CF_IP", () => {
    expect(pickClientIp(hdrs(spoof), { TRUST_CF_IP: "1" })).toBe("6.6.6.6");
    expect(pickClientIp(hdrs(spoof), {})).not.toBe("6.6.6.6");
  });

  it("x-real-ip nur mit VERCEL oder TRUST_PROXY_IP", () => {
    expect(pickClientIp(hdrs(spoof), { TRUST_PROXY_IP: "1" })).toBe("1.1.1.1");
    expect(pickClientIp(hdrs(spoof), { TRUST_PROXY_IP: "true" })).toBe("1.1.1.1");
    expect(pickClientIp(hdrs(spoof), {})).toBe("2.2.2.2");
    expect(pickClientIp(hdrs({ "x-real-ip": "1.1.1.1" }), {})).toBe("unknown");
    expect(pickClientIp(hdrs({ "x-real-ip": "1.1.1.1" }), { TRUST_CF_IP: "1" })).toBe("unknown");
  });

  it("letzter x-forwarded-for-Eintrag bzw. unknown", () => {
    expect(pickClientIp(hdrs({ "x-forwarded-for": "6.6.6.7, 2.2.2.2" }), {})).toBe("2.2.2.2");
    expect(pickClientIp(hdrs({ "x-forwarded-for": "6.6.6.7, 2.2.2.2" }), { TRUST_PROXY_IP: "1" })).toBe("2.2.2.2");
    expect(pickClientIp(hdrs({}), {})).toBe("unknown");
  });
});

describe("normalizeLoginIdentifier", () => {
  it("normalisiert einfache Adressen", () => {
    expect(normalizeLoginIdentifier("  Tim.Example@GMail.com ")).toBe("tim.example@gmail.com");
    expect(normalizeLoginIdentifier("a+tag@sub.example.de")).toBe("a+tag@sub.example.de");
  });

  it.each([
    "a@b.de,c@d.de",
    "a@b.de;c@d.de",
    "a@b.de c@d.de",
    "Name <a@b.de>",
    '"a"@b.de',
    "a@b@c.de",
    "a@b.de\r\nBcc: x@y.de",
    "a@localhost",
    "@b.de",
    "a@",
    "",
    "a＠b.de,c@d.de", // Vollbreiten-@ (NFKC) + Komma
  ])("lehnt %j ab", (v) => expect(() => normalizeLoginIdentifier(v)).toThrow());
});
