import { describe, expect, it } from "vitest";
import { importFromUrl } from "@/lib/importers";
import { hoehenrausch } from "@/lib/importers/hoehenrausch";
import { fakeFetch } from "./fake-fetch";

const BASE = "https://www.hoehenrausch.de";
const ROTWAND = `${BASE}/berge/rotwand/`;
const SKI = `${BASE}/berge/wetterkreuzspitze/hochfuegen/skitour/`;
const KS = `${BASE}/berge/pisciadu-klettersteig/`;

const routes = {
  [ROTWAND]: "hoehenrausch/rotwand.html",
  [`${BASE}/berge/rotwand/gps-track/rotwand.gpx`]: "hoehenrausch/rotwand.gpx",
  [SKI]: "hoehenrausch/wetterkreuzspitze-skitour.html",
  [`${BASE}/berge/wetterkreuzspitze/hochfuegen/skitour/gps-track/wetterkreuzspitze-hochfuegen.gpx`]: "hoehenrausch/wetterkreuzspitze-hochfuegen.gpx",
  [KS]: "hoehenrausch/pisciadu-klettersteig.html",
  [`${BASE}/berge/pisciadu-klettersteig/gps-track/pisciadu.gpx`]: "hoehenrausch/pisciadu.gpx",
};

describe("hoehenrausch-Importer", () => {
  it("canHandle: nur Tourseiten unter /berge/", () => {
    const ok = (u: string) => hoehenrausch.canHandle(new URL(u));
    expect(ok(ROTWAND)).toBe(true);
    expect(ok(SKI)).toBe(true);
    expect(ok("https://hoehenrausch.de/berge/pisciadu-klettersteig")).toBe(true);
    expect(ok(`${BASE}/`)).toBe(false);
    expect(ok(`${BASE}/berge/`)).toBe(false);
    expect(ok(`${BASE}/wandern/kinder/priener-huette`)).toBe(true);
    expect(ok(`${BASE}/wandern/kinder/`)).toBe(false);
    expect(ok(`${BASE}/huetten/rotwandhaus/`)).toBe(false);
    expect(ok(`${BASE}/berge/rotwand/gps-track/`)).toBe(false);
    expect(ok(`${BASE}/berge/rotwand/gipfelbuch.php`)).toBe(false);
    expect(ok("https://www.example.com/berge/rotwand/")).toBe(false);
  });

  it("Bergwanderung (Rotwand): Kennzahlen, Gipfel, Huette, Startpunkt, GPX", async () => {
    const fetchFn = fakeFetch(routes);
    const tour = await hoehenrausch.parse(new URL(ROTWAND), fetchFn);
    expect(tour).toMatchObject({
      title: "Rotwand",
      sourceUrl: ROTWAND,
      type: "mountain_hike",
      difficulty: [{ scale: "sac_hiking", grade: "T2" }],
      distanceM: 14_200,
      ascentM: 800,
      descentM: 800,
      maxAltM: 1884,
      durationS: 5 * 3600,
      peaks: [{ name: "Rotwand", route: "Spitzingsee (1085 m) - Rotwandhaus (1737 m) - Rotwand (1884 m)" }],
      huts: [{ name: "Rotwandhaus" }],
      startPoint: { lat: 47.66197946, lon: 11.88816835 },
      imageUrl: `${BASE}/berge/rotwand/highlight-1024.jpg`,
    });
    expect(tour.date).toBeUndefined();
    expect(tour.description).toMatch(/^Rotwand am Spitzingsee im Mangfallgebirge/);
    expect(tour.notes).toMatch(/^Insgesamt mittelschwierige Bergwanderung/);
    expect(tour.gpx).toContain("<trkpt");
    expect(fetchFn.calls).toEqual([ROTWAND, `${BASE}/berge/rotwand/gps-track/rotwand.gpx`]);
  });

  it("Skitour: Datum, Zeit als Summe, keine erfundene Schwierigkeit", async () => {
    const tour = await hoehenrausch.parse(new URL(SKI), fakeFetch(routes));
    expect(tour).toMatchObject({
      title: "Wetterkreuzspitze als Skitour",
      type: "ski_tour",
      date: "2025-01-18",
      distanceM: 8700,
      ascentM: 780,
      descentM: 780,
      maxAltM: 2256,
      durationS: 3 * 3600 + 45 * 60,
      startPoint: { lat: 47.26955652, lon: 11.77620649 },
      imageUrl: `${BASE}/berge/wetterkreuzspitze/hochfuegen/skitour/highlight-1024.jpg`,
    });
    expect(tour.difficulty).toBeUndefined();
    expect(tour.peaks?.[0]?.name).toBe("Wetterkreuzspitze");
    expect(tour.huts).toEqual([{ name: "Keglalm Mittelleger" }, { name: "Keglalm Hochleger" }]);
    expect(tour.gpx).toContain("<trkpt");
  });

  it("Klettersteig: Grad C, Typ via_ferrata, Huette, Datum", async () => {
    const tour = await hoehenrausch.parse(new URL(KS), fakeFetch(routes));
    expect(tour).toMatchObject({
      title: "Cima Pisciadù über den Pisciadù-Klettersteig",
      type: "via_ferrata",
      difficulty: [{ scale: "via_ferrata", grade: "C" }],
      date: "2016-09-19",
      distanceM: 7100,
      ascentM: 530,
      maxAltM: 2985,
      durationS: 6 * 3600 + 30 * 60,
      huts: [{ name: "Pisciadùhütte" }],
      startPoint: { lat: 46.54709816, lon: 11.82064533 },
    });
    expect(tour.peaks?.[0]?.name).toBe("Cima Pisciadù");
    expect(tour.gpx).toContain("<trkpt");
  });

  it("liefert die Tour auch ohne erreichbares GPX", async () => {
    const tour = await hoehenrausch.parse(new URL(ROTWAND), fakeFetch({ [ROTWAND]: routes[ROTWAND] }));
    expect(tour.title).toBe("Rotwand");
    expect(tour.gpx).toBeUndefined();
  });

  it("importFromUrl waehlt den Importer", async () => {
    const r = await importFromUrl(ROTWAND, { fetchFn: fakeFetch(routes) });
    expect(r.importerId).toBe("hoehenrausch");
    expect(r.importerLabel).toBe("hoehenrausch.de");
    expect(r.tour.distanceM).toBe(14_200);
    expect(r.warnings).toEqual([]);
  });

  it("404 -> ImportError", async () => {
    await expect(hoehenrausch.parse(new URL(`${BASE}/berge/gibtsnicht/`), fakeFetch({}))).rejects.toMatchObject({ code: "http_error" });
  });
});
