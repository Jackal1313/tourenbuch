/**
 * bergfex (bergfex.at/.de/.com/.ch/.it ...): Tourseiten unter `/sommer/<region>/touren/<kategorie>/<id>,<slug>/`
 * (auch `/winter/...`, `m.`-Hosts und andere Sprachen derselben Domains).
 *
 * Aufbau der Seite (serverseitig gerendert, kein Tour-JSON-LD): Titel `h1`, Schwierigkeitsplakette
 * (`bg-brand-black`, "schwer"/"heavy"), Kennzahlen als Icon + Wert (`icon-distance`, `icon-duration`, `icon-ascent`,
 * `icon-descent`, `icon-sealevel` - sprachunabhaengig), Beschreibung in `.txt_markup`, Wegverlauf mit Gipfeln/Huetten
 * (`matcher-icon peak|alpine_hut`), Bewertung Technik/Kondition als "n / 6", OpenGraph-Bild.
 * Zahlenformat: deutsch 1.234,5; englische Seiten (Etikett "Distance", z. B. bergfex.com) 1,234.5.
 *
 * bergfex sperrt automatische Abrufe per Cloudflare-Pruefseite (HTTP 403, "Just a moment..."): `fetchSitePage` meldet das als
 * `blocked_by_site` und umgeht es nicht (Stand 17.12.2026 auch vom Server aus).
 * Der GPX-Download ist auf bergfex Registrierten vorbehalten (Anmelde-Dialog): er wird NICHT abgerufen.
 * Die Tour hat deshalb nur Kennzahlen, keinen Track; die Startposition steht nicht auf der Seite.
 */
import type { ImportedTour, Importer, TourType } from "../types";
import { ImportError } from "./errors";
import { fetchSitePage } from "./site-fetch";
import { absoluteUrl, getOpenGraph, loadHtml, mapDifficulty, mapTourType, parseDuration, parseGermanNumber, type Doc } from "./html";

const clean = (s: string | undefined | null) => (s ?? "").replace(/\s+/g, " ").trim();

const HOST_RE = /^(?:[a-z0-9-]+\.)?bergfex\.[a-z]{2,3}$/i;
const TOUR_PATH_RE = /\/touren\/([^/]+)\/(\d+)(?:,[^/]*)?\/?$/i;

export function parseBergfexUrl(url: URL): { category: string; id: string } | undefined {
  if (!HOST_RE.test(url.hostname)) return undefined;
  const m = TOUR_PATH_RE.exec(url.pathname);
  if (!m || m[1] === "print") return undefined;
  return { category: m[1]!.toLowerCase(), id: m[2]! };
}

/** Kategorie im Pfad -> Tourtyp; unbekannte Kategorien (Radfahren, Laufen, ...) ueber `mapTourType`. */
const CATEGORY_TYPES: Record<string, TourType> = {
  wanderung: "hike",
  wandern: "hike",
  bergwandern: "mountain_hike",
  klettersteig: "via_ferrata",
  skitour: "ski_tour",
  skitouren: "ski_tour",
  schneeschuh: "snowshoe",
  schneeschuhwandern: "snowshoe",
  winterwandern: "hike",
};

/** Schwierigkeit laut bergfex (leicht/mittel/schwer, auch englisch) -> deutsches Wort; nur Hinweis, keine SAC-Stufe. */
const LEVELS: Record<string, string> = { leicht: "leicht", easy: "leicht", mittel: "mittel", medium: "mittel", moderate: "mittel", schwer: "schwer", heavy: "schwer", difficult: "schwer", hard: "schwer" };

/** Zahl nach dem Zahlenformat der Seite (`en`: Komma = Tausender). */
function num(text: string | undefined, en: boolean): number | null {
  if (!text) return null;
  return parseGermanNumber(en ? text.replace(/,(?=\d{3}(?!\d))/g, "").replace(/,/g, "") : text);
}

/** Wert neben einem Kennzahl-Icon (`icon-distance` ...): erste Zahl bzw. bei `last` die letzte ("952 - 1.863 m"). */
function stat(doc: Doc, icon: string, en: boolean, last = false): number | null {
  const text = clean(doc(`i.${icon}`).first().next("span").text());
  if (!text) return null;
  const parts = text.match(/\d[\d.,]*/g);
  if (!parts?.length) return null;
  return num(parts[last ? parts.length - 1 : 0], en);
}

function paragraphs(doc: Doc, el: ReturnType<Doc>): string {
  return el
    .find("p")
    .map((_, p) => clean(doc(p).text()))
    .get()
    .filter(Boolean)
    .join("\n\n");
}

