import { describe, expect, it } from "vitest";
import {
  fromRaw,
  matchHutNames,
  mergeHuts,
  nameKey,
  nameVariants,
  parseHutresExport,
  similarNames,
  toRaw,
  type HutresExportHut,
  type OsmRaw,
} from "@/lib/huts-merge";

const hr = (o: Partial<HutresExportHut> & Pick<HutresExportHut, "id" | "name">): HutresExportHut => ({
  source: "hut-reservation",
  lat: 47.0,
  lon: 12.0,
  ...o,
});
const osm = (o: Partial<OsmRaw> & Pick<OsmRaw, "i" | "n" | "la" | "lo">): OsmRaw => ({ k: "a", e: null, ...o });

describe("Namensvergleich", () => {
  it("nameKey entfernt Allerweltswoerter und Endungen", () => {
    expect(nameKey("Stüdlhütte")).toBe("studl");
    expect(nameKey("Stuedl-Hütte")).toBe("studl");
    expect(nameKey("Rifugio Pian di Fontana")).toBe("pianfontana");
    expect(nameKey("Biwak")).toBe("");
    expect(nameKey("Notraum")).toBe("");
  });

  it("aehnliche Namen: Schreibweise, Teilstring, Sprache", () => {
    expect(similarNames("Stüdlhütte", "Studlhuette")).toBe(true);
    expect(similarNames("Prager Hütte", "Neue Prager Hütte")).toBe(true);
    expect(similarNames("Hohganthütte", "Hohgant-Hütte SAC")).toBe(true);
    expect(similarNames("Klausner Hütte - Rifugio Chiusa al Campaccio", "Klausner Hütte (Rif. Chiusa)")).toBe(true);
    expect(similarNames("Kobingerhütte", "Sonnleitnerhütte")).toBe(false);
    expect(similarNames("Biwak", "Biwak")).toBe(false); // ohne Kernnamen kein Namenstreffer
  });

  it("zweisprachige Namen werden aufgeteilt", () => {
    expect(nameVariants("A - Rifugio B")).toEqual(["A - Rifugio B", "A", "Rifugio B"]);
    expect(nameVariants("Hütte (Rif. X)")).toContain("Rif. X");
  });
});

describe("Hutres-Export einlesen", () => {
  it("akzeptiert dokumentierte Felder und Spaltennamen aus v_all_huts", () => {
    const { huts, warnings } = parseHutresExport({
      huts: [
        { id: 1, source: "hut-reservation", hutName: "Blüemlisalphütte SAC", coordinates: "46.3036, 7.4617", altitude: "2840", totalBedsInfo: "100", regionName: "Berner Alpen", tenantCode: "SAC" },
        { id: 17, source: "hut-reservation", name: "Geltenhütte", coordinates: "46.36/07.33" },
        { id: 10005, source: "huetten-holiday", name: "Memminger Hütte", lat: 47.12, lng: 10.29, hutSlug: "memminger-huette", emailInquiry: 1 },
        { id: 20001, source: "caa", name: "X", lat: 0, lon: 0 },
        { id: 3, source: "unbekannt", name: "Y" },
        { source: "caa", name: "ohne ID" },
      ],
    });
    expect(huts).toHaveLength(4);
    expect(huts[0]).toMatchObject({ lat: 46.3036, lon: 7.4617, ele: 2840, beds: 100, mountainRange: "Berner Alpen", tenantCode: "SAC" });
    expect(huts[1]).toMatchObject({ lat: 46.36, lon: 7.33 });
    expect(huts[2]).toMatchObject({ lon: 10.29, slug: "memminger-huette", emailInquiry: true });
    expect(huts[3]!.lat).toBeUndefined(); // 0/0 ist keine Koordinate
    expect(warnings).toHaveLength(3);
  });

  it("lehnt Unbrauchbares ab", () => {
    expect(() => parseHutresExport({ foo: 1 })).toThrow();
    expect(parseHutresExport([]).huts).toEqual([]);
  });
});

