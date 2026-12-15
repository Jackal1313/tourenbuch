/**
 * Datums-Helfer (rein, client- und serverseitig nutzbar). Tourtage sind Kalendertage
 * als `YYYY-MM-DD`-Text; Uhrzeiten werden in Europe/Berlin interpretiert.
 */
export const TZ = "Europe/Berlin";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Kalendertag (YYYY-MM-DD) eines Zeitpunkts in Berlin. */
export function berlinDate(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return parts; // en-CA liefert YYYY-MM-DD
}

export function todayBerlin(now: Date = new Date()): string {
  return berlinDate(now);
}

/** Uhrzeit HH:MM eines Zeitpunkts in Berlin. */
export function berlinTime(d: Date): string {
  return new Intl.DateTimeFormat("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

/** Ganze Tage von `a` bis `b` (b - a), beide YYYY-MM-DD. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Offset (ms) von Berlin gegenueber UTC zum Zeitpunkt `d`. */
function berlinOffsetMs(d: Date): number {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => Number(f.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** `2026-07-01` + `08:30` (Berliner Ortszeit) -> Zeitpunkt. */
export function berlinLocalToDate(date: string, time: string): Date {
  const naive = Date.parse(`${date}T${time}:00Z`);
  let guess = naive - berlinOffsetMs(new Date(naive));
  guess = naive - berlinOffsetMs(new Date(guess));
  return new Date(guess);
}

/** `2026-07-01` -> `01.07.2026`. */
export function formatDateDE(date: string | null | undefined): string {
  if (!date) return "";
  const [y, m, d] = date.split("-");
  return `${d}.${m}.${y}`;
}

/** Sekunden -> `h:mm` (z. B. 5:07). */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return m === 60 ? `${h + 1}:00` : `${h}:${String(m).padStart(2, "0")}`;
}

/** `h:mm`, `h` oder `h,5` Eingabe -> Sekunden; null bei leerer/ungueltiger Eingabe. */
export function parseDuration(input: string): number | null {
  const t = input.trim();
  if (!t) return null;
  const hm = /^(\d{1,3}):([0-5]?\d)$/.exec(t);
  if (hm) return Number(hm[1]) * 3600 + Number(hm[2]) * 60;
  const dec = /^(\d{1,3})(?:[.,](\d+))?$/.exec(t);
  if (dec) return Math.round(Number(`${dec[1]}.${dec[2] ?? "0"}`) * 3600);
  return null;
}
