import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
const reachable = vi.fn<() => Promise<boolean>>();
let cookieNames: string[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ auth: () => auth() }));
vi.mock("@/lib/db-health", () => ({
  isDbReachable: () => reachable(),
  ServiceUnavailableError: class ServiceUnavailableError extends Error {},
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ has: (n: string) => cookieNames.includes(n) }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

describe("requireUser bei Datenbank-Ausfall", () => {
  beforeEach(() => {
    vi.resetModules();
    auth.mockReset().mockResolvedValue(null);
    reachable.mockReset();
    cookieNames = [];
  });

  it("Session-Cookie + DB tot: Wartungsfehler statt Login-Redirect", async () => {
    cookieNames = ["authjs.session-token"];
    reachable.mockResolvedValue(false);
    const { requireUser } = await import("@/lib/session");
    await expect(requireUser()).rejects.toBeInstanceOf(Error);
    await expect(requireUser()).rejects.not.toThrow(/REDIRECT/);
  });

  it("Session-Cookie + DB ok (Session abgelaufen): Redirect auf /login", async () => {
    cookieNames = ["__Secure-authjs.session-token"];
    reachable.mockResolvedValue(true);
    const { requireUser } = await import("@/lib/session");
    await expect(requireUser()).rejects.toThrow("REDIRECT:/login");
  });

  it("ohne Cookie: Redirect auf /login, ohne DB-Abfrage", async () => {
    const { requireUser } = await import("@/lib/session");
    await expect(requireUser()).rejects.toThrow("REDIRECT:/login");
    expect(reachable).not.toHaveBeenCalled();
  });
});
