import { readFileSync } from "node:fs";
import { gunzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { processTrackFile, TrackImportError } from "@/lib/track-import";

const fixture = (name: string) => {
  const buf = readFileSync(`tests/fixtures/gpx/${name}`);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
};

describe("GPX-Verarbeitung fuer Touren", () => {
  it("liefert Kennzahlen, vereinfachten Track, Profil, Startpunkt und komprimiertes Original", async () => {
    const t = await processTrackFile("alpine-climb.gpx", fixture("alpine-climb.gpx"));
    expect(t.distanceM).toBeGreaterThan(1000);
    expect(t.ascentM).toBeGreaterThan(0);
    expect(t.maxAltM).toBeGreaterThan(700);
    expect(t.track.length).toBeGreaterThanOrEqual(2);
    expect(t.startPoint[0]).toBeCloseTo(11.105, 3);
    expect(t.startPoint[1]).toBeCloseTo(47.42, 3);
    expect(t.profile!.points.length).toBeGreaterThan(1);
    expect(t.startedAtMs).toBe(Date.parse("2026-05-12T07:30:00.000Z"));
    expect(strFromU8(gunzipSync(t.gpxGz))).toContain("<trkpt");
  });

  it("vereinfacht (weniger Punkte als das Original)", async () => {
    const t = await processTrackFile("alpine-climb.gpx", fixture("alpine-climb.gpx"));
    const original = strFromU8(gunzipSync(t.gpxGz)).match(/<trkpt/g)!.length;
    expect(t.track.length).toBeLessThan(original);
  });

  it("wirft verstaendliche Fehler bei leeren oder fremden Dateien", async () => {
    await expect(processTrackFile("x.gpx", new ArrayBuffer(0))).rejects.toBeInstanceOf(TrackImportError);
    await expect(processTrackFile("x.txt", new TextEncoder().encode("hallo").buffer as ArrayBuffer)).rejects.toBeInstanceOf(TrackImportError);
    await expect(processTrackFile("x.gpx", new TextEncoder().encode("<gpx></gpx>").buffer as ArrayBuffer)).rejects.toBeInstanceOf(TrackImportError);
  });

  it("lehnt Dateien ueber 15 MB ab", async () => {
    await expect(processTrackFile("big.gpx", new ArrayBuffer(16 * 1024 * 1024))).rejects.toThrow(/15 MB/);
  });
});
