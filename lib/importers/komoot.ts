/**
 * Komoot-Importer fuer oeffentliche Touren (`/tour/<id>`, auch `/de-de/tour/<id>` und Kurzlinks mit `?share_token=`).
 * Quelle ist die oeffentliche JSON-API (`api.komoot.de/v007/tours/<id>?_embedded=coordinates,timeline`);
 * faellt sie aus, wird der in die Seite eingebettete Zustand (`kmtBoot.setProps("...")`) gelesen.
 * Private Touren ohne `share_token` liefern 403 und werden als `unsupported` gemeldet.
 */
import type { ImportedTour, Importer, TourType } from "../types";
import type { TrackPoint } from "../gpx/types";
import { ImportError } from "./errors";
import { fetchPage } from "./fetch-page";
import { gpxFromPoints } from "./gpx-link";
import { mapDifficulty } from "./html";

const API = "https://api.komoot.de/v007";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Komoot-Sportart -> Tourtyp (lokal, weil `mapTourType` Freitext erwartet; "mountaineering" heisst bei Komoot Bergwandern). */
const SPORT_TYPES: Record<string, TourType> = {
  hike: "hike",
  nordicwalking: "hike",
  mountaineering: "mountain_hike",
  jogging: "trail_run",
  skitour: "ski_tour",
  snowshoe: "snowshoe",
  climbing: "climbing",
  touringbicycle: "bike",
  racebike: "bike",
  e_racebike: "bike",
  citybike: "bike",
  mtb: "bike",
  mtb_easy: "bike",
  mtb_advanced: "bike",
  e_mtb: "bike",
  e_mtb_easy: "bike",
  e_mtb_advanced: "bike",
  downhillbike: "bike",
  unicycle: "bike",
};

const PEAK_CATEGORIES = new Set(["summit", "peak", "mountain_peak"]);
const HUT_CATEGORIES = new Set(["hut", "alpine_hut"]);

export function parseKomootUrl(url: URL): { id: string; token?: string } | undefined {
  const host = url.hostname.toLowerCase();
  if (!/(^|\.)komoot\.(com|de)$/.test(host)) return undefined;
  const m = /^\/(?:[a-z]{2}-[a-z]{2}\/)?tour\/(\d+)\/?$/i.exec(url.pathname);
  if (!m) return undefined;
  return { id: m[1]!, token: url.searchParams.get("share_token") || undefined };
}

const sizedImage = (src: unknown): string | undefined => {
  const s = str(src);
  if (!s) return undefined;
  return s.replace("{width}", "1024").replace("{height}", "768").replace("{crop}", "false");
};

/** Beschreibung: Text der Aktivitaet, sonst der erste Kommentar des Tour-Erstellers. */
function describe(activity: Json | undefined, comments: unknown[], creator: string | undefined): string | undefined {
  const own = str(activity?.text);
  if (own) return own;
  for (const c of comments) {
    const o = obj(c);
    const by = str(obj(obj(o?._embedded)?.creator)?.username);
    const text = str(o?.text);
    if (text && creator && by === creator) return text;
  }
  return undefined;
}

function creatorOf(activity: Json | undefined): string | undefined {
  return /\/users\/([^/]+)\//.exec(str(obj(obj(activity?._links)?.creator)?.href) ?? "")?.[1];
}

export function tourFromKomoot(tourJson: Json, parts: { text?: string; image?: string }, sourceUrl: string): ImportedTour {
  const title = str(tourJson.name);
  if (!title) throw new ImportError("parse_failed", "Komoot: Die Tour hat keinen Titel.");
  const out: ImportedTour = { title, sourceUrl };
  const sport = str(tourJson.sport);
  const type = sport ? SPORT_TYPES[sport] : undefined;
  if (type) out.type = type;
  const dist = num(tourJson.distance);
  if (dist && dist > 0) out.distanceM = Math.round(dist);
  const up = num(tourJson.elevation_up);
  if (up !== undefined) out.ascentM = Math.round(up);
  const down = num(tourJson.elevation_down);
  if (down !== undefined) out.descentM = Math.round(down);
  const dur = num(tourJson.duration);
  if (dur && dur > 0) out.durationS = Math.round(dur);
  // Bei geplanten Touren ist `date` nur das Anlegedatum.
  if (tourJson.type === "tour_recorded") {
    const d = /^\d{4}-\d{2}-\d{2}/.exec(str(tourJson.date) ?? "")?.[0];
    if (d) out.date = d;
  }
  const sp = obj(tourJson.start_point);
  if (sp && num(sp.lat) !== undefined && num(sp.lng) !== undefined) out.startPoint = { lat: sp.lat as number, lon: sp.lng as number };
  if (parts.text) out.description = parts.text;
  if (parts.image) out.imageUrl = parts.image;

  const embedded = obj(tourJson._embedded);
  const points: TrackPoint[] = arr(obj(embedded?.coordinates)?.items).flatMap((p) => {
    const o = obj(p);
    const lat = num(o?.lat);
    const lon = num(o?.lng);
    if (lat === undefined || lon === undefined) return [];
    const ele = num(o?.alt);
    return [ele === undefined ? { lat, lon } : { lat, lon, ele }];
  });
  if (points.length >= 2) {
    out.gpx = gpxFromPoints(points, title);
    const eles = points.map((p) => p.ele).filter((e): e is number => e !== undefined);
    if (eles.length) out.maxAltM = Math.round(Math.max(...eles));
  }

  // Hervorhebungen der Tour: Gipfel und Huetten
  const peaks: { name: string }[] = [];
  const huts: { name: string }[] = [];
  for (const item of arr(obj(obj(embedded?.timeline)?._embedded)?.items)) {
    const ref = obj(obj(obj(item)?._embedded)?.reference);
    const name = str(ref?.name);
    const cat = str(ref?.category);
    if (!name || !cat) continue;
    if (PEAK_CATEGORIES.has(cat)) peaks.push({ name });
    else if (HUT_CATEGORIES.has(cat)) huts.push({ name });
  }
  if (peaks.length) out.peaks = peaks;
  if (huts.length) out.huts = huts;

  // Schwierigkeit: SAC aus Beschreibung, sonst nur grob aus Komoots Stufe (easy/moderate/difficult) bei Wandertouren
  let diff = parts.text ? mapDifficulty(parts.text, { words: false }) : [];
  if (!diff.length && (out.type === "hike" || out.type === "mountain_hike")) {
    const grade = str(obj(tourJson.difficulty)?.grade);
    if (grade) diff = mapDifficulty(grade);
  }
  if (diff.length) out.difficulty = diff;
  return out;
}

