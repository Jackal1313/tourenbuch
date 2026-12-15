import { describe, expect, it } from "vitest";
import { ImportError } from "@/lib/importers/errors";
import { importFromUrl } from "@/lib/importers";
import { loadHtml } from "@/lib/importers/html";
import { opengraph, parseOpenGraphDoc } from "@/lib/importers/opengraph";
import { fakeFetch } from "./fake-fetch";

const WATZMANN = "https://de.wikipedia.org/wiki/Watzmann";

describe("opengraph-Importer", () => {
  it("nimmt jede http(s)-URL, sonst nichts", () => {
    expect(opengraph.canHandle(new URL("https://example.com/x"))).toBe(true);
    expect(opengraph.canHandle(new URL("ftp://example.com/x"))).toBe(false);
  });

  it("liest Titel, Bild, Beschreibung und Typ aus echter Wikipedia-Seite (Fixture)", async () => {
    const fetchFn = fakeFetch({ [WATZMANN]: "opengraph/wikipedia-watzmann.html" });
    const tour = await opengraph.parse(new URL(WATZMANN), fetchFn);
    expect(tour.title).toBe("Watzmann");
    expect(tour.sourceUrl).toBe(WATZMANN);
    expect(tour.imageUrl).toMatch(/^https:\/\/thumb\.wikimedia\.org\/.*Watzmann/);
    expect(tour.description).toBe("Berg in den deutschen Alpen");
    expect(tour.gpx).toBeUndefined();
    expect(fetchFn.calls).toEqual([WATZMANN]);
  });

  it("importFromUrl nutzt den Rueckfall und liefert Kennung + Anzeigename", async () => {
    const r = await importFromUrl(WATZMANN, { fetchFn: fakeFetch({ [WATZMANN]: "opengraph/wikipedia-watzmann.html" }) });
    expect(r.importerId).toBe("opengraph");
    expect(r.importerLabel).toBe("Allgemein (OpenGraph)");
    expect(r.tour.title).toBe("Watzmann");
    expect(r.warnings).toEqual([]);
  });

  const page = (head: string, body = "") => `<html><head>${head}</head><body>${body}</body></html>`;
  const parse = (html: string, url = "https://beispiel.de/tour/1") => parseOpenGraphDoc(loadHtml(html), new URL(url));

  it("loest relative Bild-URLs auf und entfernt den Seitennamen im Titel", () => {
    const t = parse(page('<meta property="og:title" content="Hohe Munde | Beispiel"><meta property="og:site_name" content="Beispiel"><meta property="og:image" content="/img/a.jpg">'));
    expect(t.title).toBe("Hohe Munde");
    expect(t.imageUrl).toBe("https://beispiel.de/img/a.jpg");
  });

  it("zieht Zahlen, Schwierigkeit und Typ aus Beschreibung/JSON-LD", () => {
    const t = parse(
      page(
        `<meta property="og:title" content="Klettersteig Pinut"><meta property="og:description" content="Klettersteig C/D Strecke: 3,5 km, Aufstieg: 850 Hm, Dauer: 4:30 h">
         <script type="application/ld+json">{"@type":"Event","name":"x","startDate":"2024-07-12"}</script>`,
      ),
    );
    expect(t).toMatchObject({ type: "via_ferrata", distanceM: 3500, ascentM: 850, durationS: 16200, date: "2024-07-12", difficulty: [{ scale: "via_ferrata", grade: "C/D" }] });
  });

  it("setzt kein Datum aus datePublished", () => {
    const t = parse(page('<meta property="og:title" content="Blog"><script type="application/ld+json">{"@type":"Article","datePublished":"2020-01-01"}</script>'));
    expect(t.date).toBeUndefined();
  });

  it("wirft parse_failed ohne Titel", () => {
    expect(() => parse("<html><body>leer</body></html>")).toThrow(ImportError);
  });

  it("meldet GPX-Dateien und Nicht-HTML als unsupported", async () => {
    const gpx = fakeFetch({ "https://a.de/t.gpx": { body: '<gpx><trkpt lat="1" lon="2"/></gpx>', contentType: "application/gpx+xml" } });
    await expect(opengraph.parse(new URL("https://a.de/t.gpx"), gpx)).rejects.toMatchObject({ code: "unsupported" });
    const pdf = fakeFetch({ "https://a.de/x.pdf": { body: "%PDF", contentType: "application/pdf" } });
    await expect(opengraph.parse(new URL("https://a.de/x.pdf"), pdf)).rejects.toMatchObject({ code: "unsupported" });
  });

  it("meldet 404 auf Deutsch", async () => {
    await expect(opengraph.parse(new URL("https://a.de/weg"), fakeFetch({}))).rejects.toThrow(/nicht gefunden/);
  });
});
