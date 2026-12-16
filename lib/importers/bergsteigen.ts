/**
 * bergsteigen.com: Tourenseiten unter `/touren/<kategorie>/<slug>/` (hochtour, klettern, klettersteig, skitour, ...).
 * Aufbau: JSON-LD `TouristAttraction` (Name, Bild, `geo` = Ausgangspunkt), Kennzahlen in `.iconInfoWrap`
 * (Schwierigkeit, Berghoehe, Hoehenmeter Aufstieg, Gehzeit; beim Klettern Kletterlaenge/Gesamthoehe/-zeit),
 * Textabschnitte in `.itemWrap` (Charakter, Routenbeschreibung, Abstieg, Ausruestung, Stuetzpunkt, Regionen, ...)
 * und ein oeffentlicher GPX-Link (`/fileadmin/.../*.gpx`, ohne Anmeldung). robots.txt erlaubt Abrufe
 * (nur `/touren/pdf/` ist gesperrt, siehe `canHandle`). Es gibt keine Streckenlaenge auf der Seite.
 */
import type { DifficultyRating, ImportedTour, Importer } from "../types";
import { ImportError } from "./errors";
import { fetchPage } from "./fetch-page";
import { findGpxLinks, tryFetchGpx } from "./gpx-link";
import { absoluteUrl, findJsonLd, getJsonLd, getOpenGraph, loadHtml, mapDifficulty, mapTourType, parseAltitude, parseDuration, type Doc } from "./html";