/** Zustand aus `kmtBoot.setProps("<json-string>")` der Tour-Seite. */
function propsFromHtml(html: string): Json | undefined {
  const i = html.indexOf("kmtBoot.setProps(");
  if (i < 0) return undefined;
  const s = html.indexOf('"', i);
  if (s < 0) return undefined;
  let j = s + 1;
  while (j < html.length && (html[j] !== '"' || html[j - 1] === "\\")) j++;
  try {
    return obj(JSON.parse(JSON.parse(html.slice(s, j + 1)) as string));
  } catch {
    return undefined;
  }
}

async function getJson(fetchFn: typeof fetch, url: string): Promise<{ status: number; json?: Json }> {
  let res: Response;
  try {
    res = await fetchFn(url, { headers: { accept: "application/json" } });
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError("unreachable", "Komoot ist nicht erreichbar.", { cause: e });
  }
  if (!res.ok) return { status: res.status };
  try {
    return { status: res.status, json: obj(JSON.parse(await res.text())) };
  } catch {
    return { status: 502 };
  }
}

export const komoot: Importer = {
  id: "komoot",
  label: "Komoot",
  canHandle: (url) => parseKomootUrl(url) !== undefined,
  async parse(url, fetchFn) {
    const ref = parseKomootUrl(url);
    if (!ref) throw new ImportError("unsupported", "Das ist kein Komoot-Tourlink.");
    const tokenQ = ref.token ? `&share_token=${encodeURIComponent(ref.token)}` : "";
    const res = await getJson(fetchFn, `${API}/tours/${ref.id}?_embedded=coordinates,timeline${tokenQ}`);
    if (res.status === 401 || res.status === 403) {
      throw new ImportError(
        "unsupported",
        ref.token
          ? "Komoot verweigert den Zugriff auf diese Tour; der Freigabe-Link ist vermutlich abgelaufen."
          : "Diese Komoot-Tour ist privat. Importiert werden nur öffentliche Touren oder Links mit Freigabe-Code (share_token).",
      );
    }
    if (res.status === 404 || res.status === 410) throw new ImportError("http_error", "Die Komoot-Tour wurde nicht gefunden (404).");

    let tourJson = res.json;
    let text: string | undefined;
    let image: string | undefined;
    if (tourJson) {
      // Beschreibung/Bild stehen an der Aktivitaet; optional, Fehler werden ignoriert.
      const act = await getJson(fetchFn, `${API}/activities/${ref.id}`).catch(() => ({ status: 0 }) as { status: number; json?: Json });
      const activity = act.json;
      image = sizedImage(obj(arr(activity?.images)[0])?.src);
      text = str(activity?.text);
      if (!text) {
        const cm = await getJson(fetchFn, `${API}/activities/${ref.id}/comments/?direction=ASC`).catch(() => ({ status: 0 }) as { status: number; json?: Json });
        text = describe(activity, arr(obj(cm.json?._embedded)?.items), creatorOf(activity));
      }
    } else {
      // Rueckfall: Zustand aus der Tour-Seite
      const page = await fetchPage(fetchFn, url);
      const props = propsFromHtml(page.text());
      const t = obj(obj(obj(props?.page)?._embedded)?.tour);
      if (!t) throw new ImportError("parse_failed", "Komoot: Die Tourdaten konnten nicht gelesen werden.");
      tourJson = t;
      const root = obj(obj(t._embedded)?.root_activity);
      image = sizedImage(obj(arr(root?.images)[0])?.src);
      const rootEmb = obj(root?._embedded);
      text = describe(root, arr(obj(obj(rootEmb?.comments)?._embedded)?.items), str(obj(rootEmb?.creator)?.username));
    }
    return tourFromKomoot(tourJson, { text, image }, url.href);
  },
};
