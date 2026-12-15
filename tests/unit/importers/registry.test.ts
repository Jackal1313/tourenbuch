import { describe, expect, it } from "vitest";
import { findImporter, IMPORTERS, importFromUrl, sanitizeImportedTour, toUrl } from "@/lib/importers";
import { ImportError } from "@/lib/importers/errors";
import type { Importer } from "@/lib/types";
import { fakeFetch } from "./fake-fetch";

const site = (over: Partial<Importer> = {}): Importer => ({
  id: "beispiel",
  label: "Beispiel",
  canHandle: (u) => u.hostname.endsWith("beispiel.de"),
  parse: async (u) => ({ title: "  Tour   X ", sourceUrl: u.href, distanceM: 12_000, difficulty: [{ scale: "sac_hiking", grade: "T9" }, { scale: "sac_hiking", grade: "T2" }] }),
  ...over,
});
const og = IMPORTERS.find((i) => i.id === "opengraph")!;

describe("Registry", () => {
  it("hat opengraph als letzten Eintrag und eindeutige Kennungen", () => {
    expect(IMPORTERS[IMPORTERS.length - 1]!.id).toBe("opengraph");
    expect(new Set(IMPORTERS.map((i) => i.id)).size).toBe(IMPORTERS.length);
    for (const i of IMPORTERS) expect(i.label).toBeTruthy();
  });

  it("findImporter nimmt den ersten Treffer", () => {
    expect(findImporter("https://www.beispiel.de/t", [site(), og])?.id).toBe("beispiel");
    expect(findImporter("https://anders.de/t", [site(), og])?.id).toBe("opengraph");
  });

  it("toUrl ergaenzt https und lehnt Muell ab", () => {
    expect(toUrl("example.com/x").href).toBe("https://example.com/x");
    expect(() => toUrl("")).toThrow(ImportError);
    expect(() => toUrl("javascript:alert(1)")).toThrow(ImportError);
  });

  it("importFromUrl bereinigt das Ergebnis (Titel, ungueltige Grade)", async () => {
    const r = await importFromUrl("https://www.beispiel.de/t", { importers: [site(), og], fetchFn: fakeFetch({}) });
    expect(r.importerId).toBe("beispiel");
    expect(r.tour.title).toBe("Tour X");
    expect(r.tour.difficulty).toEqual([{ scale: "sac_hiking", grade: "T2" }]);
  });

  it("faellt bei parse_failed auf OpenGraph zurueck (mit Warnung)", async () => {
    const failing = site({ parse: async () => { throw new ImportError("parse_failed", "Seite hat ein neues Layout."); } });
    const fetchFn = fakeFetch({ "https://www.beispiel.de/t": { body: '<title>Rueckfall</title><meta property="og:title" content="Rückfall-Titel">' } });
    const r = await importFromUrl("https://www.beispiel.de/t", { importers: [failing, og], fetchFn });
    expect(r.importerId).toBe("opengraph");
    expect(r.tour.title).toBe("Rückfall-Titel");
    expect(r.warnings[0]).toContain("Beispiel");
  });

  it("reicht Netzfehler durch und verpackt unerwartete Fehler", async () => {
    const down = site({ parse: async () => { throw new ImportError("unreachable", "Nicht erreichbar."); } });
    await expect(importFromUrl("https://www.beispiel.de/t", { importers: [down, og], fetchFn: fakeFetch({}) })).rejects.toMatchObject({ code: "unreachable" });
    const bug = site({ parse: async () => { throw new TypeError("kaputt"); }, id: "x" });
    const fetchFn = fakeFetch({ "https://www.beispiel.de/t": { body: '<title>T</title>' } });
    const r = await importFromUrl("https://www.beispiel.de/t", { importers: [bug, og], fetchFn });
    expect(r.importerId).toBe("opengraph");
  });

  it("sanitizeImportedTour verwirft Unbrauchbares", () => {
    const t = sanitizeImportedTour({ title: "T", sourceUrl: "https://a.de", date: "2024-13-40", distanceM: -5, ascentM: 1200.4, type: "bogus" as never, peaks: [{ name: " " }, { name: "Gipfel", route: " Nordgrat " }] }, "https://a.de");
    expect(t).toEqual({ title: "T", sourceUrl: "https://a.de", ascentM: 1200, peaks: [{ name: "Gipfel", route: "Nordgrat" }] });
  });
});