const clean = (s: string | undefined | null) => (s ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

const HOST_RE = /^(?:(?:www|m)\.)?bergsteigen\.com$/i;

export function parseBergsteigenUrl(url: URL): { category: string; slug: string } | undefined {
  if (!HOST_RE.test(url.hostname)) return undefined;
  const m = /^\/touren\/([a-z0-9-]+)\/([a-z0-9%_.-]+)\/?$/i.exec(url.pathname);
  if (!m || m[1]!.toLowerCase() === "pdf") return undefined;
  return { category: m[1]!.toLowerCase(), slug: m[2]! };
}

/** Text eines Abschnitts: Absaetze getrennt durch Leerzeile, leere Absaetze weg. */
function blockText(doc: Doc, el: ReturnType<Doc>): string {
  const ps = el.find("p");
  const parts = (ps.length ? ps.map((_, p) => clean(doc(p).text())).get() : [clean(el.text())]).filter(Boolean);
  return parts.join("\n\n");
}

/** `.itemWrap`-Abschnitte: Etikett (ohne Doppelpunkt) -> Text. */
function sections(doc: Doc): Map<string, string> {
  const out = new Map<string, string>();
  doc(".itemWrap").each((_, el) => {
    const label = clean(doc(el).children(".itemLabel").first().text()).replace(/:$/, "");
    const text = blockText(doc, doc(el).children(".itemValue").first());
    if (label && text && !out.has(label)) out.set(label, text);
  });
  return out;
}

/** Kennzahlen aus `.iconInfoWrap`: Etikett -> Text (Zeilenumbrueche als " / "). */
function facts(doc: Doc): Map<string, string> {
  const out = new Map<string, string>();
  doc(".iconInfoWrap").each((_, el) => {
    const label = clean(doc(el).find(".iconInfoLabel").first().text());
    const values = doc(el)
      .find(".iconInfoValue")
      .map((_, v) => clean(doc(v).text()))
      .get()
      .filter(Boolean);
    if (label && values.length) out.set(label, values.join(" | "));
  });
  return out;
}

const find = (m: Map<string, string>, re: RegExp) => [...m].find(([k]) => re.test(k))?.[1];

/** Franzoesische Gesamtbewertung (Hochtouren) -> SAC-Hochtourenskala (gaengige Entsprechung). */
const FRENCH_TO_SAC: Record<string, string> = { F: "L", PD: "WS", AD: "ZS", D: "S", TD: "SS", ED: "AS" };
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

/** Schwierigkeit je Kategorie in die passende Skala uebersetzen; unklare Werte entfallen. */
function difficultyOf(category: string, value: string | undefined): DifficultyRating[] {
  const v = clean(value).split("|")[0]?.trim();
  if (!v) return [];
  if (/hochtour/.test(category)) {
    const fr = /^(F|PD|AD|D|TD|ED)([+-]?)$/.exec(v);
    return mapDifficulty(`Hochtour: ${fr ? FRENCH_TO_SAC[fr[1]!] + fr[2] : v}`, { words: false });
  }
  if (/ski/.test(category)) return mapDifficulty(`Ski ${v}`, { words: false });
  if (/klettersteig/.test(category)) return mapDifficulty(`Klettersteig ${v}`, { words: false });
  if (/klettern/.test(category)) {
    // UIAA-Grad: arabisch ("5+", "1 obl.") oder roemisch
    const m = /^(\d{1,2}|[IVX]+)\s*([+-]?)/.exec(v);
    const roman = m && (/^\d/.test(m[1]!) ? ROMAN[Number(m[1])] : m[1]);
    return roman ? mapDifficulty(`UIAA ${roman}${m![2]}`, { words: false }) : [];
  }
  return mapDifficulty(v, { words: false });
}

export const bergsteigen: Importer = {
  id: "bergsteigen",
  label: "bergsteigen.com",
  canHandle: (url) => parseBergsteigenUrl(url) !== undefined,
  async parse(url, fetchFn) {
    const ref = parseBergsteigenUrl(url);
    if (!ref) throw new ImportError("unsupported", "Das ist kein bergsteigen.com-Tourlink.");
    const page = await fetchPage(fetchFn, url);
    const doc = loadHtml(page.text());
    const pageUrl = new URL(page.url);

    const ld = findJsonLd(getJsonLd(doc), "TouristAttraction");
    const og = getOpenGraph(doc);
    const title = clean(doc("h1").first().text()) || str(ld?.name) || clean((og.title ?? "").replace(/\s*\|\s*Bergsteigen\.com\s*$/i, ""));
    if (!title) throw new ImportError("parse_failed", "bergsteigen.com: Die Tour hat keinen Titel.");
    const tour: ImportedTour = { title, sourceUrl: url.href };

    const type = mapTourType(ref.category);
    if (type) tour.type = type;

    const f = facts(doc);
    const s = sections(doc);

    const diff = difficultyOf(ref.category, find(f, /^schwierigkeit$/i));
    if (diff.length) tour.difficulty = diff;

    // Berghoehe: "Grosser Piz Buin 3312 m"
    const peak = /^(.+?)\s+(\d{3,4})\s*m$/.exec(find(f, /^bergh[öo]he$/i) ?? "");
    if (peak) {
      tour.peaks = [{ name: peak[1]!.trim() }];
      tour.maxAltM = Number(peak[2]);
    }

    const ascent = parseAltitude(find(f, /h[öo]henmeter.*aufstieg/i));
    const descent = parseAltitude(find(f, /h[öo]henmeter.*abstieg/i));
    const walk = parseDuration(find(f, /^gehzeit$/i)?.split("|")[0]);
    if (ascent && ascent > 0) tour.ascentM = ascent;
    if (descent && descent > 0) tour.descentM = descent;
    if (walk && walk > 0) tour.durationS = walk;

    // Klettern: "Kletterlaenge / Gesamthoehe / Kletterzeit / Gesamtzeit" = "200 m | 1700 Hm | 1:00 Std. | 8:00 Std."
    const climb = find(f, /kletterl[äa]nge/i);
    if (climb) {
      const total = /(\d[\d.]*)\s*m\s*\/\s*(\d[\d.]*)\s*Hm\s*\|?\s*(\d+:\d{2})\s*Std\.?\s*\/\s*(\d+:\d{2})/i.exec(climb.replace(/\s+/g, " "));
      if (total) {
        tour.ascentM ??= parseAltitude(total[2]) ?? undefined;
        tour.durationS ??= parseDuration(`${total[4]} Std.`) ?? undefined;
      }
    }

    const character = s.get("Charakter");
    if (character) tour.description = character;

    // Notizen: Region, Ausgangspunkt, Route, Abstieg, Ausruestung
    const notes: string[] = [];
    const links = (label: string) =>
      doc(".itemWrap")
        .filter((_, el) => clean(doc(el).children(".itemLabel").first().text()) === label)
        .find(".itemValue a")
        .map((_, a) => clean(doc(a).text()))
        .get()
        .filter(Boolean);
    const region = [links("Regionen:").join(" / "), links("Gebirge:").join(", ")].filter(Boolean);
    if (region.length) notes.push(`Region: ${region.join(", ")}`);
    const start = find(s, /^ausgangspunkt/i);
    if (start) notes.push(`Ausgangspunkt: ${start.replace(/\s*-\s*(\d+)\s*m$/, " ($1 m)")}`);
    for (const [label, key] of [["Route", "Genaue Routenbeschreibung"], ["Abstieg", "Abstieg"], ["Ausrüstung", "Ausrüstung"]] as const) {
      const t = s.get(key);
      if (t) notes.push(`${label}: ${t}`);
    }
    if (notes.length) tour.notes = notes.join("\n\n");

    const hut = s.get("Stützpunkt");
    if (hut) tour.huts = hut.split(/\s*[,;]\s*/).filter(Boolean).map((name) => ({ name }));

    const geo = (ld?.geo ?? {}) as Record<string, unknown>;
    const lat = Number(geo.latitude);
    const lon = Number(geo.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) tour.startPoint = { lat, lon };

    const image = absoluteUrl(pageUrl, str(ld?.image) ?? og.image);
    if (image) tour.imageUrl = image;

    for (const link of findGpxLinks(doc, pageUrl)) {
      const gpx = await tryFetchGpx(fetchFn, link);
      if (gpx) {
        tour.gpx = gpx;
        break;
      }
    }
    return tour;
  },
};
