import { describe, expect, it } from "vitest";
import { buildCsv, CSV_BOM, formatCsvCell } from "@/lib/csv";

describe("CSV-Builder", () => {
  it("beginnt mit BOM, trennt mit ; und CRLF", () => {
    const csv = buildCsv(["A", "B"], [["x", "y"]]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toBe(`${CSV_BOM}A;B\r\nx;y\r\n`);
  });

  it("kann das BOM weglassen", () => {
    expect(buildCsv(["A"], [], { bom: false })).toBe("A\r\n");
  });

  it("quotet Felder mit Semikolon, Anfuehrungszeichen und Zeilenumbruch", () => {
    expect(formatCsvCell("a;b")).toBe('"a;b"');
    expect(formatCsvCell('sagt "hallo"')).toBe('"sagt ""hallo"""');
    expect(formatCsvCell("zeile1\nzeile2")).toBe('"zeile1\nzeile2"');
    expect(formatCsvCell("zeile1\r\nzeile2")).toBe('"zeile1\r\nzeile2"');
    expect(formatCsvCell("einfach")).toBe("einfach");
  });

  it("laesst Umlaute und Sonderzeichen unveraendert", () => {
    expect(formatCsvCell("Großglockner über Stüdlgrat – schön")).toBe("Großglockner über Stüdlgrat – schön");
  });

  it("schreibt Zahlen mit Punkt oder auf Wunsch mit Dezimalkomma", () => {
    expect(formatCsvCell(12.5)).toBe("12.5");
    expect(formatCsvCell(12.5, { decimalComma: true })).toBe("12,5");
    expect(formatCsvCell(1200, { decimalComma: true })).toBe("1200");
    expect(formatCsvCell(-3.5, { decimalComma: true })).toBe("-3,5");
  });

  it("Dezimalkomma gilt nur fuer Zahlen, nicht fuer Text", () => {
    expect(formatCsvCell("3.5 km", { decimalComma: true })).toBe("3.5 km");
  });

  it("macht leere Werte und NaN zu leeren Feldern", () => {
    expect(formatCsvCell(null)).toBe("");
    expect(formatCsvCell(undefined)).toBe("");
    expect(formatCsvCell(Number.NaN)).toBe("");
  });

  it("entschaerft Formel-Injection in Textfeldern, nicht in Zahlen", () => {
    expect(formatCsvCell("=SUMME(A1)")).toBe("'=SUMME(A1)");
    expect(formatCsvCell("@cmd")).toBe("'@cmd");
    expect(formatCsvCell(-5)).toBe("-5");
  });

  it("quotet Kopfzeile bei Bedarf und behaelt Spaltenzahl", () => {
    const csv = buildCsv(["Titel; lang", "B"], [["a", null], ["b;c", 2]], { bom: false });
    expect(csv.split("\r\n")).toEqual(['"Titel; lang";B', "a;", '"b;c";2', ""]);
  });
});
