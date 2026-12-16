import { describe, expect, it } from "vitest";
import { findImporter, importFromUrl } from "@/lib/importers";
import { alpenvereinaktiv } from "@/lib/importers/alpenvereinaktiv";
import { BLOCKED_BY_SITE_MESSAGE } from "@/lib/importers/errors";
import { eventFromError } from "@/lib/importers/events";
import { hikr } from "@/lib/importers/hikr";
import { outdooractive } from "@/lib/importers/outdooractive";
import { fakeFetch } from "./fake-fetch";

const HIKR = "https://www.hikr.org/tour/post43451.html";
const AVA = "https://www.alpenvereinaktiv.com/de/tour/watzmannhaus-und-zurueck/120043357/";
const OA = "https://www.outdooractive.com/de/route/bergtour/berchtesgadener-land/bergtourklassiker-die-watzmannueberschreitung/100771451/";

describe("URL-Erkennung", () => {
  const yes = (imp: { canHandle(u: URL): boolean }, ...urls: string[]) => urls.forEach((u) => expect(imp.canHandle(new URL(u)), u).toBe(true));
  const no = (imp: { canHandle(u: URL): boolean }, ...urls: string[]) => urls.forEach((u) => expect(imp.canHandle(new URL(u)), u).toBe(false));

  it("hikr.org", () => {
    yes(hikr, HIKR, "https://hikr.org/tour/post1.html", "https://www.hikr.org/de/tour/post74223.html", "https://m.hikr.org/tour/post9.html");
    no(hikr, "https://www.hikr.org/", "https://www.hikr.org/dir/Rotwand_6896/", "https://www.hikr.org/gallery/photo1.html", "https://example.com/tour/post1.html");
    expect(findImporter(HIKR)?.id).toBe("hikr");
  });

  it("alpenvereinaktiv.com", () => {
    yes(alpenvereinaktiv, AVA, "https://www.alpenvereinaktiv.com/en/tour/watzmann/102247226", "https://alpenvereinaktiv.com/it/tour/x/1/");
    no(alpenvereinaktiv, "https://www.alpenvereinaktiv.com/de/bewirtschaftete-huette/watzmannhaus/6938783/", "https://www.alpenvereinaktiv.com/de/", "https://example.com/de/tour/x/1/");
    expect(findImporter(AVA)?.id).toBe("alpenvereinaktiv");
  });

  it("outdooractive.com (Sprachen, Kurzlinks, oa.mg)", () => {
    yes(
      outdooractive,
      OA,
      "https://www.outdooractive.com/en/route/mountain-hike/bayern/watzmann-crossing/6623068/",
      "https://www.outdooractive.com/r/102741045",
      "https://www.outdooractive.com/de/r/102741045/",
      "https://outdooractive.com/de/route/102741045",
      "https://oa.mg/abcd1",
    );
    no(outdooractive, "https://www.outdooractive.com/de/", "https://www.outdooractive.com/de/poi/x/1/", "https://oa.mg/", "https://example.com/r/1");
    expect(findImporter(OA)?.id).toBe("outdooractive");
    expect(outdooractive.label).toBe("Outdooractive");
  });
});

describe("Sperre der Seite (nicht umgehen)", () => {
  it("hikr: Cloudflare-Pruefseite (403) -> blocked_by_site", async () => {
    const fetchFn = fakeFetch({ [HIKR]: { file: "blocked/hikr-challenge.html", status: 403, headers: { "cf-mitigated": "challenge" } } });
    await expect(hikr.parse(new URL(HIKR), fetchFn)).rejects.toMatchObject({ code: "blocked_by_site", message: BLOCKED_BY_SITE_MESSAGE });
    expect(fetchFn.calls).toEqual([HIKR]);
  });

  it("Pruefseite auch bei Status 200 -> blocked_by_site", async () => {
    const fetchFn = fakeFetch({ [HIKR]: { file: "blocked/hikr-challenge.html" } });
    await expect(hikr.parse(new URL(HIKR), fetchFn)).rejects.toMatchObject({ code: "blocked_by_site" });
  });

  it("alpenvereinaktiv und Outdooractive: nginx 403 -> blocked_by_site, Meldung mit GPX-Hinweis", async () => {
    const ava = fakeFetch({ [AVA]: { file: "blocked/nginx-403.html", status: 403 } });
    await expect(alpenvereinaktiv.parse(new URL(AVA), ava)).rejects.toMatchObject({ code: "blocked_by_site" });
    const oa = fakeFetch({ [OA]: { file: "blocked/nginx-403.html", status: 403 } });
    await expect(outdooractive.parse(new URL(OA), oa)).rejects.toMatchObject({ code: "blocked_by_site", message: expect.stringContaining("GPX herunterladen und hochladen") });
  });

  it("429 -> blocked_by_site; 404 bleibt http_error; 503 ohne Pruefseite ist ein normaler Fehler", async () => {
    await expect(outdooractive.parse(new URL(OA), fakeFetch({ [OA]: { status: 429, body: "" } }))).rejects.toMatchObject({ code: "blocked_by_site" });
    await expect(outdooractive.parse(new URL(OA), fakeFetch({}))).rejects.toMatchObject({ code: "http_error" });
    await expect(outdooractive.parse(new URL(OA), fakeFetch({ [OA]: { status: 503, body: "<html><title>Wartung</title></html>" } }))).rejects.toMatchObject({ code: "http_error" });
  });

  it("importFromUrl faellt bei Sperre NICHT auf OpenGraph zurueck und zaehlt als Fehler der Seite", async () => {
    const fetchFn = fakeFetch({ [AVA]: { status: 403, body: "" } });
    await expect(importFromUrl(AVA, { fetchFn })).rejects.toMatchObject({ code: "blocked_by_site" });
    expect(fetchFn.calls).toEqual([AVA]);
    expect(eventFromError(new URL(AVA), { code: "blocked_by_site" })).toEqual({ site: "alpenvereinaktiv", ok: false, errorCode: "blocked_by_site" });
  });
});

describe("ohne Sperre: allgemeine Auswertung (OpenGraph/JSON-LD + GPX-Link)", () => {
  const page = `<html><head><title>Watzmann – Tour</title><meta property="og:title" content="Watzmannhaus und zurück"><meta property="og:image" content="/img/a.jpg"><meta property="og:description" content="Wanderung, Distanz: 9,5 km, Aufstieg: 1.100 Hm"></head><body><a href="/download/tour.gpx">GPX</a></body></html>`;
  const gpx = `<gpx><trk><trkseg><trkpt lat="47.5" lon="12.9"><ele>600</ele></trkpt><trkpt lat="47.51" lon="12.91"><ele>700</ele></trkpt></trkseg></trk></gpx>`;

  it("liefert Titel, Bild, Kennzahlen und GPX", async () => {
    const fetchFn = fakeFetch({ [OA]: { body: page }, "https://www.outdooractive.com/download/tour.gpx": { body: gpx, contentType: "application/gpx+xml" } });
    const t = await outdooractive.parse(new URL(OA), fetchFn);
    expect(t).toMatchObject({ title: "Watzmannhaus und zurück", sourceUrl: OA, imageUrl: "https://www.outdooractive.com/img/a.jpg", distanceM: 9500, ascentM: 1100 });
    expect(t.gpx).toContain("<trkpt");
  });
});
