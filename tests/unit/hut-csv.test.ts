import { describe, expect, it } from "vitest";
import type { HutVisitExportRow } from "@/lib/db/repos/huts";
import { HUT_CSV_HEADER, hutVisitsToCsv } from "@/lib/hut-csv";

const row = (o: Partial<HutVisitExportRow["visit"]> = {}, rest: Partial<HutVisitExportRow> = {}): HutVisitExportRow => ({
  visit: {
    id: "v1",
    userId: "u1",
    hutRef: "hutres:1",
    date: "2026-07-10",
    nights: 2,
    kind: "overnight",
    season: "summer",
    winterraum: false,
    tourId: null,
    rating: 5,
    notes: "Gut; sehr \"gemütlich\"\nZweite Zeile",
    createdAt: new Date(),
    ...o,
  },
  hutName: "Stüdlhütte",
  range: "Glocknergruppe",
  ele: 2801,
  tourTitle: "Glockner",
  companions: [],
  ...rest,
});

describe("Huetten-CSV", () => {
  it("UTF-8 BOM, Semikolon, CRLF, Kopfzeile", () => {
    const csv = hutVisitsToCsv([row()]);
    expect(csv.startsWith("﻿")).toBe(true);
    const [head] = csv.slice(1).split("\r\n");
    expect(head).toBe(HUT_CSV_HEADER.join(";"));
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("Umlaute, Semikolon, Anfuehrungszeichen und Zeilenumbrueche in Notizen werden korrekt gequotet", () => {
    const csv = hutVisitsToCsv([row()]);
    expect(csv).toContain("10.07.2026;Stüdlhütte;Glocknergruppe;2801;Übernachtung;2;Sommer;nein;5;Glockner;;");
    expect(csv).toContain('"Gut; sehr ""gemütlich""\nZweite Zeile"');
  });

  it("Einkehr, ohne Datum und Winterraum; Formel-Praefixe werden neutralisiert", () => {
    const csv = hutVisitsToCsv([row({ kind: "stop", nights: 0, date: null, season: "winter", winterraum: true, rating: null, notes: "=SUMME(A1)" }, { tourTitle: null })]);
    const line = csv.split("\r\n")[1]!;
    expect(line).toBe(";Stüdlhütte;Glocknergruppe;2801;Einkehr;0;Winter;ja;;;;'=SUMME(A1)");
  });

  it("leere Liste: nur Kopfzeile", () => {
    expect(hutVisitsToCsv([]).split("\r\n").filter(Boolean)).toHaveLength(1);
  });
});
