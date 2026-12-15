/**
 * HTML- und Text-Helfer fuer URL-Importer (cheerio). Client- und serverseitig lauffaehig, rein funktional.
 *
 * Zahlen/Einheiten: alle Funktionen liefern `null`/`undefined`/`[]`, wenn nichts erkannt wird, nie eine Ausnahme.
 */
import * as cheerio from "cheerio";
import { SCALES } from "../difficulty";
import type { DifficultyRating, DifficultyScale, TourType } from "../types";

export type Doc = cheerio.CheerioAPI;

export function loadHtml(html: string): Doc {
  return cheerio.load(html);
}

// ---------------------------------------------------------------------------
// Meta / OpenGraph / JSON-LD
// ---------------------------------------------------------------------------

const clean = (s: string | undefined | null): string | undefined => {
  const t = s?.replace(/\s+/g, " ").trim();
  return t ? t : undefined;
};

/** Inhalt von `<meta name=...>` oder `<meta property=...>` (case-insensitiv). */
export function getMeta(doc: Doc, nameOrProperty: string): string | undefined {
  const wanted = nameOrProperty.toLowerCase();
  let found: string | undefined;
  doc("meta").each((_, el) => {
    if (found) return;
    const n = (doc(el).attr("name") ?? doc(el).attr("property") ?? doc(el).attr("itemprop") ?? "").toLowerCase();
    const alt = (doc(el).attr("property") ?? "").toLowerCase();
    if (n === wanted || alt === wanted) found = clean(doc(el).attr("content"));
  });
  return found;
}

export interface OpenGraph {
  title?: string;
  description?: string;
  /** Absolute URL ist Sache des Aufrufers (`absoluteUrl`). */
  image?: string;
  url?: string;
  siteName?: string;
  type?: string;
}

/** OpenGraph-Daten mit Rueckfall auf `<title>`, `meta description`, `twitter:*`. */
export function getOpenGraph(doc: Doc): OpenGraph {
  return {
    title: getMeta(doc, "og:title") ?? getMeta(doc, "twitter:title") ?? clean(doc("title").first().text()),
    description: getMeta(doc, "og:description") ?? getMeta(doc, "twitter:description") ?? getMeta(doc, "description"),
    image: getMeta(doc, "og:image") ?? getMeta(doc, "og:image:url") ?? getMeta(doc, "twitter:image"),
    url: getMeta(doc, "og:url") ?? clean(doc('link[rel="canonical"]').attr("href")),
    siteName: getMeta(doc, "og:site_name"),
    type: getMeta(doc, "og:type"),
  };
}

export type JsonLdNode = Record<string, unknown>;

/** Alle `application/ld+json`-Bloecke, Arrays und `@graph` flach; kaputtes JSON wird uebersprungen. */
export function getJsonLd(doc: Doc): JsonLdNode[] {
  const out: JsonLdNode[] = [];
  const visit = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (v && typeof v === "object") {
      const node = v as JsonLdNode;
      out.push(node);
      if (node["@graph"]) visit(node["@graph"]);
    }
  };
  doc('script[type="application/ld+json"]').each((_, el) => {
    const raw = doc(el).text().trim();
    if (!raw) return;
    try {
      visit(JSON.parse(raw));
    } catch {
      try {
        // haeufig: Zeilenumbrueche/Steuerzeichen in Strings
        visit(JSON.parse(raw.replace(/[\u0000-\u001f]+/g, " ")));
      } catch {
        /* ignorieren */
      }
    }
  });
  return out;
}

