import { gzipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { GpxParseError, parseTrackFile } from "@/lib/gpx";
import { GunzipLimitError, gunzipLimited, MAX_UNZIPPED_TRACK_BYTES } from "@/lib/gpx/gunzip-limited";
import { fetchGpx } from "@/lib/importers/gpx-link";
import { processTrackFile, TrackImportError } from "@/lib/track-import";
import { fakeFetch } from "./importers/fake-fetch";

/** ~60 MB Nullbytes -> wenige KB gzip. */
const bomb = gzipSync(new Uint8Array(MAX_UNZIPPED_TRACK_BYTES + 10 * 1024 * 1024), { level: 9 });
/** Gleiche Bombe, aber ISIZE (letzte 4 Bytes) auf 0 gefaelscht -> Vorabpruefung greift nicht. */
const sneaky = bomb.slice();
sneaky.set([0, 0, 0, 0], sneaky.length - 4);

const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

describe("gunzipLimited", () => {
  it("entpackt normale Daten", () => {
    const text = "<gpx>".repeat(10_000);
    expect(new TextDecoder().decode(gunzipLimited(gzipSync(strToU8(text))))).toBe(text);
  });

  it("lehnt Bombe per ISIZE ab", () => {
    expect(bomb.length).toBeLessThan(200_000);
    expect(() => gunzipLimited(bomb)).toThrow(GunzipLimitError);
  });

  it("lehnt Bombe mit gefaelschter ISIZE beim Entpacken ab", () => {
    expect(() => gunzipLimited(sneaky)).toThrow(GunzipLimitError);
  });

  it("respektiert eine eigene Grenze", () => {
    expect(() => gunzipLimited(gzipSync(new Uint8Array(2000)), 1000)).toThrow(GunzipLimitError);
    expect(gunzipLimited(gzipSync(new Uint8Array(1000)), 1000)).toHaveLength(1000);
  });

  it("wirft bei kaputten Daten", () => {
    expect(() => gunzipLimited(new Uint8Array([1, 2, 3]))).toThrow();
    expect(() => gunzipLimited(new Uint8Array(0))).toThrow();
  });
});

describe("Bomben in den Aufrufern", () => {
  it("parseTrackFile", async () => {
    await expect(parseTrackFile("x.gpx.gz", ab(sneaky))).rejects.toThrow(GpxParseError);
  });
  it("processTrackFile", async () => {
    await expect(processTrackFile("x.gpx.gz", ab(sneaky))).rejects.toThrow(TrackImportError);
  });
  it("fetchGpx (GPX-Link)", async () => {
    const f = fakeFetch({ "https://a.de/t.gpx.gz": { body: sneaky, contentType: "application/gzip" } });
    await expect(fetchGpx(f, "https://a.de/t.gpx.gz")).rejects.toMatchObject({ code: "too_large" });
  });
});
