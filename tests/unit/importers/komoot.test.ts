import { describe, expect, it } from "vitest";
import { ImportError } from "@/lib/importers/errors";
import { importFromUrl } from "@/lib/importers";
import { komoot, tourFromKomoot } from "@/lib/importers/komoot";
import { fakeFetch } from "./fake-fetch";

const API = "https://api.komoot.de/v007";
const REC = "https://www.komoot.com/de-de/tour/893664573";
const PLAN = "https://www.komoot.com/tour/3065006692";

const recRoutes = {
  [`${API}/tours/893664573?_embedded=coordinates,timeline`]: "komoot/api-recorded-893664573.json",
  [`${API}/activities/893664573`]: "komoot/activity-893664573.json",
  [`${API}/activities/893664573/comments/?direction=ASC`]: "komoot/comments-893664573.json",
};
const planRoutes = {
  [`${API}/tours/3065006692?_embedded=coordinates,timeline`]: "komoot/api-planned-3065006692.json",
  [`${API}/activities/3065006692`]: "komoot/activity-3065006692.json",
  [`${API}/activities/3065006692/comments/?direction=ASC`]: "komoot/comments-3065006692.json",
};

describe("komoot-Importer", () => {
  it("canHandle: Tourseiten, Sprachpfad, Kurzlink; sonst nicht", () => {
    for (const u of [
      "https://www.komoot.com/tour/123",
      "https://www.komoot.com/de-de/tour/123",
      "https://komoot.de/tour/123",
      "https://komoot.com/tour/123?share_token=abc",
    ]) expect(komoot.canHandle(new URL(u))).toBe(true);
    for (const u of ["https://www.komoot.com/discover/Berlin", "https://www.komoot.com/tour/abc", "https://example.com/tour/123", "https://www.komoot.com/user/1/tours"])
      expect(komoot.canHandle(new URL(u))).toBe(false);
  });

  it("liest aufgezeichnete Tour ueber die API (Kennzahlen, Datum, GPX, Beschreibung, Bild)", async () => {
    const fetchFn = fakeFetch(recRoutes);
    const tour = await komoot.parse(new URL(REC), fetchFn);
    expect(tour).toMatchObject({
      title: "Vom Watzmannhaus zum Watzmanngipfel",
      sourceUrl: REC,
      date: "2022-08-19",
      type: "hike",
      distanceM: 3585,
      ascentM: 549,
      descentM: 516,
      durationS: 13502,
      maxAltM: 2522,
      startPoint: { lat: 47.571196, lon: 12.93403 },
    });
    expect(tour.description).toMatch(/^Vom Watzmannhaus stiegen wir/);
    expect(tour.imageUrl).toMatch(/^https:\/\/d2exd72xrrp1s7\.cloudfront\.net\/.*width=1024&height=768&crop=false$/);
    expect(tour.gpx).toContain("<trkpt");
    expect(tour.gpx).toContain('lat="47.571196"');
    expect(tour.difficulty).toBeUndefined();
    expect(fetchFn.calls[0]).toBe(`${API}/tours/893664573?_embedded=coordinates,timeline`);
  });

  it("geplante Tour: kein Datum, Stufe als Schwierigkeit, Beschreibung aus Kommentar des Erstellers, Huetten", async () => {
    const tour = await komoot.parse(new URL(PLAN), fakeFetch(planRoutes));
    expect(tour).toMatchObject({ title: "Durch die Wimbachklamm und zum Wimbachschloss", type: "hike", distanceM: 8859, ascentM: 317, descentM: 317, durationS: 9733, maxAltM: 947 });
    expect(tour.date).toBeUndefined();
    expect(tour.difficulty).toEqual([{ scale: "sac_hiking", grade: "T2" }]);
    expect(tour.description).toMatch(/^In Ramsau bei Berchtesgaden wartet/);
  });

  it("gibt share_token an die API weiter und behaelt ihn in sourceUrl", async () => {
    const url = "https://komoot.com/tour/893664573?share_token=abc123";
    const fetchFn = fakeFetch({ [`${API}/tours/893664573?_embedded=coordinates,timeline&share_token=abc123`]: "komoot/api-recorded-893664573.json" });
    const tour = await komoot.parse(new URL(url), fetchFn);
    expect(tour.title).toBe("Vom Watzmannhaus zum Watzmanngipfel");
    expect(tour.sourceUrl).toBe(url);
  });

  it("faellt auf den in die Seite eingebetteten Zustand zurueck", async () => {
    const fetchFn = fakeFetch({ [`${API}/tours/893664573?_embedded=coordinates,timeline`]: { status: 500, body: "" }, [REC]: "komoot/tour-recorded-893664573.html" });
    const tour = await komoot.parse(new URL(REC), fetchFn);
    expect(tour).toMatchObject({ title: "Vom Watzmannhaus zum Watzmanngipfel", date: "2022-08-19", distanceM: 3585, ascentM: 549, maxAltM: 2522 });
    expect(tour.description).toMatch(/^Vom Watzmannhaus stiegen wir/);
    expect(tour.gpx).toContain("<trkpt");
  });

  it("private Tour (403) ohne Token -> unsupported mit deutscher Meldung", async () => {
    const fetchFn = fakeFetch({ [`${API}/tours/1500000002?_embedded=coordinates,timeline`]: { status: 403, body: '{"status":403}' } });
    const err = await komoot.parse(new URL("https://www.komoot.com/tour/1500000002"), fetchFn).catch((e) => e);
    expect(err).toBeInstanceOf(ImportError);
    expect(err.code).toBe("unsupported");
    expect(err.message).toMatch(/privat/);
  });

  it("unbekannte Tour (404) -> http_error", async () => {
    const err = await komoot.parse(new URL("https://www.komoot.com/tour/999999999999"), fakeFetch({})).catch((e) => e);
    expect(err).toBeInstanceOf(ImportError);
    expect(err.code).toBe("http_error");
  });

  it("Gipfel und Huetten aus Hervorhebungen, Sportart-Zuordnung", () => {
    const t = tourFromKomoot(
      {
        name: "Runde",
        type: "tour_planned",
        sport: "mountaineering",
        _embedded: {
          timeline: {
            _embedded: {
              items: [
                { _embedded: { reference: { name: "Hochstaufen", category: "summit" } } },
                { _embedded: { reference: { name: "Reichenhaller Haus", category: "hut" } } },
                { _embedded: { reference: { name: "Aussicht", category: "viewpoint" } } },
              ],
            },
          },
        },
      },
      {},
      "https://www.komoot.com/tour/1",
    );
    expect(t).toMatchObject({ type: "mountain_hike", peaks: [{ name: "Hochstaufen" }], huts: [{ name: "Reichenhaller Haus" }] });
    expect(tourFromKomoot({ name: "x", sport: "mtb_advanced" }, {}, "u").type).toBe("bike");
    expect(tourFromKomoot({ name: "x", sport: "skitour" }, {}, "u").type).toBe("ski_tour");
    expect(tourFromKomoot({ name: "x", sport: "jogging" }, {}, "u").type).toBe("trail_run");
  });

  it("importFromUrl nutzt den Komoot-Importer", async () => {
    const r = await importFromUrl(REC, { fetchFn: fakeFetch(recRoutes) });
    expect(r.importerId).toBe("komoot");
    expect(r.importerLabel).toBe("Komoot");
    expect(r.tour.distanceM).toBe(3585);
  });

  it("importFromUrl: private Tour faellt auf OpenGraph zurueck (Warnung)", async () => {
    const fetchFn = fakeFetch({
      [`${API}/tours/1500000002?_embedded=coordinates,timeline`]: { status: 403, body: "{}" },
      "https://www.komoot.com/tour/1500000002": { body: '<html><head><meta property="og:title" content="Privat | Komoot"></head></html>' },
    });
    const r = await importFromUrl("https://www.komoot.com/tour/1500000002", { fetchFn });
    expect(r.importerId).toBe("opengraph");
    expect(r.warnings[0]).toMatch(/privat/);
  });
});