/** Erster JSON-LD-Knoten, dessen `@type` (String oder Array) einer der Typen ist. */
export function findJsonLd(nodes: JsonLdNode[], ...types: string[]): JsonLdNode | undefined {
  const wanted = types.map((t) => t.toLowerCase());
  return nodes.find((n) => {
    const t = n["@type"];
    const list = (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string");
    return list.some((x) => wanted.includes(x.toLowerCase()));
  });
}

/** Absolute http(s)-URL oder `undefined` (relativ, protokoll-relativ, ungueltig, `javascript:`). */
export function absoluteUrl(base: string | URL, href: string | undefined | null): string | undefined {
  if (!href) return undefined;
  try {
    const u = new URL(href.trim(), base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Zahlen, Einheiten, Dauer, Datum
// ---------------------------------------------------------------------------

/**
 * Deutsche Zahl: "1.234,5" -> 1234.5, "12,3" -> 12.3, "1.234" -> 1234 (Punkt + genau 3 Ziffern = Tausender),
 * "12.5" -> 12.5. Nimmt die erste Zahl im Text. `null`, wenn keine.
 */
export function parseGermanNumber(input: string | number | null | undefined): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (!input) return null;
  const m = /-?\d[\d.,'’\s]*/.exec(input.replace(/ /g, " "));
  if (!m) return null;
  let s = m[0].replace(/[\s'’]+$/g, "").replace(/\s/g, "").replace(/['’]/g, "").replace(/[.,]+$/g, "");
  const neg = s.startsWith("-");
  if (neg) s = s.slice(1);
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    const dec = lastComma > lastDot ? "," : ".";
    const thou = dec === "," ? "." : ",";
    s = s.split(thou).join("").replace(dec, ".");
  } else if (lastComma >= 0) {
    s = s.split(",").length > 2 ? s.split(",").join("") : s.replace(",", ".");
  } else if (lastDot >= 0) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.split(".").join("");
  }
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/** Strecke in METERN: "12,3 km" -> 12300, "850 m" -> 850. Ohne Einheit gilt km. */
export function parseDistanceKm(input: string | null | undefined): number | null {
  if (!input) return null;
  const n = parseGermanNumber(input);
  if (n === null || n < 0) return null;
  const unit = /\d\s*(km|kilometer|m|meter)\b/i.exec(input.replace(/ /g, " "))?.[1]?.toLowerCase();
  const meters = unit === "m" || unit === "meter" ? n : n * 1000;
  return Math.round(meters);
}

/** Hoehe/Hoehenmeter in METERN: "1.234 hm", "+1.234 Hm", "2.500 m", "1234" -> Zahl. */
export function parseAltitude(input: string | number | null | undefined): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input) : null;
  if (!input) return null;
  const n = parseGermanNumber(input);
  return n === null ? null : Math.round(n);
}

/**
 * Dauer in SEKUNDEN. Erkennt "5:30 h", "5:30", "1:05:10", "5 Std. 30 Min.", "5h 30min", "45 Min.",
 * "5,5 h", "2 Tage 3 Std." (Tag = 24 h) und ISO-8601 "PT5H30M". Eine nackte Zahl ohne Einheit ist ungueltig (`null`).
 */
export function parseDuration(input: string | null | undefined): number | null {
  if (!input) return null;
  const s = input.replace(/ /g, " ").trim();
  const iso = /^P(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(s);
  if (iso && s.length > 1 && /[0-9]/.test(s)) {
    const [d, h, m, sec] = [1, 2, 3, 4].map((i) => (iso[i] ? Number(iso[i]!.replace(",", ".")) : 0));
    return Math.round(d! * 86400 + h! * 3600 + m! * 60 + sec!);
  }
  const clock = /(?<![\d:])(\d{1,3}):([0-5]\d)(?::([0-5]\d))?(?![\d:])/.exec(s);
  if (clock) return Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3] ?? 0);
  let total = 0;
  let any = false;
  const re = /(\d+(?:[.,]\d+)?)\s*(tagen?|tg\b\.?|stunden?|std\b\.?|hrs?\b|h\b|minuten?|min\b\.?|sekunden?|sek\b\.?)/gi;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const v = Number(m[1]!.replace(",", "."));
    const u = m[2]!.toLowerCase();
    total += u.startsWith("t") ? v * 86400 : u.startsWith("s") && !u.startsWith("st") ? v : u.startsWith("m") ? v * 60 : v * 3600;
    any = true;
  }
  return any ? Math.round(total) : null;
}

const MONTHS: Record<string, number> = {
  jan: 1, januar: 1, jänner: 1, jaenner: 1, feb: 2, februar: 2, mär: 3, mar: 3, mrz: 3, märz: 3, maerz: 3, apr: 4, april: 4,
  mai: 5, jun: 6, juni: 6, jul: 7, juli: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10,
  nov: 11, november: 11, dez: 12, dezember: 12,
};

function isoDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "12. Juli 2024", "12.07.2024", "12.7.24", "2024-07-12", "2024-07-12T10:00:00Z" -> "2024-07-12", sonst `null`. */
export function parseGermanDate(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = input.replace(/ /g, " ").trim();
  let m = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(s);
  if (m) return isoDate(+m[1]!, +m[2]!, +m[3]!);
  m = /(?<!\d)(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) return isoDate(m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!, +m[2]!, +m[1]!);
  m = /(?<!\d)(\d{1,2})\.?\s+([A-Za-zäöüÄÖÜ]{3,9})\.?,?\s+(\d{4})(?!\d)/.exec(s);
  if (m) {
    const mon = MONTHS[m[2]!.toLowerCase()];
    return mon ? isoDate(+m[3]!, mon, +m[1]!) : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Schwierigkeit
// ---------------------------------------------------------------------------

export interface MapDifficultyOptions {
  /** Woerter wie "leicht/mittel/schwer" nur, wenn keine Grade erkannt wurden (Standard: true). */
  words?: boolean;
  /** Skala fuer die Wort-Zuordnung (Standard `sac_hiking`). */
  wordScale?: DifficultyScale;
}

function validGrade(scale: DifficultyScale, grade: string): boolean {
  return SCALES[scale].grades.includes(grade);
}

const ROMAN_VALUE: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };

/**
 * Schwierigkeitsangaben im Text erkennen. Ergebnis: je Skala hoechstens ein Eintrag, in Reihenfolge der Skalen unten.
 * Erkannt werden (nur gueltige Grade aus `lib/difficulty.ts`):
 *  - SAC-Wanderskala `T1`-`T6` ("T3-T4"/"T3-4" -> haerterer Grad)
 *  - Schneeschuh `WT1`-`WT6`
 *  - Klettersteig `A`-`F`, auch `C/D`, `C-D`: nur mit "Klettersteig"/"KS"/"via ferrata" im Text, z. B. "Klettersteig C/D", "Schwierigkeit: C"
 *  - Hochtour/Ski `L WS ZS S SS AS EX` mit `+`/`-` ("ZS+"): mehrbuchstabig ueberall, `L`/`S` nur mit Etikett
 *    ("Hochtour: L", "SAC S"); "ziemlich schwierig"->ZS, "wenig schwierig"->WS. Mit "Ski" im Text -> `sac_ski`, sonst `sac_alpine`
 *  - Eis `WI1`-`WI7` (mit +), Mixed `M1`-`M12`
 *  - UIAA roemisch `I`-`XII` mit +/-: nur mit "UIAA"/"Kletterschwierigkeit"/"Schluesselstelle" davor ("UIAA IV+")
 *  - Franzoesisch `5a`-`9c(+)`
 *  - Woerter (nur wenn nichts anderes gefunden): leicht/einfach -> T1, mittel/moderat -> T2, schwer/schwierig/anspruchsvoll -> T4
 */
export function mapDifficulty(text: string | null | undefined, options: MapDifficultyOptions = {}): DifficultyRating[] {
  if (!text) return [];
  const t = text.replace(/ /g, " ").replace(/[−–—]/g, "-");
  const out: DifficultyRating[] = [];
  const add = (scale: DifficultyScale, grade: string) => {
    if (!validGrade(scale, grade)) return;
    if (!out.some((r) => r.scale === scale)) out.push({ scale, grade });
  };
  const isSki = /\bski|schitour|skihoch|skitour/i.test(t);

  // SAC Wandern: hoechster genannter Grad
  const sac = [...t.matchAll(/(?<![A-Za-z0-9])T\s?([1-6])(?:\s?[-/]\s?T?\s?([1-6]))?(?![A-Za-z0-9])/g)];
  if (sac.length) {
    const nums = sac.flatMap((m) => [+m[1]!, m[2] ? +m[2] : 0]);
    add("sac_hiking", `T${Math.max(...nums)}`);
  }

  // Schneeschuh
  const wt = [...t.matchAll(/(?<![A-Za-z0-9])WT\s?([1-6])(?:\s?[-/]\s?(?:WT)?\s?([1-6]))?(?![A-Za-z0-9])/g)];
  if (wt.length) add("sac_snowshoe", `WT${Math.max(...wt.flatMap((m) => [+m[1]!, m[2] ? +m[2] : 0]))}`);

  // Klettersteig
  if (/klettersteig|via\s?ferrata|(?<![A-Za-z])KS(?![A-Za-z])|ferrata/i.test(t)) {
    const labelled = /(?:klettersteig(?:skala|grad|schwierigkeit)?|via\s?ferrata|(?<![A-Za-z])KS|schwierigkeit(?:sgrad)?|grad|bewertung)[^A-Za-z0-9]{0,4}([A-F])(?:\s?[/-]\s?([A-F]))?(?![A-Za-z0-9])/i;
    const m = labelled.exec(t) ?? /(?<![A-Za-z0-9])([A-F])\s?[/-]\s?([A-F])(?![A-Za-z0-9])/.exec(t);
    if (m) {
      const a = m[1]!.toUpperCase();
      const b = m[2]?.toUpperCase();
      if (b && validGrade("via_ferrata", `${a}/${b}`)) add("via_ferrata", `${a}/${b}`);
      else add("via_ferrata", b ?? a);
    }
  }

  // Hochtour / Ski
  const alpineScale: DifficultyScale = isSki ? "sac_ski" : "sac_alpine";
  const multi = /(?<![A-Za-z0-9])(WS|ZS|SS|AS|EX)([+-])?(?![A-Za-z0-9])/.exec(t);
  if (multi) add(alpineScale, `${multi[1]}${multi[2] ?? ""}`);
  else if (/ziemlich\s+schwierig/i.test(t)) add(alpineScale, "ZS");
  else if (/wenig\s+schwierig/i.test(t)) add(alpineScale, "WS");
  else {
    const single = /(?:hochtour(?:enskala)?|skitour(?:enskala)?|skiskala|sac|alpin(?:skala)?|gletscher|schwierigkeit|grad)[^A-Za-z0-9]{0,4}(L|S)([+-])?(?![A-Za-z0-9])/i.exec(t);
    // einzelne Buchstaben nur grossgeschrieben, sonst "Schwierigkeit: leicht" -> "l"
    if (single && /^[LS]$/.test(single[1]!)) add(alpineScale, `${single[1]}${single[2] ?? ""}`);
  }

  // Eis / Mixed
  const wi = /(?<![A-Za-z0-9])WI\s?([1-7])(\+)?(?![A-Za-z0-9])/.exec(t);
  if (wi) add("wi", `WI${wi[1]}${wi[2] ?? ""}`);
  const mixed = /(?<![A-Za-z0-9])M(1[0-2]|[1-9])(?![A-Za-z0-9])/.exec(t);
  if (mixed) add("mixed", `M${mixed[1]}`);

  // UIAA
  const uiaa = /(?:UIAA|kletterschwierigkeit|kletterei|schl[uü]sselstelle|klettern)[^A-Za-z0-9]{0,12}(?:grad\s*)?(XII|XI|X|IX|VIII|VII|VI|IV|V|III|II|I)([+-])?(?![A-Za-z0-9])/i.exec(t);
  if (uiaa && (uiaa[1] === uiaa[1]!.toUpperCase() || /UIAA/i.test(uiaa[0]))) {
    const roman = uiaa[1]!.toUpperCase();
    if (roman in ROMAN_VALUE) {
      let grade = `${roman}${uiaa[2] ?? ""}`;
      if (!validGrade("uiaa", grade)) grade = roman;
      add("uiaa", grade);
    }
  }

  // Franzoesisch
  const fr = /(?<![A-Za-z0-9])([5-9][abc])(\+)?(?![A-Za-z0-9])/.exec(t);
  if (fr) {
    const g = `${fr[1]}${fr[2] ?? ""}`;
    add("french", validGrade("french", g) ? g : fr[1]!);
  }

  // Woerter
  if (out.length === 0 && options.words !== false) {
    const scale = options.wordScale ?? "sac_hiking";
    const wordGrade = (g: "easy" | "medium" | "hard") => {
      if (scale !== "sac_hiking") return null;
      return g === "easy" ? "T1" : g === "medium" ? "T2" : "T4";
    };
    const lower = t.toLowerCase().replace(/schwierigkeit\w*/g, " ");
    let g: "easy" | "medium" | "hard" | null = null;
    if (/mittelschwer|mittel(?!land|gebirg)|moderat|medium|intermediate/.test(lower)) g = "medium";
    else if (/(?<!nicht )(?<!un)(?<!wenig )(schwer|schwierig|anspruchsvoll|difficult|hard|expert)/.test(lower)) g = "hard";
    else if (/leicht|einfach|easy/.test(lower)) g = "easy";
    const grade = g ? wordGrade(g) : null;
    if (grade) add(scale, grade);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tourtyp
// ---------------------------------------------------------------------------

const TYPE_RULES: [RegExp, TourType][] = [
  [/klettersteig|via\s?ferrata|ferrata/i, "via_ferrata"],
  [/ski(?:hoch)?tour|schitour|skibergsteig|ski\s?mountaineering|ski\s?touring|backcountry ski/i, "ski_tour"],
  [/schneeschuh|snowshoe/i, "snowshoe"],
  [/eisklettern|eisfall|ice\s?climbing/i, "ice_climbing"],
  [/hochtour|alpintour|gletschertour|hochalpin|mountaineering|alpine\s?climb/i, "alpine"],
  [/klettern|kletterroute|mehrseill|sportklettern|alpinklettern|kletterei|climbing/i, "climbing"],
  [/trail\s?-?run|trailrunning|berglauf|joggen|laufen|running|\blauf\b/i, "trail_run"],
  [/mountain\s?bike|mountainbike|\bmtb\b|radtour|rennrad|fahrrad|e-?bike|gravel|radfahren|cycling|bike/i, "bike"],
  [/bergwander|bergtour|gipfeltour|gipfelwanderung|mountain\s?hik|bergsteigen/i, "mountain_hike"],
  [/wander|spaziergang|rundweg|hik(?:e|ing)|walk/i, "hike"],
];

/** Tourtyp aus Freitext (Kategorie, Titel, Sportart); strengere Typen zuerst (Klettersteig vor Klettern). `undefined`, wenn unklar. */
export function mapTourType(text: string | null | undefined): TourType | undefined {
  if (!text) return undefined;
  for (const [re, type] of TYPE_RULES) if (re.test(text)) return type;
  return undefined;
}
