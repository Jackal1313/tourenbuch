/**
 * iCalendar (RFC 5545) fuer geplante Touren. Rein (keine DB), siehe tests/unit/ics.test.ts.
 *
 * - Ganztaegig (`DTSTART;VALUE=DATE`, Ende exklusiv), wenn keine Startzeit bekannt ist; Mehrtagestouren
 *   laufen bis `endDate` einschliesslich.
 * - Mit Startzeit: UTC-Zeitpunkt, Ende = Start + Dauer (Standard 6 h).
 * - Zeilen werden nach 75 Oktetten gefaltet, Zeilenende CRLF, Texte escaped.
 */
import { addDays } from "./dates";
import { TOUR_TYPE_LABELS } from "./labels";
import type { LngLat, TourType } from "./types";

export interface IcsTour {
  id: string;
  title: string;
  /** ISO-Datum `YYYY-MM-DD`. */
  date: string;
  endDate?: string | null;
  startedAt?: Date | null;
  durationS?: number | null;
  type?: string | null;
  distanceM?: number | null;
  ascentM?: number | null;
  notes?: string | null;
  start?: LngLat | null;
  peaks?: string[];
  ownerName?: string | null;
}

export interface IcsOptions {
  /** Basis-URL der App fuer den Link zur Tour (ohne Slash am Ende). */
  baseUrl?: string;
  /** Zeitstempel (DTSTAMP); fuer Tests injizierbar. */
  now?: Date;
  calendarName?: string;
}

const DEFAULT_DURATION_S = 6 * 3600;

export function icsEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
}

/** Faltet eine Zeile auf hoechstens 75 Oktette (UTF-8) pro Zeile; Folgezeilen beginnen mit einem Leerzeichen. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      parts.push(cur);
      cur = "";
      curBytes = 0;
      limit = 74; // Folgezeile: fuehrendes Leerzeichen zaehlt mit
    }
    cur += ch;
    curBytes += b;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `20260715T060000Z` */
export function icsUtc(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** `20260715` */
export function icsDate(iso: string): string {
  return iso.replaceAll("-", "");
}

function description(t: IcsTour, url: string | null): string {
  const lines: string[] = [];
  const type = t.type ? (TOUR_TYPE_LABELS[t.type as TourType] ?? t.type) : null;
  if (type) lines.push(`Tourtyp: ${type}`);
  if (t.peaks?.length) lines.push(`Gipfel: ${t.peaks.join(", ")}`);
  const facts: string[] = [];
  if (t.distanceM != null) facts.push(`${(t.distanceM / 1000).toFixed(1).replace(".", ",")} km`);
  if (t.ascentM != null) facts.push(`${t.ascentM} Hm Aufstieg`);
  if (facts.length) lines.push(facts.join(", "));
  if (t.ownerName) lines.push(`Geplant von: ${t.ownerName}`);
  if (t.notes?.trim()) lines.push("", t.notes.trim().slice(0, 1500));
  if (url) lines.push("", url);
  return lines.join("\n").trim();
}

function eventLines(t: IcsTour, opts: IcsOptions, stamp: string): string[] {
  const url = opts.baseUrl ? `${opts.baseUrl.replace(/\/$/, "")}/tours/${t.id}` : null;
  const lines = ["BEGIN:VEVENT", `UID:tour-${t.id}@tourenbuch`, `DTSTAMP:${stamp}`];
  if (t.startedAt) {
    const end = new Date(t.startedAt.getTime() + (t.durationS && t.durationS > 0 ? t.durationS : DEFAULT_DURATION_S) * 1000);
    lines.push(`DTSTART:${icsUtc(t.startedAt)}`, `DTEND:${icsUtc(end)}`);
  } else {
    const last = t.endDate && t.endDate > t.date ? t.endDate : t.date;
    lines.push(`DTSTART;VALUE=DATE:${icsDate(t.date)}`, `DTEND;VALUE=DATE:${icsDate(addDays(last, 1))}`);
  }
  lines.push(`SUMMARY:${icsEscape(t.title)}`);
  const desc = description(t, url);
  if (desc) lines.push(`DESCRIPTION:${icsEscape(desc)}`);
  if (t.start) lines.push(`GEO:${t.start[1].toFixed(6)};${t.start[0].toFixed(6)}`);
  if (url) lines.push(`URL:${url}`);
  lines.push("STATUS:TENTATIVE", "TRANSP:TRANSPARENT", "END:VEVENT");
  return lines;
}

/** Vollstaendiger Kalender (CRLF-getrennt, mit abschliessendem CRLF). */
export function buildIcs(tours: readonly IcsTour[], opts: IcsOptions = {}): string {
  const stamp = icsUtc(opts.now ?? new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tourenbuch//Geplante Touren//DE",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(opts.calendarName ?? "Tourenbuch")}`,
    "X-WR-TIMEZONE:Europe/Berlin",
    ...tours.flatMap((t) => eventLines(t, opts, stamp)),
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
