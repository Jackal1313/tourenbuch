import { describe, expect, it } from "vitest";
import { findImporter, importFromUrl } from "@/lib/importers";
import { tourentipp } from "@/lib/importers/tourentipp";
import { fakeFetch } from "./fake-fetch";

const BASE = "https://www.tourentipp.com/de/touren/";
const WANDERUNG = `${BASE}brunnenkopf-bergwanderung_355.html`;
const SKITOUR = `${BASE}hintere-jamspitze-skitour-silvretta_1822.html`;
const KLETTERSTEIG = `${BASE}alpspitze-klettersteig-ferrata_33.html`;

const fetchFn = () =>
  fakeFetch({
    [WANDERUNG]: "tourentipp/brunnenkopf-bergwanderung_355.html",
    [`${BASE}downloads.php?file=brunnenkopf-s.gpx`]: { file: "tourentipp/brunnenkopf-s.gpx", contentType: "application/octet-stream" },
    [SKITOUR]: "tourentipp/hintere-jamspitze-skitour-silvretta_1822.html",
    [KLETTERSTEIG]: "tourentipp/alpspitze-klettersteig-ferrata_33.html",
  });

describe("tourentipp-Importer", () => {
  it("erkennt nur Tour-Detailseiten", () => {
    expect(tourentipp.canHandle(new URL(WANDERUNG))).toBe(true);
    expect(tourentipp.canHandle(new URL("https://tourentipp.com/de/touren/x_1.html"))).toBe(true);
    expect(tourentipp.canHandle(new URL("https://www.tourentipp.com/de/touren/skitour/"))).toBe(false);
    expect(tourentipp.canHandle(new URL("https://www.tourentipp.com/de/huetten/"))).toBe(false);
    expect(tourentipp.canHandle(new URL("https://www.example.com/de/touren/x_1.html"))).toBe(false);
    expect(findImporter(WANDERUNG)?.id).toBe("tourentipp");
    expect(tourentipp.label).toBe("tourentipp.com");
  });

  it("Wanderung: Kennzahlen, Gipfel, Huette, GPX", async () => {
    const f = fetchFn();
    const tour = await tourentipp.parse(new URL(WANDERUNG), f);
    expect(tour).toMatchObject({
      title: "Brunnenkopf",
      sourceUrl: WANDERUNG,
      type: "mountain_hike",
      ascentM: 780,
      durationS: 13_500,
      maxAltM: 1718,
      peaks: [{ name: "Brunnenkopf" }],
      huts: [{ name: "Brunnenkopfhütte" }],
      imageUrl: "https://www.tourentipp.com/portal/storage/touren/brunnenkopf-wanderung-v.jpg",
    });
    expect(tour.description).toMatch(/^Halbtagestour auf den Spuren des Bayerischen Märchenkönigs/);
    expect(tour.gpx).toContain("<trkpt");
    expect(tour.startPoint).toBeUndefined();
    expect(tour.date).toBeUndefined();
    expect(f.calls).toEqual([WANDERUNG, `${BASE}downloads.php?file=brunnenkopf-s.gpx`]);
  });

  it("Skitour: Hoehenmeter summiert, Route aus Gipfel-Info, Startpunkt ohne GPX", async () => {
    const tour = await tourentipp.parse(new URL(SKITOUR), fetchFn());
    expect(tour).toMatchObject({
      title: "HIntere Jamspitze",
      type: "ski_tour",
      ascentM: 1600,
      durationS: 19_800,
      maxAltM: 3156,
      peaks: [{ name: "Hintere Jamspitze", route: "Von Süden, aus dem Unterengadin via Tuoihütte" }],
      huts: [{ name: "Chamanna Tuoi" }],
      startPoint: { lat: 46.775792, lon: 10.145276 },
    });
    expect(tour.gpx).toBeUndefined();
  });

  it("Klettersteig: Grad aus dem Freitext, kein GPX-Bereich", async () => {
    const tour = await tourentipp.parse(new URL(KLETTERSTEIG), fetchFn());
    expect(tour).toMatchObject({ title: "Alpspitze über Klettersteig", type: "via_ferrata", ascentM: 500, durationS: 16_200, maxAltM: 2628, peaks: [{ name: "Alpspitze" }] });
    expect(tour.difficulty).toEqual([{ scale: "via_ferrata", grade: "A/B" }]);
    expect(tour.gpx).toBeUndefined();
  });

  it("importFromUrl nutzt den Importer ohne Rueckfall", async () => {
    const r = await importFromUrl(WANDERUNG, { fetchFn: fetchFn() });
    expect(r.importerId).toBe("tourentipp");
    expect(r.warnings).toEqual([]);
    expect(r.tour.title).toBe("Brunnenkopf");
  });

  it("Seite ohne Tour -> parse_failed", async () => {
    const f = fakeFetch({ [WANDERUNG]: { body: "<html><body><p>nix</p></body></html>" } });
    await expect(tourentipp.parse(new URL(WANDERUNG), f)).rejects.toMatchObject({ code: "parse_failed" });
  });

  it("404 -> http_error", async () => {
    await expect(tourentipp.parse(new URL(`${BASE}weg_1.html`), fakeFetch({}))).rejects.toMatchObject({ code: "http_error" });
  });
});
