/**
 * Huettenvorschlaege auf der Tourdetailseite (pure Entscheidungslogik, ohne DB).
 * - "track": Tour hat einen Track, aber noch keine Huetten -> Katalog-Huetten <= 100 m am Track vorschlagen.
 * - "confirm": Tour hat Huetten (z. B. aus der Idee), aber fuer manche noch keinen eigenen Besuch
 *   (auch nach "Als gemacht eintragen") -> Besuch per Klick bestaetigen.
 * Nichts davon wird ohne ausdruecklichen Klick des Besitzers uebernommen.
 */
import { canManageHutSuggestions } from "./authz";
import type { TourStatus } from "./types";

export type HutSuggestionMode = "track" | "confirm";

export interface HutSuggestionState {
  userId: string | null | undefined;
  ownerId: string;
  status: TourStatus;
  hasTrack: boolean;
  /** Anzahl Eintraege in `tour_huts`. */
  hutCount: number;
  /** Huetten der Tour ohne eigenen Besuch. */
  unvisitedCount: number;
  dismissed: boolean;
}

export function hutSuggestionMode(s: HutSuggestionState): HutSuggestionMode | null {
  if (!canManageHutSuggestions(s.userId, { ownerId: s.ownerId })) return null;
  if (s.dismissed) return null;
  if (s.hutCount === 0) return s.hasTrack ? "track" : null;
  if (s.status === "done" && s.unvisitedCount > 0) return "confirm";
  return null;
}
