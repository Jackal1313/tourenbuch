/**
 * hikr.org: Tourenberichte unter `/tour/post<id>.html` (auch `/de/tour/...`, `m.hikr.org`).
 * Stand der Analyse: hikr.org (Cloudflare) stellt automatischen Abrufen eine Pruefseite ("Just a moment")
 * entgegen. Diese Sperre wird nicht umgangen: der Importer meldet `blocked_by_site` (Hinweis: GPX von Hand
 * herunterladen und hochladen). Ist die Seite einmal ohne Pruefung erreichbar, werden Titel, Bild und
 * Beschreibung (OpenGraph/JSON-LD) sowie ein oeffentlich verlinktes GPX uebernommen. Die hikr-spezifische
 * HTML-Struktur konnte nicht geprueft werden (nie ausgeliefert) und wird deshalb nicht ausgewertet.
 */
import type { Importer } from "../types";
import { parseGenericTourPage } from "./site-fetch";

const HOST = /^(?:[a-z0-9-]+\.)?hikr\.org$/;

/** Tourseiten: /tour/post<id>.html (auch mit Sprachpraefix, m.hikr.org) */
export function isHikrTourUrl(url: URL): boolean {
  return HOST.test(url.hostname.toLowerCase()) && /^\/(?:[a-z]{2}\/)?tour\/post\d+\.html?$/i.test(url.pathname);
}

export const hikr: Importer = {
  id: "hikr",
  label: "hikr.org",
  canHandle: isHikrTourUrl,
  parse: (url, fetchFn) => parseGenericTourPage(fetchFn, url),
};
