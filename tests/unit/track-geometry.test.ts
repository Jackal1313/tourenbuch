import { describe, expect, it } from "vitest";
import { cumulativeDistances, pointAtFraction, pointAtProfileDistance, summitPoint } from "@/lib/track-geometry";
import type { LngLat, ProfilePoint } from "@/lib/types";

const track: LngLat[] = [[11, 47], [11, 47.01], [11, 47.02]];
const profile: ProfilePoint[] = [[0, 1000], [1000, 2000], [2000, 1500]];

describe("Track-Geometrie", () => {
  const cum = cumulativeDistances(track);
  it("kumuliert Distanzen", () => {
    expect(cum[0]).toBe(0);
    expect(cum[2]).toBeGreaterThan(2200);
    expect(cum[2]).toBeLessThan(2250);
  });
  it("interpoliert am Streckenanteil", () => {
    expect(pointAtFraction(track, cum, 0)).toEqual([11, 47]);
    expect(pointAtFraction(track, cum, 1)).toEqual([11, 47.02]);
    expect(pointAtFraction(track, cum, 0.5)![1]).toBeCloseTo(47.01, 4);
    expect(pointAtFraction(track, cum, 2)).toEqual([11, 47.02]);
  });
  it("bildet Profil-Distanz auf den Track ab und findet den Gipfel", () => {
    expect(pointAtProfileDistance(track, cum, profile, 1000)![1]).toBeCloseTo(47.01, 4);
    expect(summitPoint(track, cum, profile)![1]).toBeCloseTo(47.01, 4);
    expect(summitPoint(track, cum, [])).toBeNull();
  });
});
