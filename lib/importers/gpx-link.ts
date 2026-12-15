/**
 * GPX fuer `ImportedTour.gpx` beschaffen: verlinkte Datei laden, Links auf einer Seite finden,
 * oder aus Koordinaten erzeugen. Das Ergebnis ist immer GPX-Text; der Import-Ablauf schickt ihn
 * durch dieselbe Verarbeitung wie einen Datei-Upload (`processTrackFile`).
 */
import { strFromU8 } from "fflate";
import { GunzipLimitError, gunzipLimited } from "../gpx/gunzip-limited";
import { toGpx, type TrackPoint } from "../gpx";
import { ImportError } from "./errors";
import { fetchPage } from "./fetch-page";
import { absoluteUrl, type Doc } from "./html";

/** Prueft grob, ob Text GPX ist (`<gpx`-Element mit mindestens einem Punkt). */
export function looksLikeGpx(text: string): boolean {
  return /<gpx[\s>]/i.test(text) && /<(trkpt|rtept|wpt)\b/i.test(text);
}

/**
 * GPX-Datei von `url` laden (ueber `fetchFn`) und als Text liefern; erkennt gzip.
 * Wirft `ImportError` (`parse_failed`), wenn die Antwort kein GPX ist.
 */
export async function fetchGpx(fetchFn: typeof fetch, url: string | URL, init?: RequestInit): Promise<string> {
  const page = await fetchPage(fetchFn, url, init);
  let bytes = new Uint8Array(page.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      bytes = gunzipLimited(bytes);
    } catch (e) {
      if (e instanceof GunzipLimitError) throw new ImportError("too_large", "Die GPX-Datei ist entpackt zu groß.", { cause: e });
      throw new ImportError("parse_failed", "Die GPX-Datei konnte nicht entpackt werden.", { cause: e });
    }
  }
  const text = strFromU8(bytes).replace(/^﻿/, "");
  if (!looksLikeGpx(text)) throw new ImportError("parse_failed", "Der Link enthält keine gültige GPX-Datei.");
  return text;
}

/** Wie `fetchGpx`, gibt aber `undefined` zurueck statt zu werfen (GPX ist meist optional). */
export async function tryFetchGpx(fetchFn: typeof fetch, url: string | URL, init?: RequestInit): Promise<string | undefined> {
  try {
    return await fetchGpx(fetchFn, url, init);
  } catch {
    return undefined;
  }
}

/** Links auf der Seite, die nach GPX-Download aussehen (`.gpx`, `download=gpx`, `/gpx`), absolut und eindeutig. */
export function findGpxLinks(doc: Doc, base: string | URL): string[] {
  const out = new Set<string>();
  doc("a[href], link[href]").each((_, el) => {
    const href = doc(el).attr("href");
    if (!href) return;
    if (/\.gpx(\?|#|$)/i.test(href) || /[?&](?:format|type|download)=gpx\b/i.test(href) || /\/gpx(\/|\?|$)/i.test(href) || /gpx/i.test(doc(el).attr("download") ?? "")) {
      const abs = absoluteUrl(base, href);
      if (abs) out.add(abs);
    }
  });
  return [...out];
}

/** GPX-Text aus Koordinaten (z. B. aus einer JSON-API); `ele` in m, `time` in epoch ms optional. */
export function gpxFromPoints(points: TrackPoint[], name?: string): string {
  if (points.length < 2) throw new ImportError("parse_failed", "Der Track enthält zu wenige Punkte.");
  return toGpx(points, name ? { name } : {});
}
