/**
 * Deutsche Anzeigetexte fuer Enum-Werte aus `lib/types.ts`.
 * Client- und serverseitig nutzbar.
 */
import type {
  CustomHutType,
  HutStayKind,
  ParticipantStatus,
  Season,
  StravaInboxState,
  TourSource,
  TourStatus,
  TourType,
  TourVisibility,
  WeatherSymbol,
} from "./types";

export const TOUR_STATUS_LABELS: Record<TourStatus, string> = {
  planned: "Geplant",
  done: "Gemacht",
  aborted: "Abgebrochen",
};

export const TOUR_TYPE_LABELS: Record<TourType, string> = {
  hike: "Wandern",
  mountain_hike: "Bergwandern",
  via_ferrata: "Klettersteig",
  alpine: "Hochtour",
  ski_tour: "Skitour",
  snowshoe: "Schneeschuhtour",
  ice_climbing: "Eisklettern",
  climbing: "Klettern",
  trail_run: "Trailrun",
  bike: "Rad / MTB",
  other: "Sonstige",
};

export const TOUR_SOURCE_LABELS: Record<TourSource, string> = {
  manual: "Manuell",
  gpx: "GPX/FIT",
  url: "URL-Import",
  strava: "Strava",
};

export const TOUR_VISIBILITY_LABELS: Record<TourVisibility, string> = {
  private: "Privat",
  groups: "Gruppen",
  all_users: "Alle Nutzer",
};

export const PARTICIPANT_STATUS_LABELS: Record<ParticipantStatus, string> = {
  invited: "Eingeladen",
  accepted: "Zugesagt",
  maybe: "Vielleicht",
  declined: "Abgesagt",
};

export const WEATHER_SYMBOL_LABELS: Record<WeatherSymbol, string> = {
  sunny: "Sonnig",
  partly_cloudy: "Teils bewölkt",
  cloudy: "Bewölkt",
  rain: "Regen",
  snow: "Schnee",
  fog: "Nebel",
  storm: "Sturm",
};

export const HUT_STAY_KIND_LABELS: Record<HutStayKind, string> = {
  overnight: "Übernachtung",
  stop: "Einkehr",
};

export const SEASON_LABELS: Record<Season, string> = {
  summer: "Sommer",
  winter: "Winter",
};

export const CUSTOM_HUT_TYPE_LABELS: Record<CustomHutType, string> = {
  hut: "Hütte",
  alm: "Alm",
  biwak: "Biwak",
  gasthaus: "Gasthaus",
};

export const STRAVA_INBOX_STATE_LABELS: Record<StravaInboxState, string> = {
  pending: "Offen",
  accepted: "Übernommen (in Arbeit)",
  ignored: "Ignoriert",
  imported: "Importiert",
};
