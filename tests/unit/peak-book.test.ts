import { describe, expect, it } from "vitest";
import { filterPeakBook, formatPeakLine, groupPeakBook, parsePeakSort, sortPeakBook, type PeakBookRow } from "@/lib/peak-book";

const row = (o: Partial<PeakBookRow>): PeakBookRow => ({
  tourId: "t1",
  tourTitle: "Tour",
  date: "2026-07-01",
  osmId: null,
  name: "Gipfel",
  ele: null,
  routeText: null,
  role: null,
  ...o,
});

const rows: PeakBookRow[] = [
  row({ tourId: "a", tourTitle: "Glockner 1", date: "2023-08-01", osmId: 1, name: "Großglockner", ele: 3798, routeText: "Stüdlgrat" }),
  row({ tourId: "b", tourTitle: "Glockner 2", date: "2025-07-15", osmId: 1, name: "Großglockner", ele: 3798, routeText: "Normalweg", role: "up" }),
  row({ tourId: "b", tourTitle: "Glockner 2", date: "2025-07-15", osmId: 1, name: "Großglockner", ele: 3798, routeText: "Stüdlgrat", role: "down" }),
  row({ tourId: "c", tourTitle: "Watzmann", date: "2024-06-01", osmId: 2, name: "Watzmann", ele: 2713, routeText: null }),
  row({ tourId: "d", tourTitle: "Eigener", date: "2022-05-01", osmId: null, name: "Grosser Kopf", ele: 1500 }),
  row({ tourId: "e", tourTitle: "Eigener 2", date: null, osmId: null, name: "großer  Kopf" }),
  row({ tourId: "f", tourTitle: "Eigener 3", date: "2026-01-01", osmId: null, name: "Grosser Kopf", ele: 1520 }),
];

describe("groupPeakBook", () => {
  const book = groupPeakBook(rows);
  const byName = (n: string) => book.find((e) => e.name === n)!;

  it("gruppiert je Gipfel; Auf-/Abstieg derselben Tour zaehlt eine Besteigung", () => {
    const g = byName("Großglockner");
    expect(g.ascents).toBe(2);
    expect(g.ele).toBe(3798);
    expect(g.tours.map((t) => t.tourId)).toEqual(["b", "a"]);
    expect(g.tours[0]!.routes).toEqual(["Normalweg", "Stüdlgrat"]);
  });

  it("Routen eindeutig, aelteste Besteigung zuerst", () => {
    expect(byName("Großglockner").routes).toEqual(["Stüdlgrat", "Normalweg"]);
  });

  it("erste/letzte Besteigung", () => {
    const g = byName("Großglockner");
    expect(g.firstDate).toBe("2023-08-01");
    expect(g.lastDate).toBe("2025-07-15");
  });

  it("Gipfel ohne OSM-ID werden ueber normalisierten Namen zusammengefuehrt; maximale Hoehe", () => {
    const g = book.filter((e) => e.osmId == null);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ ascents: 3, ele: 1520, firstDate: "2022-05-01", lastDate: "2026-01-01" });
  });
});

describe("Format, Sortierung, Suche", () => {
  const book = groupPeakBook(rows);

  it("formatiert die Gipfelbuch-Zeile", () => {
    const g = book.find((e) => e.name === "Großglockner")!;
    expect(formatPeakLine(g)).toBe("Großglockner (3798 m) – 2× bestiegen: Stüdlgrat, Normalweg");
    expect(formatPeakLine({ name: "X", ele: null, ascents: 1, routes: [] })).toBe("X – 1× bestiegen");
  });

  it("sortiert nach Hoehe, Anzahl, letztem Datum, Name", () => {
    expect(sortPeakBook(book, "ele").map((e) => e.name)[0]).toBe("Großglockner");
    expect(sortPeakBook(book, "count")[0]!.ascents).toBe(3);
    expect(sortPeakBook(book, "last")[0]!.lastDate).toBe("2026-01-01");
    expect(sortPeakBook(book, "name").map((e) => e.name)[0]).toBe("Grosser Kopf");
  });

  it("Suche in Gipfel und Route, umlaut-/case-tolerant", () => {
    expect(filterPeakBook(book, "grossglockner").map((e) => e.name)).toEqual(["Großglockner"]);
    expect(filterPeakBook(book, "studlgrat").map((e) => e.name)).toEqual(["Großglockner"]);
    expect(filterPeakBook(book, "  ")).toHaveLength(book.length);
    expect(filterPeakBook(book, "zzz")).toEqual([]);
  });

  it("parsePeakSort faellt auf Hoehe zurueck", () => {
    expect(parsePeakSort("count")).toBe("count");
    expect(parsePeakSort("kaputt")).toBe("ele");
    expect(parsePeakSort(undefined)).toBe("ele");
  });
});
