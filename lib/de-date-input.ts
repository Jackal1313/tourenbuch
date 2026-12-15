/**
 * Deutsche Datums-/Zeiteingabe (pure Funktionen, client- und serverseitig).
 *
 * `DateInputDE`/`TimeInputDE` senden neben dem ISO-Wert (`name`) den Rohtext (`name__raw`).
 * So kann der Server eine ungueltige Eingabe als Feldfehler melden, statt sie still als
 * "kein Datum" zu speichern (`rawInputError`).
 */
import { isIsoDate } from "./dates";

export const RAW_SUFFIX = "__raw";

/** Zweistellige Jahre: > 30 -> 19xx, sonst 20xx. */
export function expandTwoDigitYear(yy: number): number {
  return yy > 30 ? 1900 + yy : 2000 + yy;
}

/** `01.07.2026` / `1.7.26` -> `2026-07-01`; leer oder ungueltig -> null. */
export function parseDateDE(text: string): string | null {
  const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\s*$/.exec(text);
  if (!m) return null;
  const y = m[3]!.length === 2 ? expandTwoDigitYear(Number(m[3])) : Number(m[3]);
  const iso = `${String(y).padStart(4, "0")}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

export function isoToDE(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

/** `8:30`, `08.30`, `0830` -> `08:30`; sonst null. */
export function parseTimeDE(text: string): string | null {
  const m = /^\s*(\d{1,2})[:.]?(\d{2})\s*$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export const INVALID_DATE_MESSAGE = "Ungültiges Datum (TT.MM.JJJJ).";
export const INVALID_TIME_MESSAGE = "Ungültige Uhrzeit (HH:MM).";

/**
 * Feldfehler, wenn zu `name` ein Rohtext mitgeschickt wurde, der nicht als Datum/Uhrzeit lesbar ist;
 * sonst null (auch wenn kein Rohtext da ist, z. B. bei aelteren Clients).
 */
export function rawInputError(formData: FormData, name: string, kind: "date" | "time"): string | null {
  const raw = formData.get(`${name}${RAW_SUFFIX}`);
  if (typeof raw !== "string" || raw.trim() === "") return null;
  if (kind === "date") return parseDateDE(raw) ? null : INVALID_DATE_MESSAGE;
  return parseTimeDE(raw) ? null : INVALID_TIME_MESSAGE;
}

/** Wie `rawInputError` fuer alle Datumsfelder, deren Name mit `prefix` beginnt (z. B. `hutdate-`). */
export function rawDateErrorForPrefix(formData: FormData, prefix: string): string | null {
  for (const key of formData.keys()) {
    if (key.startsWith(prefix) && key.endsWith(RAW_SUFFIX)) {
      const err = rawInputError(formData, key.slice(0, -RAW_SUFFIX.length), "date");
      if (err) return err;
    }
  }
  return null;
}
