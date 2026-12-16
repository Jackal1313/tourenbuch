/**
 * hoehenrausch.de: Tourenseiten unter `/berge/<berg>[/<variante>]/`. Die Seiten haben keine OpenGraph-Tags
 * und (meist) kein JSON-LD, dafuer feste Kennzahlen-Boxen (`.tourdaten-box`), eine Schwierigkeitsplakette
 * (`/schwierigkeitsskala/#bergtour-2`, `#klettersteig-3`, `#skitour-2`), die Abschnitte "Wegverlauf",
 * "Charakter", "Koordinaten des Ausgangspunkts" und eine oeffentliche GPX-Datei
 * (`<div class="gpxview:/berge/.../gps-track/x.gpx:OpenTopo">`).
 */
import type { ImportedTour, Importer, TourType } from "../types";
import { ImportError } from "./errors";
import { fetchPage } from "./fetch-page";
import { findGpxLinks, tryFetchGpx } from "./gpx-link";
import { absoluteUrl, loadHtml, mapDifficulty, mapTourType, parseAltitude, parseDistanceKm, parseDuration, parseGermanDate, type Doc } from "./html";

const clean = (s: string | undefined | null) => (s ?? "").replace(/\s+/g, " ").trim();

/** Seitentypen der Plakette (Anker `#<typ>-<n>` der Schwierigkeitsskala) -> Tourtyp. */
const KIND_TYPES: Record<string, TourType> = {
  klettersteig: "via_ferrata",
  skitour: "ski_tour",
  schneeschuh: "snowshoe",
  schneeschuhtour: "snowshoe",
};

/** Nebenseiten einer Tour (Bilder, Gipfelbuch, GPS-Track, ...), die keine Tourbeschreibung sind. */
const SUBPAGES = new Set(["bilder", "gipfelbuch", "gps-track", "druckversion"]);

function isTourPath(pathname: string): boolean {
  const parts = pathname.split("/").filter(Boolean);
  // `/berge/<berg>/` (Gipfeltouren) und `/wandern/<rubrik>/<tour>/` (z.B. Kinder-/Winterwanderungen, gleiche Vorlage)
  if (!(parts[0] === "berge" ? parts.length >= 2 : parts[0] === "wandern" && parts.length >= 3)) return false;
  if (/\.(php|html?|gpx|jpe?g|png)$/i.test(parts[parts.length - 1])) return false;
  return !parts.some((p, i) => i > 0 && SUBPAGES.has(p));
}

/** Text des ersten `<p>` nach der Ueberschrift, die mit `heading` beginnt. */
function sectionText(doc: Doc, heading: RegExp): string | undefined {
  let found: string | undefined;
  doc("h2").each((_, el) => {
    if (found !== undefined || !heading.test(clean(doc(el).text()))) return;
    const p = doc(el).nextAll("p").first();
    found = clean(p.text()) || undefined;
  });
  return found;
}

/** Kennzahlen-Boxen: Titel -> Wert; "Hoehenmeter" kommt zweimal (Aufstieg, Abstieg), erkannt am Icon-Alt bzw. Reihenfolge. */
function readFacts(doc: Doc) {
  const facts: Record<string, string> = {};
  const heights: string[] = [];
  let ascent: string | undefined;
  let descent: string | undefined;
  doc(".tourdaten-box").each((_, el) => {
    const box = doc(el);
    const title = clean(box.find(".tourdaten-title").text());
    const value = clean(box.find(".tourdaten-text > div").not(".tourdaten-title").first().text());
    if (!title || !value) return;
    if (/^h[öo]henmeter/i.test(title)) {
      const alt = clean(box.find("img").attr("alt"));
      if (/aufstieg/i.test(alt)) ascent = value;
      else if (/abstieg/i.test(alt)) descent = value;
      else heights.push(value);
    } else {
      facts[title.toLowerCase()] = value;
    }
  });
  ascent ??= heights[0];
  descent ??= heights[1];
  return { facts, ascent, descent };
}

const HUT_RE = /(h[üu]tte|haus|alm|biwak|rifugio)(\s|$)/i;

