import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const info = vi.fn();
vi.mock("sonner", () => ({ toast: { info: (m: string) => info(m) } }));

import { enableReadonly } from "@/lib/readonly-guard";

describe("Nur-Lesen-Modus", () => {
  const origFetch = vi.fn(async () => new Response("ok"));
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const html = { dataset: {} as Record<string, string> };

  beforeEach(() => {
    info.mockReset();
    origFetch.mockClear();
    for (const k of Object.keys(listeners)) delete listeners[k];
    html.dataset = {};
    vi.stubGlobal("window", { fetch: origFetch, location: { href: "http://localhost:3000/tours", origin: "http://localhost:3000" } });
    vi.stubGlobal("document", {
      documentElement: html,
      addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] ??= []).push(fn),
      removeEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] = (listeners[t] ?? []).filter((f) => f !== fn)),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("setzt data-readonly und raeumt beim Beenden auf", () => {
    const off = enableReadonly("x");
    expect(html.dataset.readonly).toBe("1");
    off();
    expect(html.dataset.readonly).toBeUndefined();
    expect((window as unknown as { fetch: unknown }).fetch).toBe(origFetch);
  });

  it("laesst GET durch, blockiert POST und Server Actions (Hinweis, kein Netzwerk)", async () => {
    enableReadonly("Wartung");
    await window.fetch("/api/health");
    await window.fetch("/tours?x=1", { headers: { RSC: "1" } });
    expect(origFetch).toHaveBeenCalledTimes(2);

    void window.fetch("/api/photos", { method: "POST" });
    void window.fetch("/tours/1", { method: "POST", headers: { "Next-Action": "abc" } });
    expect(origFetch).toHaveBeenCalledTimes(2);
    expect(info).toHaveBeenCalledWith("Wartung");
  });

  it("blockiert Formulare ausser method=get", () => {
    enableReadonly("Wartung");
    const submit = listeners.submit[0];
    const mk = (method: string | null) => ({
      target: { tagName: "FORM", getAttribute: () => method },
      preventDefault: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    });
    const post = mk(null);
    submit(post);
    expect(post.preventDefault).toHaveBeenCalled();
    const get = mk("get");
    submit(get);
    expect(get.preventDefault).not.toHaveBeenCalled();
  });
});
