import { describe, expect, it } from "vitest";
import {
  absoluteUrl,
  getJsonLd,
  getMeta,
  getOpenGraph,
  loadHtml,
  mapDifficulty,
  mapTourType,
  parseAltitude,
  parseDistanceKm,
  parseDuration,
  parseGermanDate,
  parseGermanNumber,
} from "@/lib/importers/html";

describe("parseGermanNumber", () => {
  it.each([
    ["1.234,5", 1234.5],
    ["12,3", 12.3],
    ["1.234", 1234],
    ["12.5", 12.5],
    ["0.5", 0.5],
    ["1.234.567", 1234567],
    ["1,234.5", 1234.5],
    ["  42 m", 42],
    ["-3,5", -3.5],
    ["1 234", 1234],
  ])("%s -> %s", (input, expected) => expect(parseGermanNumber(input)).toBe(expected));
  it("liefert null ohne Zahl", () => {
    expect(parseGermanNumber("abc")).toBeNull();
    expect(parseGermanNumber("")).toBeNull();
    expect(parseGermanNumber(undefined)).toBeNull();
  });
});

describe("parseDistanceKm (Ergebnis in Metern)", () => {
  it.each([
    ["12,3 km", 12300],
    ["12.3km", 12300],
    ["850 m", 850],
    ["1.234 m", 1234],
    ["12", 12000],
    ["Strecke: 7,05 km", 7050],
  ])("%s -> %s", (input, expected) => expect(parseDistanceKm(input)).toBe(expected));
  it("null ohne Zahl", () => expect(parseDistanceKm("-")).toBeNull());
});

describe("parseAltitude", () => {
  it.each([
    ["1.234 hm", 1234],
    ["1.234 Hm", 1234],
    ["+1.234 Hm", 1234],
    ["2.500 m", 2500],
    ["987", 987],
    ["1234,6 m", 1235],
  ])("%s -> %s", (input, expected) => expect(parseAltitude(input)).toBe(expected));
  it("null ohne Zahl", () => expect(parseAltitude("k. A.")).toBeNull());
});

describe("parseDuration (Sekunden)", () => {
  it.each([
    ["5:30 h", 19800],
    ["5:30", 19800],
    ["1:05:10", 3910],
    ["5 Std. 30 Min.", 19800],
    ["5h 30min", 19800],
    ["PT5H30M", 19800],
    ["PT45M", 2700],
    ["P1DT2H", 93600],
    ["5,5 h", 19800],
    ["45 Min.", 2700],
    ["Gehzeit: 3 Stunden", 10800],
  ])("%s -> %s", (input, expected) => expect(parseDuration(input)).toBe(expected));
  it("null ohne Einheit/Angabe", () => {
    expect(parseDuration("5")).toBeNull();
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("1.234 hm")).toBeNull();
  });
});

describe("parseGermanDate", () => {
  it.each([
    ["12. Juli 2024", "2024-07-12"],
    ["12.07.2024", "2024-07-12"],
    ["1.7.24", "2024-07-01"],
    ["3. März 2023", "2023-03-03"],
    ["3. Mär. 2023", "2023-03-03"],
    ["15. Sept. 2022", "2022-09-15"],
    ["2024-07-12", "2024-07-12"],
    ["2024-07-12T10:00:00+02:00", "2024-07-12"],
    ["Am 5. Dezember 2021 war", "2021-12-05"],
  ])("%s -> %s", (input, expected) => expect(parseGermanDate(input)).toBe(expected));
  it("null bei Ungueltigem", () => {
    expect(parseGermanDate("31.02.2024")).toBeNull();
    expect(parseGermanDate("Juli 2024")).toBeNull();
    expect(parseGermanDate("")).toBeNull();
  });
});

const sc = (text: string) => mapDifficulty(text).map((r) => `${r.scale}:${r.grade}`);

