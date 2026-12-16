/**
 * Huetten: gemeinsame Typen und reine Helfer (client- und serverseitig nutzbar, keine Node-Importe).
 * Katalogaufbau: `lib/huts-merge.ts`; Laden/Suche: `lib/huts.ts`; DB: `lib/db/repos/huts.ts`.
 */
import { isHutRef, type CustomHutType, type HutRef, type Season } from "./types";

/** Herkunft eines Katalogeintrags: hut-reservation, Huetten-Holiday, CAA (Alpenverein), OSM, eigener Eintrag. */
export type HutSource = "hr" | "hh" | "caa" | "osm" | "custom";

/** Buchungsweg: online ueber hut-reservation.org / Huetten-Holiday, nur E-Mail-Anfrage, sonst direkt bei der Huette. */
export const BOOKING_KINDS = ["hut-reservation", "huetten-holiday", "email", "direct"] as const;
export type BookingKind = (typeof BOOKING_KINDS)[number];

export const BOOKING_LABELS: Record<BookingKind, string> = {
  "hut-reservation": "hut-reservation.org",
  "huetten-holiday": "Hütten-Holiday",
  email: "E-Mail-Anfrage",
  direct: "Direkt bei der Hütte",
};

export const HUT_SOURCE_LABELS: Record<HutSource, string> = {
  hr: "hut-reservation.org",
  hh: "Hütten-Holiday",
  caa: "Alpenverein (CAA)",
  osm: "OpenStreetMap",
  custom: "Eigener Eintrag",
};

/** Eintrag des Huettenkatalogs (Hutres + OSM), so wie ihn `data/huts.json.gz` enthaelt. */
export interface CatalogHut {
  ref: HutRef;
  src: Exclude<HutSource, "custom">;
  name: string;
  lat: number;
  lon: number;
  ele: number | null;
  beds: number | null;
  country?: string;
  /** Verein / Sektion bzw. Betreiber. */
  club?: string;
  /** Gebirge / Gebirgsgruppe. */
  range?: string;
  /** CAA-Kategorie bzw. Art (Text aus der Quelle). */
  category?: string;
  /** null = unbekannt. */
  selfCatering: boolean | null;
  winterRoom?: boolean;
  booking: BookingKind;
  /** hut-reservation.org Mandant. */
  tenantCode?: string;
  /** Huetten-Holiday-Slug. */
  slug?: string;
  email?: string;
  phone?: string;
  website?: string;
  warden?: string;
}

/** Katalogeintrag (oder eigener Eintrag) mit angewendeten Korrekturen, wie ihn die Oberflaeche sieht. */
export interface HutView extends Omit<CatalogHut, "src"> {
  src: HutSource;
  customType?: CustomHutType;
  /** Eigene Notiz des Betrachters (`hut_overrides`, Feld `notes`). */
  notes?: string;
  /** Felder, die per Korrektur ueberschrieben sind. */
  overridden?: string[];
}

// ---------------------------------------------------------------------------
// Referenzen und URL-Kennungen
// ---------------------------------------------------------------------------

/** `hutres:12` -> `hutres-12` (URL-tauglich, ohne `:`). */
export function refToSlug(ref: string): string {
  return ref.replace(":", "-");
}

/** Gegenstueck zu `refToSlug`; null bei ungueltigen Werten. */
export function slugToRef(slug: string): HutRef | null {
  const i = slug.indexOf("-");
  if (i <= 0) return null;
  const ref = `${slug.slice(0, i)}:${slug.slice(i + 1)}`;
  return isHutRef(ref) ? ref : null;
}

// ---------------------------------------------------------------------------
// Saison
// ---------------------------------------------------------------------------

/**
 * Saison aus dem Datum vorschlagen: Dezember bis April = Winter, sonst Sommer.
 * Ski- und Schneeschuhtouren zaehlen immer als Winter. Ohne Datum: null.
 */
export function suggestSeason(date: string | null | undefined, tourType?: string | null): Season | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (tourType === "ski_tour" || tourType === "snowshoe") return "winter";
  const month = Number(date.slice(5, 7));
  return month === 12 || month <= 4 ? "winter" : "summer";
}

// ---------------------------------------------------------------------------
// Selbstversorger / Buchungsweg
// ---------------------------------------------------------------------------

/**
 * Selbstversorger aus der CAA-Kategorie ableiten.
 * true: Biwak, Selbstversorgerhuette, unbewirtschaftet. false: Kategorie I-III (Schutzhuetten),
 * Jugendherberge, Gasthaus. Sonst null (unbekannt, z. B. "sonstige" oder "-").
 */
export function selfCateringFromCategory(category: string | null | undefined): boolean | null {
  if (!category) return null;
  const c = category
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (/biwak|bivac|bivouac|selbstversorger|unbewirtschaftet|winterraum/.test(c)) return true;
  if (/kategorie\s*(i{1,3}|1|2|3)\b|jugendherberge|jugendheim|gasthaus|gasthof|bewirtschaftet/.test(c)) return false;
  return null;
}

export interface BookingInfo {
  kind: BookingKind;
  tenantCode?: string;
  slug?: string;
}

/** Buchungsweg aus Quelle und Export-Flags. */
export function bookingFor(src: CatalogHut["src"], opts: { emailInquiry?: boolean } = {}): BookingKind {
  if (src === "hr") return "hut-reservation";
  if (src === "hh") return opts.emailInquiry ? "email" : "huetten-holiday";
  return "direct";
}

export interface BookingLink {
  label: string;
  url: string;
  external: boolean;
}

