/**
 * Abruf fuer Seiten, die Bots bekanntermassen abweisen koennen (hikr.org, alpenvereinaktiv.com,
 * outdooractive.com). Wird ein automatischer Abruf aktiv abgewiesen (HTTP 401/403/429, Cloudflare-
 * oder Captcha-Pruefseite), wird er NICHT umgangen, sondern als `blocked_by_site` gemeldet.
 * Ohne Sperre liefert `parseGenericTourPage` Titel, Bild, Beschreibung, Kennzahlen (OpenGraph/JSON-LD)
 * und - falls oeffentlich verlinkt - das GPX.
 */
import type { ImportedTour } from "../types";
import { BLOCKED_BY_SITE_MESSAGE, ImportError } from "./errors";
import { pageFromResponse, type Page } from "./fetch-page";
import { findGpxLinks, tryFetchGpx } from "./gpx-link";
import { loadHtml } from "./html";
import { parseOpenGraphDoc } from "./opengraph";

const blockedError = () => new ImportError("blocked_by_site", BLOCKED_BY_SITE_MESSAGE);

/** Titel typischer Pruefseiten (Cloudflare, Captcha, Zugriff verweigert). */
export function looksLikeChallenge(html: string): boolean {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "";
  if (/just a moment|attention required|access denied|zugriff verweigert|are you a robot|verifying you are human|captcha|nur einen moment/i.test(title)) return true;
  return html.length < 20_000 && /cf-chl|challenge-platform|captcha-delivery|g-recaptcha|h-captcha/i.test(html);
}

export async function fetchSitePage(fetchFn: typeof fetch, url: string | URL, init?: RequestInit): Promise<Page> {
  let res: Response;
  try {
    res = await fetchFn(url.toString(), init);
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError("unreachable", "Die Seite ist nicht erreichbar.", { cause: e });
  }
  if (res.status === 401 || res.status === 403 || res.status === 429) throw blockedError();
  if (res.status === 503 && (res.headers.get("cf-mitigated") || looksLikeChallenge(await res.clone().text().catch(() => "")))) throw blockedError();
  const page = await pageFromResponse(res, url);
  if (/html/i.test(page.contentType) && (res.headers.get("cf-mitigated") || looksLikeChallenge(page.text()))) throw blockedError();
  return page;
}

/** Allgemeine Auswertung einer oeffentlich erreichbaren Tourseite (OpenGraph/JSON-LD + GPX-Link). */
export async function parseGenericTourPage(fetchFn: typeof fetch, url: URL): Promise<ImportedTour> {
  const page = await fetchSitePage(fetchFn, url);
  const doc = loadHtml(page.text());
  const pageUrl = new URL(page.url);
  const tour = parseOpenGraphDoc(doc, pageUrl, url);
  for (const link of findGpxLinks(doc, pageUrl)) {
    const gpx = await tryFetchGpx(fetchFn, link);
    if (gpx) {
      tour.gpx = gpx;
      break;
    }
  }
  return tour;
}
