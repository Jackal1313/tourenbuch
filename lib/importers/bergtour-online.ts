/**
 * Importer fuer bergtour-online.de (WordPress, UTF-8). Tour-Seiten liegen unter
 * `/bergtouren/<kategorie>/…/<tour>/`, `/skitouren/<kategorie>/<tour>/` und `/mountainbike-touren/…`.
 *
 * Datenquellen auf der Seite:
 *  - `<h1>`: "Wallberg (leicht, 600hm, 3:15h)" -> Titel ohne die Klammer (die Klammer enthaelt bei Kletter-/Klettersteigtouren den Grad)
 *  - `.bto-steckbrief` mit Zeilen `.bsb-l` (Etikett) / `.bsb-w` (Wert): Laenge, Gehzeit, Hoehenmeter, Schwierigkeit,
 *    Einkehr (am Start/Ziel), "Start fuers Auto" (Google-Maps-Link mit Koordinaten)
 *  - Absatz direkt vor dem Steckbrief = Kurzbeschreibung; `og:image` = Bild
 *  - Gipfelhoehe: "Wallberg (1722m)" im Artikeltext
 *  - GPX: `.btk[data-gpx]` (Tourenkarte), sonst erster GPX-Link der Seite
 * Tourtyp aus dem URL-Pfad (Rubrik), Rueckfall Schlagwoerter aus JSON-LD.
 */
import type { DifficultyRating, ImportedTour, Importer, TourType } from "../types";
import { ImportError } from "./errors";
import { fetchPage } from "./fetch-page";
import { findGpxLinks, tryFetchGpx } from "./gpx-link";
import { absoluteUrl, findJsonLd, getJsonLd, getOpenGraph, loadHtml, mapDifficulty, mapTourType, parseAltitude, parseDistanceKm, parseDuration } from "./html";

const clean = (s: string | undefined | null) => (s ?? "").replace(/\s+/g, " ").trim();

