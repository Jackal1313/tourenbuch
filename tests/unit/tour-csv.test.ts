import { describe, expect, it } from "vitest";
import type { TourExportRow } from "@/lib/db/repos/tours";
import { TOUR_CSV_HEADER, toursToCsv, tourCsvRow } from "@/lib/tour-csv";

function row(over: Partial<TourExportRow["tour"]> = {}, rest: Partial<TourExportRow> = {}): TourExportRow {
  return {
    tour: {
      id: "t1",
      ownerId: "u1",
      status: "done",
      title: "Glockner; Stüdlgrat",
      date: "2026-07-01",
      endDate: null,
      startedAt: null,
      type: "alpine",
      distanceM: 12345,
      ascentM: 1200,
      descentM: 1190,
      durationS: 19800,
      maxAltM: 3798,
      track: null,
      startPoint: null,
      profile: null,
      gpxKey: null,
      source: "gpx",
      sourceUrl: null,
      externalId: null,
      notes: 'Zeile 1\nZeile "2"',
      rating: 5,
      visibility: "private",
      createdAt: new Date(),
      updatedAt: new Date(),
      ...over,
    },
    ownerName: "Tim",
    peaks: [
      { id: "p1", tourId: "t1", osmId: 1, name: "Großglockner", ele: 3798, routeId: null, routeText: "Stüdlgrat", role: "up", sortOrder: 0 },
      { id: "p2", tourId: "t1", osmId: 1, name: "Großglockner", ele: 3798, routeId: null, routeText: "Normalweg", role: "down", sortOrder: 0 },
      { id: "p3", tourId: "t1", osmId: 2, name: "Kleinglockner", ele: 3770, routeId: null, routeText: null, role: null, sortOrder: 1 },
    ],
    difficulties: [
      { scale: "sac_alpine", grade: "ZS" },
      { scale: "uiaa", grade: "III" },
    ],
    weather: null,
    companions: ["Anna", "Ben"],
    ...rest,
  } as TourExportRow;
}

describe("Tour-CSV", () => {
  it("Kopf- und Datenzeile haben gleich viele Spalten", () => {
    expect(tourCsvRow(row())).toHaveLength(TOUR_CSV_HEADER.length);
  });

  it("formatiert Datum deutsch, Strecke in km, Dauer h:mm", () => {
    const r = tourCsvRow(row());
    expect(r[0]).toBe("01.07.2026");
    expect(r[2]).toBe("Gemacht");
    expect(r[4]).toBe("Hochtour");
    expect(r[9]).toBe(12.35);
    expect(r[12]).toBe("5:30");
  });

  it("fuehrt Gipfel, Routen, Skalen und Grade zusammen", () => {
    const r = tourCsvRow(row());
    expect(r[5]).toBe("Großglockner; Kleinglockner");
    expect(r[6]).toBe("Großglockner: Stüdlgrat (Aufstieg); Großglockner: Normalweg (Abstieg)");
    expect(r[7]).toBe("SAC-Hochtourenskala | UIAA");
    expect(r[8]).toBe("ZS | III");
    expect(r[19]).toBe("Anna; Ben");
  });

  it("abgebrochene Touren und Ideen im Status", () => {
    expect(tourCsvRow(row({ aborted: true }))[2]).toBe("Abgebrochen");
    expect(tourCsvRow(row({ status: "idea" }))[2]).toBe("Idee");
  });

  it("liefert vollstaendiges CSV mit BOM, gequotetem Titel/Notizen und Dezimalkomma", () => {
    const csv = toursToCsv([row()], { decimalComma: true });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"Glockner; Stüdlgrat"');
    expect(csv).toContain('"Zeile 1\nZeile ""2"""');
    expect(csv).toContain(";12,35;");
  });

  it("nimmt Wetter mit (Symbol aus Wettercode, wenn kein Symbol gespeichert)", () => {
    const w = { tourId: "t1", source: "auto", weatherCode: 63, symbol: null, tempMin: -2.5, tempMax: 4, precipitationMm: 6.1, windMaxKmh: 35 } as TourExportRow["weather"];
    const r = tourCsvRow(row({}, { weather: w }));
    expect(r.slice(14, 19)).toEqual(["Regen", -2.5, 4, 6.1, 35]);
  });
});
