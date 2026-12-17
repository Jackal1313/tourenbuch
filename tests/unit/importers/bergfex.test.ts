import { describe, expect, it } from "vitest";
import { findImporter, importFromUrl } from "@/lib/importers";
import { bergfex } from "@/lib/importers/bergfex";
import { fakeFetch } from "./fake-fetch";

const DE = "https://www.bergfex.at/sommer/bayern/touren/wanderung/757967,rotwand-gipfel-start-vom-spitzingsee/";
const EN = "https://www.bergfex.com/sommer/bayern/touren/bergwandern/4928546,rotwand-rundwanderung-vom-spitzingsee-aus/";
const routes = { [DE]: "bergfex/tour-757967-de.html", [EN]: "bergfex/tour-4928546-en.html" };

describe("bergfex-Importer", () => {
  it("canHandle: Tourseiten (auch .de/.com/.ch, m.), keine Listen, Druckansicht oder fremde Hosts", () => {
    const ok = (u: string) => bergfex.canHandle(new URL(u));
    expect(ok(DE)).toBe(true);
    expect(ok(EN)).toBe(true);
    expect(ok("https://www.bergfex.de/sommer/bayern/touren/wanderung/3434054,spitzingsee--rotwandkopf--rotwand--schellenberg-alm/")).toBe(true);
    expect(ok("https://m.bergfex.ch/sommer/tirol/touren/klettersteig/123,x/")).toBe(true);
    expect(ok("https://www.bergfex.at/sommer/bayern/touren/wanderung/757967/")).toBe(true);
    expect(ok("https://www.bergfex.at/sommer/bayern/touren/")).toBe(false);
    expect(ok("https://www.bergfex.at/sommer/bayern/touren/wanderung/")).toBe(false);
    expect(ok("https://www.bergfex.at/touren/print/757967")).toBe(false);
    expect(ok("https://www.bergfex.at/sommer/bayern/")).toBe(false);
    expect(ok("https://www.example.com/sommer/bayern/touren/wanderung/757967,x/")).toBe(false);
    expect(findImporter(DE)?.id).toBe("bergfex");
    expect(bergfex.label).toBe("bergfex");
  });

  it("deutsche Seite: Kennzahlen, Gipfel, Huetten, Beschreibung, Hinweise", async () => {
    const fetchFn = fakeFetch(routes);
    const tour = await bergfex.parse(new URL(DE), fetchFn);
    expect(tour).toMatchObject({
      title: "Rotwand Gipfel Start vom Spitzingsee",
      sourceUrl: DE,
      type: "hike",
      distanceM: 16_130,
      ascentM: 957,
      maxAltM: 1863,
      durationS: 5 * 3600 + 11 * 60,
      imageUrl: "https://vcdn.bergfex.at/images/resized/05/e112d9484f8d1405_242bb68f5c5f65a4.jpg",
    });
    expect(tour.description).toMatch(/^Angenehm anstrengende Wanderung über 2 sehenswerte Gipfel/);
    expect(tour.description).not.toMatch(/\.\.\.$/);
    expect(tour.peaks?.map((p) => p.name)).toEqual(["Taubenstein", "Lämpersberg", "Kirchstein", "Rotwand", "Rotwandkopf"]);
    expect(tour.huts).toEqual([{ name: "Albert-Link-Hütte" }, { name: "Rotwandhaus" }]);
    expect(tour.notes).toContain("Schwierigkeit laut bergfex: schwer, Technik 3/6, Kondition 5/6");
    expect(tour.notes).toContain("Region: Deutschland, Bayern");
    // bergfex-Stufe ist keine SAC-Stufe; kein Datum (nur Erstellungsdatum auf der Seite), kein GPX (Download nur mit Konto)
    expect(tour.difficulty).toBeUndefined();
    expect(tour.date).toBeUndefined();
    expect(tour.gpx).toBeUndefined();
    expect(fetchFn.calls).toEqual([DE]);
  });

  it("englische Seite (Zahlenformat 1,882): Bergwandern, Hoehe, Dauer", async () => {
    const tour = await bergfex.parse(new URL(EN), fakeFetch(routes));
    expect(tour).toMatchObject({
      title: "Rotwand Rundwanderung vom Spitzingsee aus",
      type: "mountain_hike",
      distanceM: 13_590,
      ascentM: 853,
      maxAltM: 1882,
      durationS: 3 * 3600 + 48 * 60,
    });
    expect(tour.notes).toContain("Schwierigkeit laut bergfex: mittel");
    expect(tour.description).toMatch(/^Sehr schöner/);
  });

  it("importFromUrl nutzt den Importer; 404 und Sperre werden gemeldet", async () => {
    const r = await importFromUrl(DE, { fetchFn: fakeFetch(routes) });
    expect(r.importerId).toBe("bergfex");
    expect(r.warnings).toEqual([]);
    await expect(bergfex.parse(new URL(DE), fakeFetch({}))).rejects.toMatchObject({ code: "http_error" });
    await expect(bergfex.parse(new URL(DE), fakeFetch({ [DE]: { status: 403, body: "" } }))).rejects.toMatchObject({ code: "blocked_by_site" });
    const challenge = "<!DOCTYPE html><html><head><title>Just a moment...</title></head><body></body></html>";
    await expect(bergfex.parse(new URL(DE), fakeFetch({ [DE]: { status: 403, body: challenge } }))).rejects.toMatchObject({ code: "blocked_by_site" });
  });
});
