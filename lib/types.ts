/**
 * Gemeinsame Domaenentypen fuer Tourenbuch.
 *
 * Diese Datei ist client- und serverseitig importierbar (kein `server-only`).
 * Die `as const`-Arrays sind die einzige Quelle der Wahrheit fuer Enum-Werte:
 * das Drizzle-Schema (`lib/db/schema`) baut seine pgEnums daraus, die UI ihre
 * Auswahllisten (Labels in `lib/labels.ts`).
 */

// ---------------------------------------------------------------------------
// Touren
// ---------------------------------------------------------------------------

export const TOUR_STATUSES = ["planned", "done", "aborted"] as const;
export type TourStatus = (typeof TOUR_STATUSES)[number];

/**
 * Tourtypen. Wird als `text` gespeichert (kein pgEnum), damit neue Typen ohne
 * Migration ergaenzt werden koennen. Standard-Skala je Typ: `DEFAULT_SCALE_FOR_TYPE`
 * in `lib/difficulty.ts`.
 */
export const TOUR_TYPES = [
  "hike",
  "mountain_hike",
  "via_ferrata",
  "alpine",
  "ski_tour",
  "snowshoe",
  "ice_climbing",
  "climbing",
  "trail_run",
  "bike",
  "other",
] as const;
export type TourType = (typeof TOUR_TYPES)[number];

export const TOUR_SOURCES = ["manual", "gpx", "url", "strava"] as const;
export type TourSource = (typeof TOUR_SOURCES)[number];

/**
 * Sichtbarkeit einer Tour (Regeln zentral in `lib/authz.ts`):
 * - `private`:   Besitzer + Teilnehmer
 * - `groups`:    zusaetzlich Mitglieder der Gruppen aus `tour_shares`
 * - `all_users`: alle angemeldeten Nutzer
 */
export const TOUR_VISIBILITIES = ["private", "groups", "all_users"] as const;
export type TourVisibility = (typeof TOUR_VISIBILITIES)[number];

export const PARTICIPANT_STATUSES = ["invited", "accepted", "maybe", "declined"] as const;
export type ParticipantStatus = (typeof PARTICIPANT_STATUSES)[number];

/**
 * Plan-Werte einer geplanten Tour, eingefroren beim Wechsel auf "gemacht"
 * (Vergleich Plan vs. Ist in der Detailansicht).
 */
export interface PlanSnapshot {
  date: string | null;
  endDate: string | null;
  distanceM: number | null;
  ascentM: number | null;
  descentM: number | null;
  durationS: number | null;
  maxAltM: number | null;
}

export const PEAK_ROUTE_ROLES = ["up", "down"] as const;
export type PeakRouteRole = (typeof PEAK_ROUTE_ROLES)[number];

export const GROUP_ROLES = ["owner", "member"] as const;
export type GroupRole = (typeof GROUP_ROLES)[number];

// ---------------------------------------------------------------------------
// Geometrie
// ---------------------------------------------------------------------------

/** Koordinate in WGS84, Reihenfolge wie GeoJSON: [Laengengrad, Breitengrad]. */
export type LngLat = [lon: number, lat: number];

/** Vereinfachtes Hoehenprofil: Punkte [Distanz ab Start in m, Hoehe in m]. */
export type ProfilePoint = [distanceM: number, eleM: number];
export interface ElevationProfile {
  points: ProfilePoint[];
}

// ---------------------------------------------------------------------------
// Schwierigkeit (Skalen und Grade: `lib/difficulty.ts`)
// ---------------------------------------------------------------------------

export const DIFFICULTY_SCALES = [
  "sac_hiking",
  "via_ferrata",
  "sac_alpine",
  "sac_ski",
  "sac_snowshoe",
  "wi",
  "mixed",
  "uiaa",
  "french",
  "free",
] as const;
export type DifficultyScale = (typeof DIFFICULTY_SCALES)[number];

export interface DifficultyRating {
  scale: DifficultyScale;
  /** Grad als Text, bei gestuften Skalen einer der Werte aus `SCALES[scale].grades`. */
  grade: string;
}