/** Rubrik im URL-Pfad -> Tourtyp (zuverlaessiger als Textsuche, z. B. "alpineklettertouren"). */
function typeFromPath(pathname: string): TourType | undefined {
  if (/\/klettersteige\//i.test(pathname)) return "via_ferrata";
  if (/^\/skitouren\//i.test(pathname)) return "ski_tour";
  if (/^\/mountainbike-touren\//i.test(pathname)) return "bike";
  if (/\/hochtouren\//i.test(pathname)) return "alpine";
  if (/\/alpineklettertouren\//i.test(pathname)) return "climbing";
  if (/\/bergwanderungen\//i.test(pathname)) return "mountain_hike";
  return undefined;
}

/** Franzoesische Gesamtbewertung (PD/AD/D/TD/ED) -> SAC-Hochtourenskala. */
const FRENCH_TO_SAC: Record<string, string> = { PD: "WS", AD: "ZS", D: "S", TD: "SS", ED: "AS" };

/** "Wallberg (leicht, 600hm, 3:15h)" -> { name: "Wallberg", paren: "leicht, 600hm, 3:15h" } */
function splitTitle(h1: string): { name: string; paren?: string } {
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(h1);
  return m ? { name: clean(m[1]), paren: clean(m[2]) } : { name: clean(h1) };
}

/** Name -> Gipfel + optional Route: "Fleischbank Nordgrat" -> Fleischbank / Nordgrat; "Steinplatte Skitour" -> Steinplatte. */
function peakFromName(rawName: string): { name: string; route?: string } | undefined {
  const name = clean(rawName.replace(/\s+(?:Skitour|Wanderung|Rundwanderung|Hochtour|Klettertour)$/i, ""));
  if (!name) return undefined;
  const m = /^(\S+)\s+(\S*(?:grat|weg|kante|wand|route|pfeiler|couloir|rinne|überschreitung))$/i.exec(name);
  return m ? { name: m[1]!, route: m[2]! } : { name };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const bergtourOnline: Importer = {
  id: "bergtour-online",
  label: "bergtour-online.de",
  canHandle: (url) => /(^|\.)bergtour-online\.de$/i.test(url.hostname) && /^\/(?:bergtouren|skitouren|mountainbike-touren)\/[^/]+\/[^/]+/i.test(url.pathname),
  async parse(url, fetchFn) {
    const page = await fetchPage(fetchFn, url);
    const doc = loadHtml(page.text());
    const pageUrl = new URL(page.url);

    const box = doc(".bto-steckbrief").first();
    if (!box.length) throw new ImportError("parse_failed", "Auf der Seite wurde kein Tourensteckbrief gefunden.");

    const og = getOpenGraph(doc);
    const h1 = clean(doc("h1").first().text()) || clean((og.title ?? "").replace(/\s*\|.*$/, ""));
    const { name, paren } = splitTitle(h1);
    if (!name) throw new ImportError("parse_failed", "Auf der Seite wurde kein Titel gefunden.");
    const tour: ImportedTour = { title: name, sourceUrl: url.href };

    // Steckbrief-Zeilen: Etikett -> Wert (ohne "derzeit geoeffnet"-Hinweise und Routenlinks)
    const rows: { label: string; value: string; hut: string[] }[] = [];
    box.find(".bsb-z").each((_, el) => {
      const row = doc(el);
      const label = clean(row.find(".bsb-l").text());
      const cell = row.find(".bsb-w").first().clone();
      cell.find("small, .bsb-auf, .bsb-zu").remove();
      const links = cell.find("a.bsb-ek").map((__, a) => clean(doc(a).text())).get();
      cell.find('a[href*="google.com/maps"]').remove();
      rows.push({ label, value: clean(cell.text()), hut: links });
    });
    const get = (re: RegExp) => rows.find((r) => re.test(r.label));

    const dist = parseDistanceKm(get(/^L[äa]nge/i)?.value);
    if (dist && dist > 0) tour.distanceM = dist;
    const dur = parseDuration(get(/^Gehzeit/i)?.value);
    if (dur && dur > 0) tour.durationS = dur;
    const asc = parseAltitude(get(/^H[öo]henmeter/i)?.value);
    if (asc && asc > 0) tour.ascentM = asc;

    const type = typeFromPath(pageUrl.pathname) ?? mapTourType(String(findJsonLd(getJsonLd(doc), "Article")?.keywords ?? ""));
    if (type) tour.type = type;

    // Schwierigkeit: Steckbrief-Feld ("Leicht, T2"; nur Grade, keine Woerter wie "Mittel"), Klammer im Titel, "Art:"-Zeile
    const art = clean(/Art:\s*([^\n]*?)(?=\s+(?:H[öo]henmeter|Kondition|Technik|Ausr[üu]stung):|$)/.exec(clean(doc("#omc-full-article").text().slice(0, 20_000)))?.[1]);
    const hints: string[] = [get(/^Schwierigkeit/i)?.value ?? ""];
    const grade = paren?.split(",")[0]?.trim() ?? "";
    if (type === "via_ferrata" && /^[A-F](?:\/[A-F])?$/.test(grade)) hints.push(`Klettersteig ${grade}`);
    if ((type === "climbing" || type === "alpine") && /^(?:XII|XI|X|IX|VIII|VII|VI|IV|V|III|II|I)[+-]?$/.test(grade)) hints.push(`UIAA ${grade}`);
    const alpine = /\((PD|AD|D|TD|ED)[+-]?\s*(?:,\s*((?:XII|XI|X|IX|VIII|VII|VI|IV|V|III|II|I)[+-]?))?\s*\)/.exec(art);
    if (alpine && type === "alpine") {
      hints.push(`Hochtour: ${FRENCH_TO_SAC[alpine[1]!]}`);
      if (alpine[2]) hints.push(`UIAA ${alpine[2]}`);
    }
    const difficulty: DifficultyRating[] = mapDifficulty(hints.join(" "), { words: false });
    if (difficulty.length) tour.difficulty = difficulty;

    // Einkehr -> Huetten
    const huts = rows
      .filter((r) => /^Einkehr/i.test(r.label))
      .flatMap((r) => r.hut)
      .flatMap((v) => v.split(","))
      .map((v) => clean(v.replace(/\s*\+\d+$/, "")))
      .filter(Boolean);
    if (huts.length) tour.huts = [...new Set(huts)].map((n) => ({ name: n }));

    // Startpunkt: Google-Maps-Link "Start fuers Auto"
    const dest = /destination=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(box.find('a[href*="destination="]').first().attr("href") ?? "");
    if (dest) tour.startPoint = { lat: Number(dest[1]), lon: Number(dest[2]) };

    // Gipfel + Gipfelhoehe ("Wallberg (1722m)")
    const peak = type === "via_ferrata" ? undefined : peakFromName(name);
    if (peak) tour.peaks = [peak];
    const article = clean(doc("#omc-full-article").text());
    const first = name.split(/\s+/)[0];
    if (first && type !== "via_ferrata") {
      const alt = new RegExp(`${esc(first)}[^()]{0,20}\\(\\s*(\\d[\\d.]*)\\s*m\\s*\\)`).exec(article)?.[1];
      const m = parseAltitude(alt);
      if (m && m > 100 && m < 9000) tour.maxAltM = m;
    }

    const desc = clean(box.prevAll("p").first().text()) || og.description;
    if (desc) tour.description = desc;
    const image = absoluteUrl(pageUrl, og.image);
    if (image) tour.imageUrl = image;

    // GPX: Tourenkarte `data-gpx`, sonst erster GPX-Link
    const gpxHref = doc(".btk[data-gpx]").first().attr("data-gpx") ?? findGpxLinks(doc, pageUrl)[0];
    const gpxUrl = absoluteUrl(pageUrl, gpxHref);
    if (gpxUrl) {
      const gpx = await tryFetchGpx(fetchFn, gpxUrl);
      if (gpx) tour.gpx = gpx;
    }
    return tour;
  },
};
