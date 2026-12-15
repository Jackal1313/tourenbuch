/**
 * Tour -> CSV-Zeilen (Spalten laut PLAN.md "CSV-Export"). Rein, nutzt `buildCsv` aus `lib/csv.ts`.
 */
import type { TourExportRow } from "./db/repos/tours";
import { buildCsv, type CsvCell, type CsvOptions } from "./csv";
import { formatDateDE, formatDuration } from "./dates";
import { SCALES } from "./difficulty";
import { TOUR_ABORTED_LABEL, TOUR_SOURCE_LABELS, TOUR_STATUS_LABELS, TOUR_TYPE_LABELS, WEATHER_SYMBOL_LABELS } from "./labels";
import { symbolForWeatherCode } from "./weather";

export const TOUR_CSV_HEADER = [
  "Datum",
  "Enddatum",
  "Status",
  "Titel",
  "Typ",
  "Gipfel",
  "Routen",
  "Skala",
  "Grad",
  "Strecke (km)",
  "Aufstieg (Hm)",
  "Abstieg (Hm)",
  "Dauer (h:mm)",
  "Max. Höhe (m)",
  "Wetter",
  "Temp. min (°C)",
  "Temp. max (°C)",
  "Niederschlag (mm)",
  "Wind (km/h)",
  "Begleitung",
  "Besitzer",
  "Quelle",
  "Quell-URL",
  "Notizen",
] as const;

const ROLE_LABEL = { up: "Aufstieg", down: "Abstieg" } as const;

export function tourCsvRow(r: TourExportRow): CsvCell[] {
  const { tour, weather } = r;
  const peakNames = [...new Set(r.peaks.map((p) => p.name))];
  const routes = r.peaks
    .filter((p) => p.routeText)
    .map((p) => `${p.name}: ${p.routeText}${p.role ? ` (${ROLE_LABEL[p.role]})` : ""}`);
  const symbol = weather?.symbol ?? (weather?.weatherCode != null ? symbolForWeatherCode(weather.weatherCode) : null);
  return [
    formatDateDE(tour.date),
    formatDateDE(tour.endDate),
    tour.status === "done" && tour.aborted ? TOUR_ABORTED_LABEL : TOUR_STATUS_LABELS[tour.status],
    tour.title,
    TOUR_TYPE_LABELS[tour.type] ?? tour.type,
    peakNames.join("; "),
    routes.join("; "),
    r.difficulties.map((d) => SCALES[d.scale]?.label ?? d.scale).join(" | "),
    r.difficulties.map((d) => d.grade).join(" | "),
    tour.distanceM == null ? null : Math.round(tour.distanceM / 10) / 100,
    tour.ascentM,
    tour.descentM,
    formatDuration(tour.durationS),
    tour.maxAltM,
    symbol ? WEATHER_SYMBOL_LABELS[symbol] : null,
    weather?.tempMin,
    weather?.tempMax,
    weather?.precipitationMm,
    weather?.windMaxKmh,
    r.companions.join("; "),
    r.ownerName,
    TOUR_SOURCE_LABELS[tour.source],
    tour.sourceUrl,
    tour.notes,
  ];
}

export function toursToCsv(rows: TourExportRow[], opts: CsvOptions = {}): string {
  return buildCsv(TOUR_CSV_HEADER, rows.map(tourCsvRow), opts);
}
