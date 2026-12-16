import { describe, expect, it } from "vitest";
import { findImporter, IMPORTERS, importFromUrl, importerSite, supportedSites } from "@/lib/importers";
import { ImportError } from "@/lib/importers/errors";
import { eventFromError, eventFromResult } from "@/lib/importers/events";
import type { Importer } from "@/lib/types";
import { fakeFetch } from "./fake-fetch";

describe("unterstuetzte Seiten", () => {
  it("listet alle Site-Importer mit Label, ohne OpenGraph", () => {
    const sites = supportedSites();
    expect(sites.map((s) => s.id)).not.toContain("opengraph");
    expect(sites.length).toBe(IMPORTERS.length - 1);
    expect(sites.map((s) => s.id)).toEqual(expect.arrayContaining(["komoot", "bergtour-online", "hoehenrausch", "tourentipp", "bergfex", "bergsteigen", "hikr", "alpenvereinaktiv", "outdooractive"]));
    for (const s of sites) expect(s.label).toBeTruthy();
  });
});

describe("Parser-Ueberwachung: Ereignisse", () => {
  it("importerSite: OpenGraph/unbekannt = other", () => {
    expect(importerSite("komoot")).toBe("komoot");
    expect(importerSite("opengraph")).toBe("other");
    expect(importerSite(undefined)).toBe("other");
  });

  it("Erfolg eines Site-Importers", () => {
    expect(eventFromResult({ importerId: "komoot" })).toEqual({ site: "komoot", ok: true, errorCode: null });
    expect(eventFromResult({ importerId: "opengraph" })).toEqual({ site: "other", ok: true, errorCode: null });
  });

  it("OpenGraph-Rueckfall nach Parserfehler zaehlt als Fehler der Seite", () => {
    expect(eventFromResult({ importerId: "opengraph", fallbackFrom: { importerId: "komoot", code: "parse_failed" } })).toEqual({
      site: "komoot",
      ok: false,
      errorCode: "parse_failed",
    });
  });

  it("Fehler: zustaendiger Importer bzw. other; Tippfehler und Sperre ohne Ereignis", () => {
    expect(eventFromError(new URL("https://www.komoot.com/tour/1"), new ImportError("http_error", "x"))).toEqual({ site: "komoot", ok: false, errorCode: "http_error" });
    expect(eventFromError(new URL("https://beispiel.example/x"), new ImportError("unreachable", "x"))).toEqual({ site: "other", ok: false, errorCode: "unreachable" });
    expect(eventFromError(null, new ImportError("invalid_url", "x"))).toBeNull();
    expect(eventFromError(new URL("http://127.0.0.1/"), new ImportError("blocked", "x"))).toBeNull();
  });

  it("importFromUrl meldet den Rueckfall in fallbackFrom (ohne URL)", async () => {
    const site: Importer = {
      id: "beispiel",
      label: "Beispiel",
      canHandle: (u) => u.hostname.endsWith("beispiel.de"),
      parse: async () => {
        throw new ImportError("parse_failed", "kaputt");
      },
    };
    const og = IMPORTERS.find((i) => i.id === "opengraph")!;
    const html = '<html><head><meta property="og:title" content="Titel"></head><body></body></html>';
    const r = await importFromUrl("https://www.beispiel.de/t", { importers: [site, og], fetchFn: fakeFetch({ "https://www.beispiel.de/t": { body: html } }) });
    expect(r.importerId).toBe("opengraph");
    expect(r.fallbackFrom).toEqual({ importerId: "beispiel", code: "parse_failed" });
    expect(eventFromResult(r)).toEqual({ site: "beispiel", ok: false, errorCode: "parse_failed" });
    expect(findImporter("https://www.beispiel.de/t", [site, og])?.id).toBe("beispiel");
  });
});
