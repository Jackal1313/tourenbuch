/**
 * outdooractive.com: Routen unter `/<sprache>/route/<kategorie>/<region>/<slug>/<id>/`, Kurzlinks `/r/<id>` und `oa.mg/...`.
 * Stand der Analyse: der Server weist automatische Abrufe mit HTTP 403 ab. Das wird nicht umgangen: der Importer
 * meldet `blocked_by_site` (Hinweis: GPX von Hand herunterladen und hochladen). Die offizielle Daten-API
 * (developers.outdooractive.com) braucht Projekt- und API-Schluessel samt Vertrag und wird nicht genutzt; eine
 * oEmbed-Schnittstelle ist nicht dokumentiert. Ist die Seite einmal ohne Sperre erreichbar, werden OpenGraph/JSON-LD
 * und ein oeffentlich verlinktes GPX uebernommen.
 */
import type { Importer } from "../types";
import { parseGenericTourPage } from "./site-fetch";

const HOST = /^(?:(?:www|m)\.)?outdooractive\.com$|^oa\.mg$/;

/** Tourseiten: /<sprache>/route/<kategorie>/<region>/<slug>/<id>/, Kurzlink /r/<id>, oa.mg */
export function isOutdooractiveTourUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  if (!HOST.test(host)) return false;
  if (host === "oa.mg") return url.pathname.length > 1;
  return /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:route\/(?:[^/]+\/)*\d+|r\/\d+)\/?$/i.test(url.pathname);
}

export const outdooractive: Importer = {
  id: "outdooractive",
  label: "Outdooractive",
  canHandle: isOutdooractiveTourUrl,
  parse: (url, fetchFn) => parseGenericTourPage(fetchFn, url),
};
