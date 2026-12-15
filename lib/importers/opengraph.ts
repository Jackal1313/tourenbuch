/**
 * Allgemeiner Rueckfall-Importer: Titel, Bild, Beschreibung und Link aus OpenGraph/Meta-Tags,
 * zusaetzlich JSON-LD (`Article`, `HowTo`, `TouristTrip`, `Event`, `SportsEvent`, `Place`) und Zahlen aus der Beschreibung.
 * Behandelt jede http(s)-URL; muss deshalb als LETZTER in `IMPORTERS` stehen.
 */
import type { ImportedTour, Importer } from "../types";
import { ImportError } from "./errors";
import { fetchPage } from "./fetch-page";
import { absoluteUrl, findJsonLd, getJsonLd, getOpenGraph, loadHtml, mapDifficulty, mapTourType, parseAltitude, parseDistanceKm, parseDuration, parseGermanDate, type Doc } from "./html";

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function imageOf(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return imageOf(v[0]);
  if (v && typeof v === "object") return str((v as Record<string, unknown>).url ?? (v as Record<string, unknown>).contentUrl);
  return undefined;
}

/** "Watzmann – Wikipedia" -> "Watzmann" (Suffix = og:site_name oder Domainname). */
function stripSiteSuffix(title: string, siteName: string | undefined, hostname: string): string {
  const host = hostname.replace(/^www\./i, "").split(".").slice(-2, -1)[0] ?? "";
  const names = [siteName, host].filter((x): x is string => Boolean(x));
  for (const name of names) {
    const re = new RegExp(`\\s+[|\\-–—:·]\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
    const cut = title.replace(re, "").trim();
    if (cut && cut !== title) return cut;
  }
  return title;
}

const stripTags = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** Zahl aus Text mit Etikett, z. B. "Aufstieg: 1.234 Hm", "Distanz 12,3 km". */
function labelled(text: string, labels: string, unit: string): string | undefined {
  return new RegExp(`(?:${labels})[^\\d\\n]{0,12}(\\d[\\d.,]*\\s*(?:${unit}))`, "i").exec(text)?.[1];
}

/** `url` = Adresse der Seite (fuer relative Links), `sourceUrl` = vom Nutzer eingegebene Adresse. */
export function parseOpenGraphDoc(doc: Doc, url: URL, sourceUrl: URL = url): ImportedTour {
  const og = getOpenGraph(doc);
  const ld = getJsonLd(doc);
  const node = findJsonLd(ld, "TouristTrip", "HowTo", "SportsEvent", "Event", "Article", "NewsArticle", "BlogPosting", "WebPage");
  const rawTitle = og.title ?? str(node?.name) ?? str(node?.headline);
  if (!rawTitle) throw new ImportError("parse_failed", "Auf der Seite wurde kein Titel gefunden.");
  const title = stripSiteSuffix(rawTitle, og.siteName, url.hostname);
  // Wikipedia u. a. legen im JSON-LD `headline` als Kurzbeschreibung ab ("Berg in den deutschen Alpen").
  const headline = str(node?.headline);
  const description = og.description ?? str(node?.description) ?? (headline && headline !== title ? headline : undefined);
  const cleanTitle = title;

  const body = [cleanTitle, description ?? ""].join(". ");
  const text = stripTags(`${description ?? ""} ${doc("main, article").first().text().slice(0, 6000)}`);

  const tour: ImportedTour = { title: cleanTitle, sourceUrl: sourceUrl.href };
  if (description) tour.description = description;
  const image = absoluteUrl(url, og.image ?? imageOf(node?.image));
  if (image) tour.imageUrl = image;

  // Nur ein echtes Startdatum (Event); `datePublished` ist das Veroeffentlichungsdatum, nicht der Tourtag.
  const date = parseGermanDate(str(node?.startDate));
  if (date) tour.date = date;

  const type = mapTourType(body) ?? mapTourType(str(node?.["@type"]) === "TouristTrip" ? str(node?.touristType) : undefined);
  if (type) tour.type = type;

  // Zahlen nur, wenn die Beschreibung sie klar etikettiert (sonst Fehlgriffe).
  const dist = parseDistanceKm(labelled(text, "Distanz|Strecke|L[äa]nge|Entfernung|distance", "km|m\\b"));
  if (dist && dist > 0) tour.distanceM = dist;
  const asc = parseAltitude(labelled(text, "Aufstieg|H[öo]henmeter|Anstieg|ascent", "hm|m\\b|H[öo]henmeter"));
  if (asc && asc > 0) tour.ascentM = asc;
  const desc = parseAltitude(labelled(text, "Abstieg|descent", "hm|m\\b"));
  if (desc && desc > 0) tour.descentM = desc;
  const dur = parseDuration(/(?:Dauer|Gehzeit|Zeit|duration)[^\d\n]{0,12}(\d[^.;\n]{0,25}?(?:h\b|std|min|:\d\d))/i.exec(text)?.[1]) ?? parseDuration(str(node?.totalTime) ?? str(node?.duration));
  if (dur && dur > 0) tour.durationS = dur;
  const diff = mapDifficulty(`${body} ${text.slice(0, 1500)}`, { words: false });
  if (diff.length) tour.difficulty = diff;
  return tour;
}

export const opengraph: Importer = {
  id: "opengraph",
  label: "Allgemein (OpenGraph)",
  canHandle: (url) => url.protocol === "http:" || url.protocol === "https:",
  async parse(url, fetchFn) {
    const page = await fetchPage(fetchFn, url);
    if (/(^|\/)(?:gpx|xml)/i.test(page.contentType) && /<gpx[\s>]/i.test(page.text().slice(0, 2000))) {
      throw new ImportError("unsupported", "Das ist eine GPX-Datei. Bitte lade sie im Tab „Datei“ hoch.");
    }
    if (page.contentType && !/html|xml|text/i.test(page.contentType)) {
      throw new ImportError("unsupported", "Unter dieser Adresse liegt keine Webseite.");
    }
    return parseOpenGraphDoc(loadHtml(page.text()), new URL(page.url), url);
  },
};