// ---------------------------------------------------------------------------
// Wetter
// ---------------------------------------------------------------------------

export const WEATHER_SOURCES = ["auto", "manual"] as const;
export type WeatherSource = (typeof WEATHER_SOURCES)[number];

export const WEATHER_SYMBOLS = ["sunny", "partly_cloudy", "cloudy", "rain", "snow", "fog", "storm"] as const;
export type WeatherSymbol = (typeof WEATHER_SYMBOLS)[number];

// ---------------------------------------------------------------------------
// Huetten
// ---------------------------------------------------------------------------

/**
 * Stabile Huetten-Referenz ueber alle Quellen:
 * `hutres:<id>` (Hutres-Katalog), `osm:<n|w><id>` (OSM-Ergaenzung, z. B. `osm:n123`), `custom:<uuid>` (`huts_custom`).
 */
export type HutRef = `hutres:${number}` | `osm:${string}` | `custom:${string}`;
export const HUT_REF_PATTERN = /^(hutres:\d+|osm:[nw]\d+|custom:[0-9a-f-]{36})$/;

export function isHutRef(value: string): value is HutRef {
  return HUT_REF_PATTERN.test(value);
}

export const HUT_STAY_KINDS = ["overnight", "stop"] as const;
export type HutStayKind = (typeof HUT_STAY_KINDS)[number];

export const SEASONS = ["summer", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export const CUSTOM_HUT_TYPES = ["hut", "alm", "biwak", "gasthaus"] as const;
export type CustomHutType = (typeof CUSTOM_HUT_TYPES)[number];

// ---------------------------------------------------------------------------
// Strava
// ---------------------------------------------------------------------------

export const STRAVA_INBOX_STATES = ["pending", "accepted", "ignored", "imported"] as const;
export type StravaInboxState = (typeof STRAVA_INBOX_STATES)[number];

// ---------------------------------------------------------------------------
// Jobs (Queue in `lib/jobs/`)
// ---------------------------------------------------------------------------

export const JOB_STATES = ["pending", "running", "done", "failed"] as const;
export type JobState = (typeof JOB_STATES)[number];

// ---------------------------------------------------------------------------
// URL-Import (`lib/importers/`)
// ---------------------------------------------------------------------------

/** Ergebnis eines URL-Importers; wird als Vorschau-Formular angezeigt, nie direkt gespeichert. */
export interface ImportedTour {
  title: string;
  /** ISO-Datum `YYYY-MM-DD`. */
  date?: string;
  /** Letzter Tag bei Mehrtagestouren (ISO). */
  endDate?: string;
  type?: TourType;
  distanceM?: number;
  ascentM?: number;
  descentM?: number;
  /** Hoechster Punkt in m. */
  maxAltM?: number;
  durationS?: number;
  peaks?: { name: string; route?: string }[];
  difficulty?: { scale: DifficultyScale; grade: string }[];
  /** GPX als XML-Text, falls die Quelle einen Track liefert. */
  gpx?: string;
  sourceUrl: string;
  imageUrl?: string;
  description?: string;
  /** Eigene Notizen/Tipps aus der Quelle (landen im Notizfeld; sonst wird `description` genutzt). */
  notes?: string;
  /** Huetten der Tour (Name; Vorschlag, wird nicht automatisch verknuepft). */
  huts?: { name: string }[];
  /** Startpunkt, falls bekannt und kein GPX vorhanden. */
  startPoint?: { lat: number; lon: number };
}

/** Schnittstelle fuer URL-Importer (Registry in `lib/importers/`). */
export interface Importer {
  /** Stabile Kennung (= Dateiname in `lib/importers/`), z. B. `komoot`. */
  id: string;
  /** Anzeigename fuer "Erkannt: ...", z. B. `Komoot`. */
  label: string;
  canHandle(url: URL): boolean;
  parse(url: URL, fetchFn: typeof fetch): Promise<ImportedTour>;
}

// ---------------------------------------------------------------------------
// Sitzung
// ---------------------------------------------------------------------------

/** Angemeldeter Nutzer, wie ihn `lib/session.ts` liefert. */
export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  displayName: string | null;
  isAdmin: boolean;
}
