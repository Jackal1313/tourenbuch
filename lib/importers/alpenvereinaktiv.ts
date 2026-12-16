/**
 * alpenvereinaktiv.com (Outdooractive-Plattform des Alpenvereins): Touren unter `/<sprache>/tour/<slug>/<id>/`.
 * Stand der Analyse: der Server weist automatische Abrufe mit HTTP 403 ab (schon `robots.txt`). Das wird nicht
 * umgangen: der Importer meldet `blocked_by_site` (Hinweis: GPX von Hand herunterladen und hochladen).
 * Die offizielle Outdooractive-Daten-API braucht Projekt- und API-Schluessel samt Vertrag und wird nicht genutzt.
 * Ist die Seite einmal ohne Sperre erreichbar, werden OpenGraph/JSON-LD und ein oeffentlich verlinktes GPX uebernommen.
 */
import type { Importer } from "../types";
import { parseGenericTourPage } from "./site-fetch";

const HOST = /^(?:[a-z0-9-]+\.)?alpenvereinaktiv\.com$/;

/** Tourseiten: /<sprache>/tour/<slug>/<id>/ */
export function isAlpenvereinaktivTourUrl(url: URL): boolean {
  return HOST.test(url.hostname.toLowerCase()) && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?tour\/[^/]+\/\d+\/?$/i.test(url.pathname);
}

export const alpenvereinaktiv: Importer = {
  id: "alpenvereinaktiv",
  label: "alpenvereinaktiv.com",
  canHandle: isAlpenvereinaktivTourUrl,
  parse: (url, fetchFn) => parseGenericTourPage(fetchFn, url),
};
