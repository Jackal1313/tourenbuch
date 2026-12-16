import { beforeEach, describe, expect, it, vi } from "vitest";

const getBlob = vi.fn();
vi.mock("@/lib/storage", () => ({ getBlobStore: () => ({ get: getBlob }) }));
const resolveOrCount = vi.fn();
vi.mock("@/lib/public-link-http", () => ({
  PUBLIC_HEADERS: {},
  publicNotFound: () => new Response("nf", { status: 404 }),
  resolveOrCount: (t: unknown) => resolveOrCount(t),
}));
const getPublicGpxTour = vi.fn();
vi.mock("@/lib/db/repos/public-share", () => ({ getPublicGpxTour: (...a: unknown[]) => getPublicGpxTour(...a) }));

import { publicGpxResponse } from "@/lib/public-gpx";
import { buildPublicTourGpx } from "@/lib/tour-gpx";

const track: [number, number][] = [
  [11.1, 47.1],
  [11.2, 47.2],
];

describe("oeffentlicher GPX-Download", () => {
  beforeEach(() => {
    getBlob.mockReset();
    resolveOrCount.mockReset();
    getPublicGpxTour.mockReset();
  });

  it("buildPublicTourGpx: nur Name und Punkte, keine Zeit/Extensions/Geraet", () => {
    const gpx = buildPublicTourGpx({ title: "Gipfel <1>", track })!;
    expect(gpx).toContain("<name>Gipfel &lt;1&gt;</name>");
    expect(gpx).not.toMatch(/<time>|<extensions>|<desc>|<author>|garmin|hr>/i);
    expect(gpx).toContain('creator="Tourenbuch"');
    expect(buildPublicTourGpx({ title: "x", track: null })).toBeNull();
    expect(buildPublicTourGpx({ title: "x", track: [[1, 2]] })).toBeNull();
  });

  it("Antwort liefert nie die Original-Datei, auch wenn gpxKey gesetzt ist", async () => {
    resolveOrCount.mockResolvedValue({ kind: "tour", tourId: "t1" });
    getBlob.mockResolvedValue(new Uint8Array([1, 2, 3]));
    getPublicGpxTour.mockResolvedValue({ title: "Tour", gpxKey: "gpx/secret.gpx.gz", track });
    const res = await publicGpxResponse("tok", null);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("<trkpt");
    expect(body).not.toMatch(/<time>|<extensions>/);
    expect(getBlob).not.toHaveBeenCalled();
  });
});
