import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildGpxZip, gpxFileName, slugify, uniqueFileNames } from "@/lib/gpx-zip";

describe("Dateinamen", () => {
  it("slugify: Umlaute ausgeschrieben, nur ASCII, begrenzt", () => {
    expect(slugify("Großglockner – Stüdlgrat (Übung)")).toBe("Grossglockner-Stuedlgrat-Uebung");
    expect(slugify("../../etc/passwd")).toBe("etc-passwd");
    expect(slugify("a\\b:c*d?e\"f<g>h|i")).toBe("a-b-c-d-e-f-g-h-i");
    expect(slugify("😀😀")).toBe("tour");
    expect(slugify("x".repeat(200)).length).toBe(60);
  });

  it("datum-titel.gpx, ohne Datum Platzhalter", () => {
    expect(gpxFileName("2026-07-01", "Hochkönig Runde")).toBe("2026-07-01-Hochkoenig-Runde.gpx");
    expect(gpxFileName(null, "Tour")).toBe("ohne-datum-Tour.gpx");
    expect(gpxFileName("kaputt", "../x")).toBe("ohne-datum-x.gpx");
  });

  it("gleiche Namen werden nummeriert (auch case-insensitiv)", () => {
    expect(uniqueFileNames(["a.gpx", "a.gpx", "A.gpx", "b.gpx"])).toEqual(["a.gpx", "a-2.gpx", "A-3.gpx", "b.gpx"]);
  });
});

describe("buildGpxZip", () => {
  it("enthaelt jede GPX unter ihrem Namen, unveraendert", () => {
    const { zip, names } = buildGpxZip([
      { date: "2026-07-01", title: "Tour A", gpx: "<gpx>A</gpx>" },
      { date: "2026-07-01", title: "Tour A", gpx: "<gpx>A2</gpx>" },
      { date: null, title: "Ümläut", gpx: "<gpx>Ü</gpx>" },
    ]);
    expect(names).toEqual(["2026-07-01-Tour-A.gpx", "2026-07-01-Tour-A-2.gpx", "ohne-datum-Uemlaeut.gpx"]);
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual([...names].sort());
    expect(strFromU8(files["2026-07-01-Tour-A-2.gpx"]!)).toBe("<gpx>A2</gpx>");
    expect(strFromU8(files["ohne-datum-Uemlaeut.gpx"]!)).toBe("<gpx>Ü</gpx>");
  });
});