export const hoehenrausch: Importer = {
  id: "hoehenrausch",
  label: "hoehenrausch.de",
  canHandle: (url) => /(^|\.)hoehenrausch\.de$/i.test(url.hostname) && isTourPath(url.pathname),
  async parse(url, fetchFn) {
    const page = await fetchPage(fetchFn, url);
    const doc = loadHtml(page.text());
    const pageUrl = new URL(page.url);

    const h1 = clean(doc(".content-text h1, h1").first().text());
    if (!h1) throw new ImportError("parse_failed", "Auf der Seite wurde keine Tourüberschrift gefunden.");
    // "Rotwand (1884 m)" / "Wetterkreuzspitze (2256 m) als Skitour"
    const peakName = /^(.+?)\s*\(\s*\d[\d.]*\s*m\s*\)/.exec(h1)?.[1]?.trim();
    const title = clean(h1.replace(/\s*\(\s*\d[\d.]*\s*m\s*\)/, ""));
    const tour: ImportedTour = { title, sourceUrl: url.href };

    // Plakette: Anker "#bergtour-2" + Beschriftung ("T2", "C", "2")
    const badge = doc("a[href*='schwierigkeitsskala'] .difficulty__badge").first();
    const kind = /#([a-z]+)-\d/i.exec(badge.closest("a").attr("href") ?? "")?.[1]?.toLowerCase();
    const grade = clean(badge.text());
    if (kind === "bergtour" && grade) {
      const diff = mapDifficulty(grade, { words: false });
      if (diff.length) tour.difficulty = diff;
    } else if (kind === "klettersteig" && grade) {
      const diff = mapDifficulty(`Klettersteig ${grade}`, { words: false });
      if (diff.length) tour.difficulty = diff;
    }
    // Skitouren nutzen eine eigene Skala 1-6; keine sichere Entsprechung -> weglassen.

    const type: TourType | undefined =
      (kind && KIND_TYPES[kind]) ||
      (kind === "bergtour" ? (tour.difficulty?.[0]?.grade === "T1" ? "hike" : "mountain_hike") : undefined) ||
      mapTourType(h1);
    if (type) tour.type = type;

    const { facts, ascent, descent } = readFacts(doc);
    const dist = parseDistanceKm(facts["strecke"]);
    if (dist && dist > 0) tour.distanceM = dist;
    const maxAlt = parseAltitude(facts["höchster punkt"]);
    if (maxAlt && maxAlt > 0) tour.maxAltM = maxAlt;
    const asc = parseAltitude(ascent);
    if (asc && asc > 0) tour.ascentM = asc;
    const desc = parseAltitude(descent);
    if (desc && desc > 0) tour.descentM = desc;
    const up = parseDuration(facts["aufstiegszeit"]);
    // Rueckweg heisst je nach Seite "Abstiegszeit" oder (Rodeltouren) "Abfahrt"
    const down = parseDuration(facts["abstiegszeit"] ?? facts["abfahrt"] ?? facts["abfahrtszeit"]);
    if (up) tour.durationS = up + (down ?? 0);

    const route = sectionText(doc, /^Wegverlauf/i);
    if (peakName) tour.peaks = [route ? { name: peakName, route } : { name: peakName }];
    if (route) {
      const huts = new Set<string>();
      for (const part of route.split(/\s+[-–]\s+/)) {
        const name = clean(part.replace(/\([^)]*\)/g, ""));
        if (name && HUT_RE.test(name) && !/parkplatz|klettersteig/i.test(name) && name !== peakName) huts.add(name);
      }
      if (huts.size) tour.huts = [...huts].map((name) => ({ name }));
    }

    const date = /Datum der Tour:?\s*(\d{1,2}\.\d{1,2}\.\d{2,4})/i.exec(clean(doc(".autorenbox").text()))?.[1];
    const iso = parseGermanDate(date);
    if (iso) tour.date = iso;

    const coords = /(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.exec(sectionText(doc, /^Koordinaten des Ausgangspunkts/i) ?? "");
    if (coords) tour.startPoint = { lat: Number(coords[1]), lon: Number(coords[2]) };

    const description = clean(doc('meta[name="description"]').attr("content"));
    if (description) tour.description = description;
    const notes = sectionText(doc, /^Charakter/i);
    if (notes) tour.notes = notes;

    const image = absoluteUrl(pageUrl, doc(".left-image img").first().attr("src") ?? doc("meta[property='og:image']").attr("content"));
    if (image) tour.imageUrl = image;

    // GPX: Karten-Container "gpxview:<pfad>.gpx:<Karte>", sonst Download-Links
    const viewer = /gpxview:([^\s:]+\.gpx)/i.exec(doc("[class*='gpxview:']").first().attr("class") ?? "")?.[1];
    const candidates = [absoluteUrl(pageUrl, viewer), ...findGpxLinks(doc, pageUrl)].filter((u): u is string => Boolean(u));
    for (const link of new Set(candidates)) {
      const gpx = await tryFetchGpx(fetchFn, link);
      if (gpx) {
        tour.gpx = gpx;
        break;
      }
    }
    return tour;
  },
};