export const bergfex: Importer = {
  id: "bergfex",
  label: "bergfex",
  canHandle: (url) => parseBergfexUrl(url) !== undefined,
  async parse(url, fetchFn) {
    const ref = parseBergfexUrl(url);
    if (!ref) throw new ImportError("unsupported", "Das ist kein bergfex-Tourlink.");
    const page = await fetchSitePage(fetchFn, url);
    const doc = loadHtml(page.text());
    const pageUrl = new URL(page.url);
    // `<html lang>` ist unzuverlaessig (englische Seiten tragen "de"); englisch erkennt man am Kennzahl-Etikett "Distance".
    const en = doc("i.icon-distance").toArray().some((el) => /^distance$/i.test(clean(doc(el).parent().prev().text()))) && !/\.fr$/i.test(url.hostname);

    const og = getOpenGraph(doc);
    const title = clean(doc("h1").first().text()) || clean((og.title ?? "").replace(/\s+-\s+[^-]+\s+-\s+bergfex\s*$/i, ""));
    if (!title) throw new ImportError("parse_failed", "bergfex: Die Tour hat keinen Titel.");
    const tour: ImportedTour = { title, sourceUrl: url.href };

    const type = CATEGORY_TYPES[ref.category] ?? mapTourType(ref.category);
    if (type) tour.type = type;

    const meta = clean(doc('meta[name="description"]').attr("content"));
    // Genauere Distanz ("16,13 km") steht nur in der Meta-Beschreibung; die Kennzahl ist auf 100 m gerundet.
    const precise = num(/(\d[\d.,]*)\s*km\b/i.exec(meta)?.[1], en);
    const dist = precise ?? stat(doc, "icon-distance", en);
    if (dist && dist > 0) tour.distanceM = Math.round(dist * 1000);
    const asc = stat(doc, "icon-ascent", en);
    if (asc && asc > 0) tour.ascentM = Math.round(asc);
    const desc = stat(doc, "icon-descent", en);
    if (desc && desc > 0) tour.descentM = Math.round(desc);
    const maxAlt = stat(doc, "icon-sealevel", en, true);
    if (maxAlt && maxAlt > 0) tour.maxAltM = Math.round(maxAlt);
    const dur = parseDuration(clean(doc("i.icon-duration").first().next("span").text()).replace(/^(\d{1,3}:\d{2})$/, "$1 h"));
    if (dur && dur > 0) tour.durationS = dur;

    // Beschreibung: erster Textblock (Beschreibung, sonst Tourinfo), Rest der Meta-Beschreibung ist nur Wiederholung.
    const blocks = doc(".txt_markup")
      .map((_, el) => paragraphs(doc, doc(el)))
      .get()
      .filter(Boolean);
    if (blocks[0]) {
      // Die Seite zeigt zuerst eine gekuerzte Fassung ("...") und weiter unten den vollen Text.
      const stem = blocks[0].replace(/\s*(\.\.\.|…)$/, "");
      tour.description = blocks.find((b) => b.length > blocks[0]!.length && b.startsWith(stem)) ?? blocks[0];
    }

    // Gipfel und Huetten des Wegverlaufs (Liste wiederholt Orte bei Rundtouren -> eindeutig nach Name)
    const peaks = new Map<string, { name: string }>();
    const huts = new Map<string, { name: string }>();
    doc(".matcher-icon").each((_, el) => {
      const kind = /\b(peak|alpine_hut|hut)\b/.exec(doc(el).attr("class") ?? "")?.[1];
      if (!kind) return;
      const name = clean(doc(el).closest("a").find(".truncate.font-bold").first().text());
      if (!name) return;
      (kind === "peak" ? peaks : huts).set(name, { name });
    });
    if (peaks.size) tour.peaks = [...peaks.values()];
    if (huts.size) tour.huts = [...huts.values()];

    // SAC-Grad nur, wenn die Beschreibung ihn nennt. bergfex' eigene Stufe (leicht/mittel/schwer) passt auf keine Skala
    // und wandert deshalb als Hinweis in die Notizen.
    const diff = mapDifficulty(tour.description, { words: false });
    if (diff.length) tour.difficulty = diff;
    const notes: string[] = [];
    const levelWord = clean(doc("div.rounded.font-semibold.text-brand-white").filter((_, el) => clean(doc(el).text()).toLowerCase() in LEVELS).first().text()).toLowerCase();
    const level = LEVELS[levelWord];
    const scores = doc("div.flex.justify-between")
      .map((_, el) => /^\s*(\d)\s*\/\s*6\s*$/.exec(doc(el).children(".text-m").first().text())?.[1])
      .get()
      .filter(Boolean);
    const rating = [level ? `Schwierigkeit laut bergfex: ${level}` : "", scores[0] ? `Technik ${scores[0]}/6` : "", scores[1] ? `Kondition ${scores[1]}/6` : ""].filter(Boolean).join(", ");
    if (rating) notes.push(rating);
    const crumbs = doc('script[type="application/ld+json"]')
      .map((_, el) => {
        try {
          return [JSON.parse(doc(el).text())];
        } catch {
          return [];
        }
      })
      .get()
      .find((n) => n?.["@type"] === "BreadcrumbList");
    const region = (crumbs?.itemListElement as { name?: string }[] | undefined)?.slice(0, 2).map((i) => clean(i.name).replace(/^(sommer|summer|winter)\s+/i, "")).filter(Boolean);
    if (region?.length) notes.push(`Region: ${region.join(", ")}`);
    if (notes.length) tour.notes = notes.join("\n");

    const image = absoluteUrl(pageUrl, og.image);
    if (image) tour.imageUrl = image;
    return tour;
  },
};
