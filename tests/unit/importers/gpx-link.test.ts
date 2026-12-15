import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { fetchGpx, findGpxLinks, gpxFromPoints, looksLikeGpx, tryFetchGpx } from "@/lib/importers/gpx-link";
import { loadHtml } from "@/lib/importers/html";
import { parseGpx } from "@/lib/gpx";
import { fakeFetch } from "./fake-fetch";

const sample = readFileSync(join(process.cwd(), "tests", "fixtures", "gpx", "alpine-climb.gpx"), "utf8");

describe("gpx-link", () => {
  it("laedt GPX (auch gzip) und erkennt Nicht-GPX", async () => {
    const f = fakeFetch({
      "https://a.de/t.gpx": { body: sample, contentType: "application/gpx+xml" },
      "https://a.de/t.gpx.gz": { body: gzipSync(sample), contentType: "application/gzip" },
      "https://a.de/seite": { body: "<html>kein gpx</html>" },
    });
    expect(await fetchGpx(f, "https://a.de/t.gpx")).toContain("<trkpt");
    expect(await fetchGpx(f, "https://a.de/t.gpx.gz")).toContain("<trkpt");
    await expect(fetchGpx(f, "https://a.de/seite")).rejects.toMatchObject({ code: "parse_failed" });
    await expect(fetchGpx(f, "https://a.de/fehlt")).rejects.toMatchObject({ code: "http_error" });
    expect(await tryFetchGpx(f, "https://a.de/seite")).toBeUndefined();
  });

  it("findet GPX-Links absolut und ohne Dubletten", () => {
    const doc = loadHtml('<a href="/dl/tour.gpx">GPX</a><a href="tour.gpx?x=1">GPX</a><a href="/dl/tour.gpx">dup</a><a href="/other">x</a><a href="/api/tour/5/gpx">y</a>');
    expect(findGpxLinks(doc, "https://a.de/tours/5")).toEqual(["https://a.de/dl/tour.gpx", "https://a.de/tours/tour.gpx?x=1", "https://a.de/api/tour/5/gpx"]);
  });

  it("gpxFromPoints erzeugt von lib/gpx lesbares GPX", async () => {
    const gpx = gpxFromPoints([{ lat: 47, lon: 11, ele: 1000 }, { lat: 47.01, lon: 11.01, ele: 1100 }], "Test & Co");
    expect(looksLikeGpx(gpx)).toBe(true);
    const parsed = await parseGpx(gpx);
    expect(parsed.points).toHaveLength(2);
    expect(parsed.name).toBe("Test & Co");
    expect(() => gpxFromPoints([{ lat: 1, lon: 1 }])).toThrow();
  });
});