/** Nur http(s)-URLs zulassen; Adressen ohne Schema (`www.x.at`) bekommen https. */
export function safeWebsite(raw: string | null | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** `tel:`-Link aus einer Telefonnummer (nur Ziffern und +). */
export function telHref(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return digits && digits.replace(/\D/g, "").length >= 5 ? `tel:${digits}` : null;
}

export function mailHref(email: string | null | undefined, subject?: string): string | null {
  const v = email?.trim();
  if (!v || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return null;
  return `mailto:${v}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;
}

/**
 * Buchungs-Buttons einer Huette (Deep Links). hut-reservation.org: Buchungsassistent der Huette;
 * Huetten-Holiday: Seite per Slug; E-Mail-Anfrage bzw. direkt: mailto/Webseite.
 * `hutresBaseUrl` (ENV `HUTRES_BASE_URL`, optional) fuegt einen Link in die eigene Hutres-Instanz hinzu.
 */
export function bookingLinks(hut: Pick<HutView, "ref" | "booking" | "name" | "slug" | "email" | "website">, hutresBaseUrl?: string | null): BookingLink[] {
  const out: BookingLink[] = [];
  if (hut.booking === "hut-reservation" && hut.ref.startsWith("hutres:")) {
    const id = Number(hut.ref.slice(7));
    if (Number.isInteger(id) && id > 0 && id < 10_000) {
      out.push({ label: "Bei hut-reservation.org buchen", url: `https://www.hut-reservation.org/reservation/book-hut/${id}/wizard`, external: true });
    }
  } else if (hut.booking === "huetten-holiday" && hut.slug && /^[a-z0-9-]+$/i.test(hut.slug)) {
    out.push({ label: "Bei Hütten-Holiday buchen", url: `https://www.huetten-holiday.com/huts/${hut.slug}`, external: true });
  } else if (hut.booking === "email") {
    const mail = mailHref(hut.email, `Anfrage ${hut.name}`);
    if (mail) out.push({ label: "Per E-Mail anfragen", url: mail, external: false });
  }
  const site = safeWebsite(hut.website);
  if (site && out.length === 0) out.push({ label: "Website der Hütte", url: site, external: true });
  const base = safeWebsite(hutresBaseUrl);
  if (base && hut.booking !== "direct") out.push({ label: "In Hutres öffnen", url: base, external: true });
  return out;
}

// ---------------------------------------------------------------------------
// Korrekturen (hut_overrides)
// ---------------------------------------------------------------------------

/** Felder, die per Korrektur ueberschrieben werden duerfen, und ihr Werttyp. */
export const OVERRIDE_FIELDS = {
  name: "text",
  ele: "int",
  beds: "int",
  range: "text",
  club: "text",
  phone: "text",
  email: "text",
  website: "text",
  selfCatering: "bool",
  notes: "text",
} as const;
export type OverrideField = keyof typeof OVERRIDE_FIELDS;

export const OVERRIDE_LABELS: Record<OverrideField, string> = {
  name: "Name",
  ele: "Höhe (m)",
  beds: "Betten",
  range: "Gebirge",
  club: "Verein",
  phone: "Telefon",
  email: "E-Mail",
  website: "Website",
  selfCatering: "Selbstversorger",
  notes: "Notiz",
};

/** Felder, die als Aenderung vorgeschlagen werden koennen (Notiz ist privat und gehoert nicht dazu). */
export const SUGGEST_FIELDS = (Object.keys(OVERRIDE_FIELDS) as OverrideField[]).filter((f) => f !== "notes");
export type SuggestField = Exclude<OverrideField, "notes">;

export function isSuggestField(v: string): v is SuggestField {
  return (SUGGEST_FIELDS as string[]).includes(v);
}

/** Wert fuer die Anzeige (Ja/Nein, leer). */
export function formatFieldValue(v: unknown): string {
  if (v == null || v === "") return "leer";
  if (typeof v === "boolean") return v ? "ja" : "nein";
  return String(v);
}

export function isOverrideField(v: string): v is OverrideField {
  return Object.prototype.hasOwnProperty.call(OVERRIDE_FIELDS, v);
}

/** Rohwert (Formular) -> gespeicherter Wert; null = Korrektur entfernen. Ungueltig -> `undefined`. */
export function parseOverrideValue(field: OverrideField, raw: unknown): string | number | boolean | null | undefined {
  const type = OVERRIDE_FIELDS[field];
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return null;
  if (type === "text") {
    if (typeof raw !== "string") return undefined;
    const v = raw.trim();
    return v.length > (field === "notes" ? 4000 : 300) ? undefined : v;
  }
  if (type === "int") {
    const n = typeof raw === "number" ? raw : Number(String(raw).trim().replace(",", "."));
    return Number.isInteger(n) && n >= 0 && n <= (field === "ele" ? 9000 : 5000) ? n : undefined;
  }
  if (raw === true || raw === "true" || raw === "yes") return true;
  if (raw === false || raw === "false" || raw === "no") return false;
  return undefined;
}

/** Korrekturen anwenden (reine Funktion; Eingabe bleibt unveraendert). */
export function applyOverrides<T extends HutView>(hut: T, overrides: ReadonlyMap<string, unknown> | undefined): T {
  if (!overrides || overrides.size === 0) return hut;
  const out: T = { ...hut };
  const changed: string[] = [];
  for (const [field, value] of overrides) {
    if (!isOverrideField(field)) continue;
    const v = parseOverrideValue(field, value);
    if (v === undefined || v === null) continue;
    (out as unknown as Record<string, unknown>)[field] = v;
    changed.push(field);
  }
  if (changed.length) out.overridden = changed;
  return out;
}
