/**
 * Huettenbesuche -> CSV (UTF-8 mit BOM, `;`-getrennt, Excel DE). Rein, nutzt `buildCsv` aus `lib/csv.ts`.
 */
import type { HutVisitExportRow } from "./db/repos/huts";
import { buildCsv, type CsvCell, type CsvOptions } from "./csv";
import { formatDateDE } from "./dates";
import { HUT_STAY_KIND_LABELS, SEASON_LABELS } from "./labels";

export const HUT_CSV_HEADER = [
  "Datum",
  "Hütte",
  "Gebirge",
  "Höhe (m)",
  "Art",
  "Nächte",
  "Saison",
  "Winterraum",
  "Bewertung",
  "Tour",
  "Begleitung",
  "Notizen",
] as const;

export function hutVisitCsvRow(r: HutVisitExportRow): CsvCell[] {
  const v = r.visit;
  return [
    formatDateDE(v.date),
    r.hutName,
    r.range,
    r.ele,
    HUT_STAY_KIND_LABELS[v.kind],
    v.nights,
    v.season ? SEASON_LABELS[v.season] : null,
    v.winterraum ? "ja" : "nein",
    v.rating,
    r.tourTitle,
    r.companions.join("; "),
    v.notes,
  ];
}

export function hutVisitsToCsv(rows: HutVisitExportRow[], opts: CsvOptions = {}): string {
  return buildCsv(HUT_CSV_HEADER, rows.map(hutVisitCsvRow), opts);
}
