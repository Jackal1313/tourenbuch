/**
 * Importer fuer tourentipp.com (Tourenarchiv, Detailseiten `/de/touren/<name>_<id>.html`).
 *
 * Die Seiten haben kein JSON-LD und keine OpenGraph-Daten, alles steht im HTML:
 *  - `h1`: "Bergtour - Brunnenkopf" (Typ - Name)
 *  - `h2` im Kopfbereich: Gipfel mit Hoehe, optional `<em title>` = Routenbeschreibung
 *  - `h4`: "Typ | Gebirge | Ort" <br> "780 Hm | insg. 03:45 Std. | Schwierigkeit (2 von 6)"
 *  - Steckbrief: `<span class="lblue">Label:</span> <p>Text</p>` (Ausgangspunkt, Charakter/Schwierigkeit, Stuetzpunkt, ...)
 *  - GPX: `<div class="gps"><a href="downloads.php?file=x.gpx">` (oeffentlich, nicht bei jeder Tour)
 *  - Startpunkt: Google-Maps-Link `maps/place/<lat>, <lon>`
 * Ein Begehungsdatum gibt es nicht (Tourenarchiv, keine Tourenberichte).
 */
import type { DifficultyRating, ImportedTour, Importer } from "../types";
import { ImportError } from "./errors";
import { fetchPage } from "./fetch-page";
import { tryFetchGpx } from "./gpx-link";
import { absoluteUrl, loadHtml, mapDifficulty, mapTourType, parseAltitude, parseDuration, type Doc } from "./html";

const clean = (s: string | undefined | null): string => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * Steckbrief als Liste (Label klein, ohne Doppelpunkt; Text). Der Text steht mal in `<p>`, mal als nackter Text hinter
 * `<span class="lblue">Label:</span>` und reicht bis zum naechsten Label bzw. `div.space_details`. Labels haben teils kaputte Umlaute.
 */
function factTable(doc: Doc): [string, string][] {
  const out: [string, string][] = [];
  doc("span.lblue").each((_, el) => {
    const label = clean(doc(el).text()).replace(/:$/, "");
    let text = "";
    for (let n = el.nextSibling; n; n = n.nextSibling) {
      if (n.type === "tag" && (doc(n).is("span.lblue, div.space_details, h3") || doc(n).find("span.lblue").length)) break;
      text += ` ${doc(n).text()}`;
    }
    text = clean(text);
    if (label && text) out.push([label.toLowerCase(), text]);
  });
  return out;
}

const fact = (facts: [string, string][], re: RegExp): string | undefined => facts.find(([k]) => re.test(k))?.[1];

/** "Pürschlinghaus (auch ... – 1564 m), nur Do-So ..." -> "Pürschlinghaus"; nur echte Huetten-Namen. */
function hutNames(text: string | undefined): string[] {
  if (!text) return [];
  const names: string[] = [];
  for (const part of text.split(/;|\.\s+(?=[A-ZÄÖÜ])/)) {
    const name = clean(part.split(/[(,]/)[0]);
    if (name.length >= 4 && name.length <= 60 && /(h.tte|haus|biwak|alm|alpe)$|^(chamanna|cabane|capanna|rifugio|rif\.)\s/i.test(name) && !names.includes(name)) names.push(name);
  }
  return names;
}

export const tourentipp: Importer = {
  id: "tourentipp",
  label: "tourentipp.com",
  canHandle: (url) => /(^|\.)tourentipp\.com$/i.test(url.hostname) && /\/touren\/[^/]+_\d+\.html$/i.test(url.pathname),
  async parse(url, fetchFn) {
    const page = await fetchPage(fetchFn, url);
    const doc = loadHtml(page.text());
    const base = page.url || url.href;

    const h1 = clean(doc("h1").first().text());
    if (!h1) throw new ImportError("parse_failed", "Auf der Seite wurde keine Tour gefunden.");
    const head = doc(".tourItemDetails").first();
    const h2 = head.find("h2").first();
    const h4Html = head.find("h4").first();
    // "Skitour | Silvretta | Unterengadin" <br> "650+950 Hm | insg. 05:30 Std. | Schwierigkeit (2 von 6)"
    const h4Lines = (h4Html.html() ?? "").split(/<br\s*\/?>/i).map((l) => clean(loadHtml(l).root().text()));
    const category = clean((h4Lines[0] ?? "").split("|")[0]);
    const stats = h4Lines[1] ?? "";

    const title = clean(h1.replace(/^[^-–]{3,20}\s[-–]\s/, "")) || h1;
    const tour: ImportedTour = { title, sourceUrl: url.href };

    const type = mapTourType(category) ?? mapTourType(h1);
    if (type) tour.type = type;

    // Gipfel nur mit Hoehenangabe "Name (1718 m)"; `<em title>` = Routenbeschreibung
    const h2Clone = h2.clone();
    h2Clone.find("em").remove();
    const peak = /^(.+?)\s*\((\d[\d.]*)\s*m\)/.exec(clean(h2Clone.text()));
    if (peak) {
      const route = clean(h2.find("em").attr("title"));
      tour.peaks = [route ? { name: clean(peak[1]), route } : { name: clean(peak[1]) }];
      const alt = parseAltitude(peak[2]);
      if (alt) tour.maxAltM = alt;
    }

    // "650+950 Hm" -> Summe
    const hm = /((?:\d[\d.]*\s*\+\s*)*\d[\d.]*)\s*Hm/i.exec(stats)?.[1];
    if (hm) {
      const sum = hm.split("+").reduce((s, n) => s + (parseAltitude(n) ?? 0), 0);
      if (sum > 0) tour.ascentM = sum;
    }
    // Nur die Gesamtzeit ("insg."); "Aufstieg 02:00" waere nur ein Teil.
    const total = /insg\.?\s*(\d{1,2}:\d{2})/i.exec(stats)?.[1];
    const dur = total ? parseDuration(total) : null;
    if (dur && dur > 0) tour.durationS = dur;

    const desc = clean(doc(".tourDescription > p").first().text());
    if (desc) tour.description = desc;
    const img = absoluteUrl(base, doc(".tourItemDetails .tourInner > img").first().attr("src"));
    if (img) tour.imageUrl = img;

    const facts = factTable(doc);
    // Echte Grade stehen nur im Freitext ("Charakter/Schwierigkeit"); "Schwierigkeit (2 von 6)" ist eine seiteneigene Skala.
    const character = fact(facts, /^charakter|schwierigkeit/);
    const diff: DifficultyRating[] = mapDifficulty(`${category}. ${character ?? ""}`, { words: false });
    if (diff.length) tour.difficulty = diff;
    const huts = hutNames(fact(facts, /^st.{1,3}tzpunkt$|^h.tte|^einkehr/));
    if (huts.length) tour.huts = huts.map((name) => ({ name }));

    const coords = /maps\/place\/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/.exec(doc("a[href*='maps/place/']").first().attr("href") ?? "");

    const gpxHref = doc(".gps a[href*='.gpx']").first().attr("href");
    const gpxUrl = absoluteUrl(base, gpxHref);
    if (gpxUrl) {
      const gpx = await tryFetchGpx(fetchFn, gpxUrl);
      if (gpx) tour.gpx = gpx;
    }
    if (!tour.gpx && coords) tour.startPoint = { lat: Number(coords[1]), lon: Number(coords[2]) };
    return tour;
  },
};