describe("Zusammenfuehrung Hutres + OSM", () => {
  it("verwirft OSM-Dubletten <= 300 m mit aehnlichem Namen, behaelt andere", () => {
    const { huts, stats } = mergeHuts(
      [hr({ id: 1, name: "Stüdlhütte", lat: 47.0547, lon: 12.6808 })],
      [
        osm({ i: "n1", n: "Studlhuette", la: 47.0549, lo: 12.6809 }), // Dublette, 20 m
        osm({ i: "n2", n: "Stüdl-Hütte", la: 47.0570, lo: 12.6808 }), // 250 m, gleicher Name -> Dublette
        osm({ i: "n3", n: "Stüdl-Hütte", la: 47.0700, lo: 12.6808 }), // 1,7 km -> eigene Huette
        osm({ i: "n4", n: "Adlersruhe", la: 47.0550, lo: 12.6810 }), // nah, anderer Name -> bleibt
        osm({ i: "w5", n: "Biwak", k: "w", la: 47.0546, lo: 12.6809 }), // namenlos direkt daneben -> Dublette
      ],
    );
    expect(huts.map((h) => h.ref).sort()).toEqual(["hutres:1", "osm:n3", "osm:n4"]);
    expect(stats).toMatchObject({ osmTotal: 5, osmDropped: 3, osmKept: 2 });
  });

  it("OSM-only-Huetten erben das Gebirge der naechsten Hutres-Huette (nicht ueber 60 km)", () => {
    const { huts, stats } = mergeHuts(
      [hr({ id: 1, name: "A-Hütte", lat: 47.0, lon: 12.0, mountainRange: "Glocknergruppe" }), hr({ id: 2, name: "B-Hütte", lat: 46.0, lon: 8.0, mountainRange: "Berner Alpen" })],
      [osm({ i: "n1", n: "Nahe Alm", la: 47.05, lo: 12.05 }), osm({ i: "n2", n: "Ferne Hütte", la: 48.4, lo: 17.0 })],
    );
    expect(huts.find((h) => h.ref === "osm:n1")!.range).toBe("Glocknergruppe");
    expect(huts.find((h) => h.ref === "osm:n2")!.range).toBeUndefined();
    expect(stats.osmRangeInherited).toBe(1);
  });

  it("CAA-Eintrag mit linkedHutId fliesst in die hut-reservation-Huette (Kontakt, Kategorie, Verein)", () => {
    const { huts } = mergeHuts(
      [
        hr({ id: 7, name: "Memminger Hütte", tenantCode: "DAV" }),
        { id: 20042, source: "caa", name: "Memminger Hütte (DAV)", lat: 47.0, lon: 12.0, linkedHutId: 7, email: "info@memminger.at", phone: "+43 5634", club: "DAV Memmingen", category: "Kategorie I", mountainRange: "Lechtaler Alpen" },
      ],
      [],
    );
    expect(huts).toHaveLength(1);
    expect(huts[0]).toMatchObject({ ref: "hutres:7", src: "hr", email: "info@memminger.at", phone: "+43 5634", club: "DAV Memmingen", category: "Kategorie I", range: "Lechtaler Alpen", booking: "hut-reservation", tenantCode: "DAV" });
  });

  it("CAA-Eintrag ohne Zuordnung, aber gleicher Name im Umkreis, wird mit Huetten-Holiday-Huette vereint", () => {
    const { huts, stats } = mergeHuts(
      [
        { id: 10024, source: "huetten-holiday", name: "Memminger Hütte", lat: 47.1203, lon: 10.2871, slug: "memminger-huette" },
        { id: 20100, source: "caa", name: "Memminger Hütte", lat: 47.1206, lon: 10.2875, email: "huette@memminger.at", category: "Kategorie I" },
        { id: 20101, source: "caa", name: "Anderes Haus", lat: 47.5, lon: 10.5, category: "sonstige" },
      ],
      [],
    );
    expect(huts.map((h) => h.ref).sort()).toEqual(["hutres:10024", "hutres:20101"]);
    expect(huts.find((h) => h.ref === "hutres:10024")).toMatchObject({ email: "huette@memminger.at", booking: "huetten-holiday", slug: "memminger-huette" });
    expect(stats.caaMerged).toBe(1);
  });

  it("leitet Selbstversorger und Buchungsweg ab", () => {
    const { huts } = mergeHuts(
      [
        hr({ id: 1, name: "Online-Hütte", tenantCode: "SAC", lat: 46.0, lon: 7.0 }),
        { id: 10002, source: "huetten-holiday", name: "Holiday Hütte", lat: 47.0, lon: 10.0, slug: "holiday-huette" },
        { id: 10003, source: "huetten-holiday", name: "Anfrage Hütte", lat: 47.2, lon: 10.2, slug: "anfrage", emailInquiry: true },
        { id: 20004, source: "caa", name: "Biwak Nord", lat: 46.5, lon: 8.0, category: "Biwak" },
        { id: 20005, source: "caa", name: "Schutzhaus Süd", lat: 46.6, lon: 8.1, category: "Kategorie II" },
        { id: 20006, source: "caa", name: "Unklar Haus", lat: 46.7, lon: 8.2, category: "sonstige" },
        { id: 20007, source: "caa", name: "Per Flag", lat: 46.8, lon: 8.3, category: "Kategorie I", selfCatering: true },
      ],
      [osm({ i: "n9", n: "Schutzraum Eck", k: "w", la: 45.0, lo: 9.0 }), osm({ i: "n10", n: "Gipfelhaus", la: 45.5, lo: 9.5, sc: "no" })],
    );
    const by = Object.fromEntries(huts.map((h) => [h.ref, h]));
    expect(by["hutres:1"]).toMatchObject({ selfCatering: false, booking: "hut-reservation" });
    expect(by["hutres:10002"]).toMatchObject({ selfCatering: false, booking: "huetten-holiday" });
    expect(by["hutres:10003"]).toMatchObject({ booking: "email" });
    expect(by["hutres:20004"]).toMatchObject({ selfCatering: true, booking: "direct" });
    expect(by["hutres:20005"]).toMatchObject({ selfCatering: false, booking: "direct" });
    expect(by["hutres:20006"]!.selfCatering).toBeNull();
    expect(by["hutres:20007"]!.selfCatering).toBe(true);
    expect(by["osm:n9"]).toMatchObject({ selfCatering: true, booking: "direct" });
    expect(by["osm:n10"]).toMatchObject({ selfCatering: false, booking: "direct" });
  });

  it("laesst Huettenwirt-Namen standardmaessig weg", () => {
    const input = [hr({ id: 1, name: "Wirt-Hütte", warden: "Max Muster", phone: "+43 1" })];
    expect(mergeHuts(input, []).huts[0]!.warden).toBeUndefined();
    expect(mergeHuts(input, [], { includeWarden: true }).huts[0]!.warden).toBe("Max Muster");
    expect(mergeHuts(input, []).huts[0]!.phone).toBe("+43 1");
  });

  it("ohne Hutres-Export bleibt der OSM-Bestand vollstaendig und eindeutig", () => {
    const { huts, stats } = mergeHuts([], [osm({ i: "n1", n: "A Hütte", la: 47, lo: 12, c: "40", wr: "yes", o: "DAV" }), osm({ i: "n1", n: "Doppelt", la: 47, lo: 12 })]);
    expect(huts).toHaveLength(1);
    expect(huts[0]).toMatchObject({ ref: "osm:n1", beds: 40, winterRoom: true, club: "DAV" });
    expect(stats.hutres).toBe(0);
  });

  it("Dateiformat: toRaw/fromRaw verlustfrei", () => {
    const { huts } = mergeHuts(
      [hr({ id: 1, name: "Test-Hütte", ele: 2000, beds: 30, country: "AT", club: "ÖAV", mountainRange: "X", category: "Kategorie I", tenantCode: "OeAV", email: "a@b.at", phone: "+43 1", website: "https://x.at" })],
      [],
    );
    expect(fromRaw(JSON.parse(JSON.stringify(toRaw(huts[0]!))))).toEqual(huts[0]);
  });
});