describe("mapDifficulty", () => {
  it("SAC-Wanderskala", () => {
    expect(sc("Schwierigkeit: T3")).toEqual(["sac_hiking:T3"]);
    expect(sc("SAC T2-T3")).toEqual(["sac_hiking:T3"]);
    expect(sc("Bergwandern T4–5")).toEqual(["sac_hiking:T5"]);
  });
  it("Schneeschuh WT", () => expect(sc("Schneeschuh WT3")).toEqual(["sac_snowshoe:WT3"]));
  it("Hochtour", () => {
    expect(sc("Hochtour ZS+")).toEqual(["sac_alpine:ZS+"]);
    expect(sc("Gesamtbewertung WS-")).toEqual(["sac_alpine:WS-"]);
    expect(sc("Hochtour: L")).toEqual(["sac_alpine:L"]);
    expect(sc("SAC: S+")).toEqual(["sac_alpine:S+"]);
    expect(sc("ziemlich schwierig")).toEqual(["sac_alpine:ZS"]);
    expect(sc("Skitour ZS")).toEqual(["sac_ski:ZS"]);
    expect(sc("Hochtour EX")).toEqual(["sac_alpine:EX"]);
  });
  it("Klettersteig A-F inkl. C/D", () => {
    expect(sc("Klettersteig C")).toEqual(["via_ferrata:C"]);
    expect(sc("Klettersteig Schwierigkeit: C/D")).toEqual(["via_ferrata:C/D"]);
    expect(sc("Klettersteig, Schwierigkeit B-C")).toEqual(["via_ferrata:B/C"]);
    expect(sc("KS D")).toEqual(["via_ferrata:D"]);
    expect(sc("Ein schöner Klettersteig")).toEqual([]);
  });
  it("Eis, Mixed, UIAA, Franzoesisch", () => {
    expect(sc("Eisfall WI4+")).toEqual(["wi:WI4+"]);
    expect(sc("Mixed M6")).toEqual(["mixed:M6"]);
    expect(sc("UIAA IV+")).toEqual(["uiaa:IV+"]);
    expect(sc("Klettern: VI-")).toEqual(["uiaa:VI-"]);
    expect(sc("UIAA XII")).toEqual(["uiaa:XII"]);
    expect(sc("Sportklettern 6b+")).toEqual(["french:6b+"]);
  });
  it("mehrere Skalen", () => {
    expect(sc("Hochtour ZS, Schlüsselstelle UIAA III, WI3")).toEqual(["sac_alpine:ZS", "wi:WI3", "uiaa:III"]);
    expect(sc("T4 und Klettersteig B")).toEqual(["sac_hiking:T4", "via_ferrata:B"]);
  });
  it("Woerter nur ohne bessere Angabe", () => {
    expect(sc("Schwierigkeit: leicht")).toEqual(["sac_hiking:T1"]);
    expect(sc("mittel")).toEqual(["sac_hiking:T2"]);
    expect(sc("Schwierigkeit: schwer")).toEqual(["sac_hiking:T4"]);
    expect(sc("leicht, T3")).toEqual(["sac_hiking:T3"]);
    expect(mapDifficulty("leicht", { words: false })).toEqual([]);
    expect(sc("Das Wetter war schön")).toEqual([]);
  });
  it("kein Fehlalarm bei normalem Text", () => {
    expect(sc("Wir sind in Tirol gestartet, S wie Sonne am Tag 1")).toEqual([]);
    expect(sc("")).toEqual([]);
  });
});

describe("mapTourType", () => {
  it.each([
    ["Klettersteig Hindelanger", "via_ferrata"],
    ["Skitour auf den Gipfel", "ski_tour"],
    ["Skihochtour Wildspitze", "ski_tour"],
    ["Schneeschuhwanderung", "snowshoe"],
    ["Eisklettern im Pitztal", "ice_climbing"],
    ["Hochtour Großvenediger", "alpine"],
    ["Alpinklettern Mehrseillänge", "climbing"],
    ["Trailrunning Runde", "trail_run"],
    ["Mountainbike Tour", "bike"],
    ["Bergtour auf den Watzmann", "mountain_hike"],
    ["Wanderung am See", "hike"],
  ])("%s -> %s", (text, expected) => expect(mapTourType(text)).toBe(expected));
  it("undefined bei Unklarem", () => expect(mapTourType("Hüttenkäse")).toBeUndefined());
});

describe("absoluteUrl", () => {
  it("loest relative, protokollrelative und absolute URLs auf", () => {
    expect(absoluteUrl("https://a.de/x/y", "/img/1.jpg")).toBe("https://a.de/img/1.jpg");
    expect(absoluteUrl("https://a.de/x/y", "z.gpx")).toBe("https://a.de/x/z.gpx");
    expect(absoluteUrl("https://a.de/x", "//cdn.a.de/i.png")).toBe("https://cdn.a.de/i.png");
    expect(absoluteUrl("https://a.de", "https://b.de/p")).toBe("https://b.de/p");
  });
  it("lehnt andere Schemas und Leeres ab", () => {
    expect(absoluteUrl("https://a.de", "javascript:alert(1)")).toBeUndefined();
    expect(absoluteUrl("https://a.de", "")).toBeUndefined();
    expect(absoluteUrl("https://a.de", undefined)).toBeUndefined();
  });
});

describe("Meta, OpenGraph, JSON-LD", () => {
  const doc = loadHtml(`<html><head><title>Titel &amp; Co</title>
    <meta name="description" content=" Eine  Beschreibung ">
    <meta property="og:title" content="OG Titel"><meta property="og:image" content="/bild.jpg">
    <meta property="og:site_name" content="Beispiel">
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"W"},{"@type":["Article","HowTo"],"name":"A"}]}</script>
    <script type="application/ld+json">[{"@type":"Place","name":"P"}]</script>
    <script type="application/ld+json">{ kaputt </script>
    </head><body></body></html>`);
  it("getMeta liest name und property", () => {
    expect(getMeta(doc, "description")).toBe("Eine Beschreibung");
    expect(getMeta(doc, "og:image")).toBe("/bild.jpg");
    expect(getMeta(doc, "nicht-da")).toBeUndefined();
  });
  it("getOpenGraph mit Rueckfaellen", () => {
    expect(getOpenGraph(doc)).toMatchObject({ title: "OG Titel", description: "Eine Beschreibung", image: "/bild.jpg", siteName: "Beispiel" });
    expect(getOpenGraph(loadHtml("<title>Nur Titel</title>")).title).toBe("Nur Titel");
  });
  it("getJsonLd flacht @graph und Arrays, ueberspringt kaputtes JSON", () => {
    const names = getJsonLd(doc).map((n) => n.name).filter(Boolean);
    expect(names).toEqual(["W", "A", "P"]);
  });
});
