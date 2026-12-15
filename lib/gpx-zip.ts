/** Dateinamen und ZIP-Aufbau fuer den GPX-Sammelexport (rein, ohne DB). */
import { strToU8, zipSync } from "fflate";

/** ASCII-Slug: Umlaute ausgeschrieben, Rest bereinigt, hoechstens `max` Zeichen; nie leer. */
export function slugify(text: string, max = 60, fallback = "tour"): string {
  return (
    text
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/Ä/g, "Ae")
      .replace(/Ö/g, "Oe")
      .replace(/Ü/g, "Ue")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/g, "") || fallback
  );
}

/** `2026-07-01-grossglockner-stuedlgrat.gpx` (ohne Datum: `ohne-datum-...`). */
export function gpxFileName(date: string | null | undefined, title: string): string {
  const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "ohne-datum";
  return `${d}-${slugify(title)}.gpx`;
}

/** Macht Dateinamen eindeutig (`name.gpx`, `name-2.gpx`, ...), Reihenfolge bleibt erhalten. */
export function uniqueFileNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((n) => {
    const stem = n.replace(/\.gpx$/, "");
    let candidate = n;
    for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${stem}-${i}.gpx`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

export interface GpxZipEntry {
  date: string | null;
  title: string;
  gpx: string;
}

export function buildGpxZip(entries: readonly GpxZipEntry[]): { zip: Uint8Array; names: string[] } {
  const names = uniqueFileNames(entries.map((e) => gpxFileName(e.date, e.title)));
  const files: Record<string, Uint8Array> = {};
  entries.forEach((e, i) => {
    files[names[i]!] = strToU8(e.gpx);
  });
  return { zip: zipSync(files, { level: 6 }), names };
}
