/**
 * `ImportedTour` (+ Gipfeltreffer) -> Startwerte des Tourformulars. Rein, client-tauglich.
 */
import type { TourFormInitial } from "@/components/tours/form-types";
import { formatDuration, todayBerlin } from "../dates";
import type { ImportedTour } from "../types";

export interface PeakMatch {
  name: string;
  osmId: number | null;
  ele: number | null;
  route?: string;
}

const km = (m: number) => String(Math.round(m / 10) / 100).replace(".", ",");

/** Status: Tag in der Vergangenheit -> gemacht, sonst (kein Datum, heute, Zukunft) -> geplant. */
export function importStatus(date: string | undefined, today: string = todayBerlin()): TourFormInitial["status"] {
  return date && date < today ? "done" : "planned";
}

export function importedToFormInitial(t: ImportedTour, peaks: PeakMatch[] = [], today: string = todayBerlin()): TourFormInitial {
  const notes = [
    t.notes ?? t.description ?? "",
    t.huts?.length ? `Hütten (laut Quelle): ${t.huts.map((h) => h.name).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    id: null,
    title: t.title,
    status: importStatus(t.date, today),
    date: t.date ?? "",
    endDate: t.endDate ?? "",
    startTime: "",
    type: t.type ?? "mountain_hike",
    distanceKm: t.distanceM != null ? km(t.distanceM) : "",
    ascentM: t.ascentM != null ? String(t.ascentM) : "",
    descentM: t.descentM != null ? String(t.descentM) : "",
    duration: t.durationS != null ? formatDuration(t.durationS) : "",
    maxAltM: t.maxAltM != null ? String(t.maxAltM) : "",
    notes,
    rating: null,
    visibility: "private",
    shareGroupIds: [],
    difficulties: t.difficulty ?? [],
    peaks: peaks.map((p) => ({
      osmId: p.osmId,
      name: p.name,
      ele: p.ele,
      up: p.route ? { routeId: null, name: p.route, scale: null, grade: null } : null,
      down: null,
      showDown: false,
    })),
    huts: [],
    hasTrack: false,
    source: "url",
  };
}
