import { describe, expect, it } from "vitest";
import { generateInviteToken, hashInviteToken, inviteExpiry, inviteStatus, normalizeEmail } from "@/lib/invite-token";

describe("Einladungs-Token", () => {
  it("Token sind zufaellig und lang, Hash ist deterministisch", () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashInviteToken(a)).toBe(hashInviteToken(a));
    expect(hashInviteToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(a)).not.toContain(a);
  });

  it("E-Mail-Normalisierung", () => {
    expect(normalizeEmail("  Tim.Example@GMail.com ")).toBe("tim.example@gmail.com");
  });

  it("Status", () => {
    const now = new Date("2026-01-10T00:00:00Z");
    const expiresAt = inviteExpiry(new Date("2026-01-05T00:00:00Z"));
    expect(expiresAt.toISOString()).toBe("2026-01-12T00:00:00.000Z");
    expect(inviteStatus({ expiresAt, usedAt: null, revokedAt: null }, now)).toBe("open");
    expect(inviteStatus({ expiresAt, usedAt: now, revokedAt: null }, now)).toBe("used");
    expect(inviteStatus({ expiresAt, usedAt: null, revokedAt: now }, now)).toBe("revoked");
    expect(inviteStatus({ expiresAt, usedAt: null, revokedAt: null }, new Date("2026-01-13T00:00:00Z"))).toBe("expired");
  });
});
