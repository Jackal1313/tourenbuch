import type { CompanionChip } from "@/lib/companions";
import type { DifficultyScale, HutStayKind, TourStatus, TourVisibility } from "@/lib/types";

export interface RouteDraft {
  routeId: string | null;
  name: string;
  /** Standard-Schwierigkeit der Route (Katalog) bzw. beim Neuanlegen eingegeben. */
  scale: DifficultyScale | null;
  grade: string | null;
}

export interface PeakDraft {
  key: string;
  osmId: number | null;
  name: string;
  ele: number | null;
  up: RouteDraft | null;
  down: RouteDraft | null;
  /** Abstieg ueber eine andere Route erfassen. */
  showDown: boolean;
}

/** Huette im Tourformular. `date` leer = Tourdatum; `createVisit` = Besuch im Huettenbuch eintragen. */
export interface HutDraft {
  key: string;
  ref: string;
  name: string;
  ele: number | null;
  kind: HutStayKind;
  date: string;
  nights: number;
  createVisit: boolean;
}

/** Huettenvorschlag (am Track gefunden oder aus einem Import erkannt). */
export interface HutSuggestion {
  ref: string;
  name: string;
  ele: number | null;
}

export interface DifficultyDraft {
  key: string;
  scale: DifficultyScale;
  grade: string;
}

export interface TourFormInitial {
  id: string | null;
  title: string;
  status: TourStatus;
  /** Gemachte Tour abgebrochen. */
  aborted: boolean;
  date: string;
  endDate: string;
  startTime: string;
  type: string;
  distanceKm: string;
  ascentM: string;
  descentM: string;
  duration: string;
  maxAltM: string;
  notes: string;
  rating: number | null;
  visibility: TourVisibility;
  difficulties: { scale: DifficultyScale; grade: string }[];
  peaks: Omit<PeakDraft, "key">[];
  huts: Omit<HutDraft, "key">[];
  /** Begleitung (App-Nutzer mit Anzeigename, Freitext-Namen). */
  companions: CompanionChip[];
  hasTrack: boolean;
  source: string;
}

let counter = 0;
export const newKey = () => `k${Date.now().toString(36)}${(counter++).toString(36)}`;
