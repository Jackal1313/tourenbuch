/**
 * Importierte Gipfelnamen mit dem OSM-Gipfelkatalog (`lib/peaks.ts`) abgleichen.
 * Nur serverseitig. Treffer nur bei (nahezu) gleichem Namen; sonst bleibt der Name als Freitext.
 */
import "server-only";
import { fold } from "../osm-geo";
import { searchPeaks } from "../peaks";
import type { ImportedTour } from "../types";

export interface MatchedPeak {
  name: string;
  osmId: number | null;
  ele: number | null;
  route?: string;
}

/** "Hoher Dachstein (2.995 m)" -> "Hoher Dachstein"; "Gipfel: X" -> "X". */
function baseName(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b\d[\d.,]*\s*m\b/gi, " ")
    .replace(/^(gipfel|berg)\s*[:\-]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchPeaks(peaks: ImportedTour["peaks"]): MatchedPeak[] {
  const out: MatchedPeak[] = [];
  for (const p of peaks ?? []) {
    const name = baseName(p.name) || p.name.trim();
    const key = fold(name);
    const hit = key ? searchPeaks(name, 15).find((c) => fold(c.name) === key || (c.nameDe && fold(c.nameDe) === key)) : undefined;
    const matched: MatchedPeak = hit
      ? { name: hit.nameDe ?? hit.name, osmId: hit.id, ele: hit.ele }
      : { name, osmId: null, ele: null };
    if (p.route) matched.route = p.route;
    if (!out.some((o) => (o.osmId && o.osmId === matched.osmId) || fold(o.name) === fold(matched.name))) out.push(matched);
  }
  return out;
}
