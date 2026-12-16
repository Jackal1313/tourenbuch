import { describe, expect, it } from "vitest";
import { findImporter, importFromUrl } from "@/lib/importers";
import { bergsteigen } from "@/lib/importers/bergsteigen";
import { fakeFetch } from "./fake-fetch";

const BASE = "https://www.bergsteigen.com";
const BUIN = `${BASE}/touren/hochtour/piz-buin-normalweg/`;
const BUCHSTEIN = `${BASE}/touren/klettern/grosser-buchstein-normalweg/`;
const BUIN_GPX = `${BASE}/fileadmin/userdaten/import/tracks/gpx/piz_buin.gpx`;
const routes = {
  [BUIN]: "bergsteigen/piz-buin-normalweg.html",
  [BUIN_GPX]: { file: "bergsteigen/piz_buin.gpx" },
  [BUCHSTEIN]: "bergsteigen/grosser-buchstein-normalweg.html",
};

describe("bergsteigen.com-Importer", () => {
  it("canHandle: Tourseiten, nicht Listen/PDF/andere Hosts", () => {
    const ok = (u: string) => bergsteigen.canHandle(new URL(u));
    expect(ok(BUIN)).toBe(true);
    expect(ok(BUCHSTEIN)).toBe(true);
    expect(ok("https://bergsteigen.com/touren/skitour/wallerberg-und-gerstberg-von-st-ulrich")).toBe(true);
    expect(ok("https://m.bergsteigen.com/touren/klettersteig/x/")).toBe(true);
    expect(ok(`${BASE}/touren/pdf/piz-buin-normalweg/`)).toBe(false);
    expect(ok(`${BASE}/touren/hochtour/`)).toBe(false);
    expect(ok(`${BASE}/`)).toBe(false);
    expect(ok("https://www.example.com/touren/hochtour/x/")).toBe(false);
    expect(findImporter(BUIN)?.id).toBe("bergsteigen");
    expect(bergsteigen.label).toBe("bergsteigen.com");
  });

  it("Hochtour: Kennzahlen, Schwierigkeit, Gipfel, Huette, Startpunkt, GPX", async () => {
    const fetchFn = fakeFetch(routes);
    const tour = await bergsteigen.parse(new URL(BUIN), fetchFn);
    expect(tour).toMatchObject({
      title: "Piz Buin Normalweg",
      sourceUrl: BUIN,
      type: "alpine",
      difficulty: [{ scale: "sac_alpine", grade: "WS+" }],
      peaks: [{ name: "Großer Piz Buin" }],
      maxAltM: 3312,
      ascentM: 1750,
      durationS: 8 * 3600 + 30 * 60,
      huts: [{ name: "Wiesbadner Hütte" }],
      startPoint: { lat: 46.9185826, lon: 10.09667619 },
      imageUrl: `${BASE}/fileadmin/userdaten/import/fotos/img_2596.jpg`,
    });
    expect(tour.description).toMatch(/^Der Große Piz Buin ist der höchste Berg Vorarlbergs/);
    expect(tour.notes).toContain("Region: Österreich / Vorarlberg, Silvretta");
    expect(tour.notes).toContain("Ausgangspunkt: Bielerhöhe (2037 m)");
    expect(tour.notes).toContain("Route: Von der Bielerhöhe");
    expect(tour.notes).not.toMatch(/Wissekal|Autor/);
    expect(tour.distanceM).toBeUndefined();
    expect(tour.date).toBeUndefined();
    expect(tour.gpx).toContain("<trkpt");
    expect(fetchFn.calls).toEqual([BUIN, BUIN_GPX]);
  });

  it("Klettern: UIAA aus der Zahl, Gesamtzeit und Hoehe, ohne GPX-Datei weiter ok", async () => {
    const tour = await bergsteigen.parse(new URL(BUCHSTEIN), fakeFetch(routes));
    expect(tour).toMatchObject({
      title: "Großer Buchstein Normalweg",
      type: "climbing",
      difficulty: [{ scale: "uiaa", grade: "I" }],
      ascentM: 1700,
      durationS: 8 * 3600,
      huts: [{ name: "Buchsteinhaus" }],
    });
    expect(tour.gpx).toBeUndefined();
  });

  it("importFromUrl; 404 -> http_error", async () => {
    const r = await importFromUrl(BUIN, { fetchFn: fakeFetch(routes) });
    expect(r.importerId).toBe("bergsteigen");
    expect(r.tour.gpx).toBeTruthy();
    await expect(bergsteigen.parse(new URL(BUIN), fakeFetch({}))).rejects.toMatchObject({ code: "http_error" });
  });
});