describe("Namensabgleich fuer Importe", () => {
  const cat = [
    { name: "Stüdlhütte", src: "caa" },
    { name: "Stüdl-Hütte", src: "osm" },
    { name: "Hohganthütte SAC", src: "hr" },
    { name: "Doppelt Hütte", src: "osm" },
    { name: "Doppelt Haus", src: "osm" },
  ];
  it("findet eindeutige Treffer und bevorzugt Hutres-Quellen", () => {
    const m = matchHutNames(["Stuedlhuette", "Hohgant Hütte", "Unbekannte Alm", "Doppelt"], cat);
    expect(m[0]!.hut?.src).toBe("caa");
    expect(m[1]!.hut?.name).toBe("Hohganthütte SAC");
    expect(m[2]!.hut).toBeNull();
    expect(m[3]!.hut).toBeNull(); // zwei gleichwertige Kandidaten -> kein Treffer
  });
});

describe("Alpen-Begrenzung", () => {
  it("inAlps trennt Alpen von Mittelgebirge, Provence und Fehlkoordinaten", async () => {
    const { inAlps } = await import("@/lib/huts-merge");
    expect(inAlps(47.05, 12.68)).toBe(true);
    expect(inAlps(51.76, 10.67)).toBe(false);
    expect(inAlps(43.22, 5.67)).toBe(false);
    expect(inAlps(2.76, 1.13)).toBe(false);
  });
});
