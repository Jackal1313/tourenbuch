import { describe, expect, it } from "vitest";
import { lineStringToEwkt, parseEwkbHex, pointToEwkt } from "@/lib/db/postgis";

describe("PostGIS (E)WKB/EWKT", () => {
  it("dekodiert LineString aus PostGIS-Ausgabe", () => {
    const hex =
      "0102000020E61000000300000000000000000027400000000000A04740000000000040284000000000004048400000000000002A400000000000004740";
    expect(parseEwkbHex(hex)).toEqual({
      type: "LineString",
      coordinates: [
        [11.5, 47.25],
        [12.125, 48.5],
        [13, 46],
      ],
    });
  });

  it("dekodiert Point", () => {
    const g = parseEwkbHex("0101000020E6100000DD240681956329407DAEB6627F894740");
    expect(g.type).toBe("Point");
    expect(g.coordinates[0]).toBeCloseTo(12.6945, 6);
    expect(g.coordinates[1]).toBeCloseTo(47.0742, 6);
  });

  it("ignoriert Z-Werte", () => {
    expect(parseEwkbHex("01010000a0e6100000000000000000f03f00000000000000400000000000000840")).toEqual({
      type: "Point",
      coordinates: [1, 2],
    });
  });

  it("schreibt EWKT", () => {
    expect(pointToEwkt([12.6945, 47.0742])).toBe("SRID=4326;POINT(12.6945 47.0742)");
    expect(lineStringToEwkt([[11.5, 47.25], [12, 48]])).toBe("SRID=4326;LINESTRING(11.5 47.25,12 48)");
    expect(() => lineStringToEwkt([[1, 2]])).toThrow();
    expect(() => pointToEwkt([Number.NaN, 1])).toThrow();
  });
});
