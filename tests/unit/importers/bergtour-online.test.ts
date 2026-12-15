import { describe, expect, it } from "vitest";
import { importFromUrl } from "@/lib/importers";
import { bergtourOnline } from "@/lib/importers/bergtour-online";
import { fakeFetch } from "./fake-fetch";

const B = "https://www.bergtour-online.de";
const WALLBERG = `${B}/bergtouren/bergwanderungen/leicht/wallberg/`;
const DOM = `${B}/bergtouren/alpine-bergtouren/hochtouren/mittelschwere-hochtouren/dom/`;
const FLEISCH = `${B}/bergtouren/alpine-bergtouren/alpineklettertouren/mittelschwereklettertouren/fleischbank-nordgrat/`;
const TAJA = `${B}/bergtouren/klettersteige/tajakante/`;

const fetchFn = () =>
  fakeFetch({
    [WALLBERG]: "bergtour-online/wallberg.html",
    [`${B}/wp-content/uploads/gpx/wallberg-von-wallbergmoosalm.gpx`]: { file: "bergtour-online/wallberg-von-wallbergmoosalm.gpx" },
    [DOM]: "bergtour-online/dom-normalweg.html",
    [FLEISCH]: "bergtour-online/fleischbank-nordgrat.html",
    [TAJA]: "bergtour-online/tajakante.html",
  });

describe("bergtour-online-Importer", () => {
  it("canHandle: Tourseiten ja, Startseite/andere Hosts nein", () => {
    expect(bergtourOnline.canHandle(new URL(WALLBERG))).toBe(true);
    expect(bergtourOnline.canHandle(new URL("http://bergtour-online.de/skitouren/leichteskitouren/steinplatte-skitour/"))).toBe(true);
    expect(bergtourOnline.canHandle(new URL(TAJA))).toBe(true);
    expect(bergtourOnline.canHandle(new URL(`${B}/`))).toBe(false);
    expect(bergtourOnline.canHandle(new URL(`${B}/blog/schwierigkeitskala-von-wanderungen-bergtouren/`))).toBe(false);
    expect(bergtourOnline.canHandle(new URL("https://www.hoehenrausch.de/bergtouren/a/b/"))).toBe(false);
  });

  it("Wanderung: Steckbrief, Gipfelhoehe, Huetten, Startpunkt und GPX", async () => {
    const f = fetchFn();
    const t = await bergtourOnline.parse(new URL(WALLBERG), f);
    expect(t).toMatchObject({
      title: "Wallberg",
      sourceUrl: WALLBERG,
      type: "mountain_hike",
      distanceM: 8200,
      durationS: 3 * 3600 + 15 * 60,
      ascentM: 600,
      maxAltM: 1722,
      peaks: [{ name: "Wallberg" }],
      difficulty: [{ scale: "sac_hiking", grade: "T2" }],
      huts: [{ name: "Wallberghaus" }, { name: "Wallbergmoosalm" }],
      startPoint: { lat: 47.66143, lon: 11.77332 },
      imageUrl: "https://www.bergtour-online.de/wp-content/uploads/2017/08/Wallberg-033.jpg",
    });
    expect(t.description).toMatch(/^Der Wallberg \(1722m\) ist das ganze Jahr/);
    expect(t.gpx).toContain("<trkpt");
    expect(f.calls).toContain(`${B}/wp-content/uploads/gpx/wallberg-von-wallbergmoosalm.gpx`);
  });

  it("Hochtour: Gipfelhoehe, franzoesische Bewertung -> SAC, GPX nicht abrufbar -> ohne GPX", async () => {
    const t = await bergtourOnline.parse(new URL(DOM), fetchFn());
    expect(t).toMatchObject({
      title: "Dom",
      type: "alpine",
      distanceM: 21200,
      durationS: 36000,
      ascentM: 1650,
      maxAltM: 4545,
      peaks: [{ name: "Dom" }],
      huts: [{ name: "Europahütte" }, { name: "Domhütte" }],
      startPoint: { lat: 46.09972, lon: 7.78177 },
    });
    expect(t.difficulty).toEqual(expect.arrayContaining([{ scale: "sac_alpine", grade: "WS" }, { scale: "uiaa", grade: "II" }]));
    expect(t.gpx).toBeUndefined();
  });

  it("Klettertour: Grad aus der Titelklammer, Route vom Gipfel getrennt, keine Huette bei 'nein'", async () => {
    const t = await bergtourOnline.parse(new URL(FLEISCH), fetchFn());
    expect(t).toMatchObject({
      title: "Fleischbank Nordgrat",
      type: "climbing",
      distanceM: 6500,
      durationS: 27000,
      ascentM: 1400,
      maxAltM: 2186,
      peaks: [{ name: "Fleischbank", route: "Nordgrat" }],
      difficulty: [{ scale: "uiaa", grade: "III+" }],
      startPoint: { lat: 47.57981, lon: 12.33011 },
    });
    expect(t.huts).toBeUndefined();
  });

  it("Klettersteig: Grad D/E, Huetten ohne '+1', kein Gipfel", async () => {
    const t = await bergtourOnline.parse(new URL(TAJA), fetchFn());
    expect(t).toMatchObject({
      title: "Tajakante",
      type: "via_ferrata",
      distanceM: 24000,
      durationS: 29700,
      ascentM: 1400,
      difficulty: [{ scale: "via_ferrata", grade: "D/E" }],
      huts: [{ name: "Ehrwalder Alm" }, { name: "Seeben Alm" }, { name: "BrentAlm" }],
    });
    expect(t.peaks).toBeUndefined();
  });

  it("Seite ohne Steckbrief -> parse_failed, importFromUrl faellt auf OpenGraph zurueck", async () => {
    const url = `${B}/bergtouren/bergwanderungen/leicht/`;
    const f = fakeFetch({ [url]: { body: '<html><head><title>Leichte Wanderungen | Bergtour-Online.de</title></head><body><h1>Leichte Wanderungen</h1></body></html>' } });
    await expect(bergtourOnline.parse(new URL(url), f)).rejects.toMatchObject({ code: "parse_failed" });
    const r = await importFromUrl(url, { fetchFn: f });
    expect(r.importerId).toBe("opengraph");
    expect(r.warnings).toHaveLength(1);
  });

  it("importFromUrl waehlt den Importer und bereinigt das Ergebnis", async () => {
    const r = await importFromUrl("http://bergtour-online.de/bergtouren/klettersteige/tajakante/", { fetchFn: fakeFetch({ "http://bergtour-online.de/bergtouren/klettersteige/tajakante/": "bergtour-online/tajakante.html" }) });
    expect(r.importerId).toBe("bergtour-online");
    expect(r.importerLabel).toBe("bergtour-online.de");
    expect(r.tour.title).toBe("Tajakante");
  });

  it("404 -> http_error", async () => {
    await expect(bergtourOnline.parse(new URL(`${B}/bergtouren/x/y/`), fakeFetch({}))).rejects.toMatchObject({ code: "http_error" });
  });
});
