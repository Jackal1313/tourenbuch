/** Platzhalter-/Eingabeformate fuer Formulare (rein). */
import { formatDuration } from "./dates";

/** 12345 m -> "12,35" (km, Dezimalkomma); leer, wenn kein Wert. */
export function kmInput(m: number | null | undefined): string {
  return m == null ? "" : String(Math.round(m / 10) / 100).replace(".", ",");
}

export function formatDurationInput(s: number | null | undefined): string {
  return s == null ? "" : formatDuration(s);
}
