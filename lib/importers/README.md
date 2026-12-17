# URL-Importer

Ablauf: `POST /api/import/url { url }` -> `importFromUrl()` -> passender `Importer` (Registry `index.ts`) -> `ImportedTour` -> Vorschau + vorausgefülltes Tourformular (`components/tours/url-import.tsx`). Es wird nichts direkt gespeichert. Gespeichert wird mit `source = 'url'` und `source_url`; ein GPX aus dem Import läuft durch denselben Weg wie ein Datei-Upload (`/api/tours/parse-track`, `processTrackFile`: Track, Profil, Gipfel-/Hüttenvorschläge, Blob-Speicher).

Gipfel (`peaks: [{ name, route? }]`) werden serverseitig gegen den OSM-Katalog abgeglichen (`match-peaks.ts`, nur bei gleichem Namen), die Route landet als Aufstiegsroute.

## Neuen Importer anlegen

Du fasst nur diese Dateien an: `lib/importers/<site>.ts`, `tests/fixtures/importers/<site>/…`, `tests/unit/importers/<site>.test.ts` und in `index.ts` Import-Zeile und Eintrag in `IMPORTERS` (alphabetisch). Neue Seiten, die Bots sperren: `fetchSitePage` aus `site-fetch.ts` statt `fetchPage` nutzen.

```ts
import type { Importer } from "../types";
import { fetchPage } from "./fetch-page";
import { loadHtml, getJsonLd, parseDuration /* … */ } from "./html";

export const komoot: Importer = {
  id: "komoot",            // = Dateiname
  label: "Komoot",         // Anzeige: "Erkannt: Komoot"
  canHandle: (url) => /(^|\.)komoot\.(com|de)$/.test(url.hostname) && /\/tour\/\d+/.test(url.pathname),
  async parse(url, fetchFn) {
    const page = await fetchPage(fetchFn, url);   // wirft ImportError mit deutscher Meldung bei 404/403/…
    const doc = loadHtml(page.text());
    // … Felder lesen …
    return { title, sourceUrl: url.href, /* distanceM, ascentM, … */ };
  },
};
```

- Nie `fetch` direkt, immer die übergebene `fetchFn` (echt: SSRF-geschützt, Tests: `fakeFetch`).
- Fehler als `throw new ImportError(code, "Deutsche Meldung")` (`errors.ts`; Codes `invalid_url | blocked | blocked_by_site | unreachable | http_error | too_large | unsupported | parse_failed`). Bei `parse_failed`/`unsupported` fällt `importFromUrl` automatisch auf OpenGraph zurück (mit Warnung).
- Einheiten in `ImportedTour`: Meter, Sekunden, ISO-Datum `YYYY-MM-DD`; `sourceUrl` = `url.href` (wird für die Duplikatwarnung verglichen). Ungültige Grade/Zahlen entfernt `sanitizeImportedTour` ohnehin.
- Nur Felder setzen, die sicher erkannt wurden; lieber weglassen als raten.
- GPX: `ImportedTour.gpx` als GPX-Text. Helfer in `gpx-link.ts`.
- `canHandle` so eng wie möglich (Tour-Seiten), allgemeine Seiten übernimmt `opengraph`.

## Unterstützte Seiten (Stand 16.12.2026)

| Importer | Erkennt | Liefert | Stand |
|---|---|---|---|
| `komoot` | `/tour/<id>` (auch `/de-de/`, `share_token`) | alles inkl. Track | fertig |
| `bergtour-online`, `hoehenrausch`, `tourentipp` | Tourseiten | Kennzahlen, Gipfel, Hütten, GPX | fertig |
| `bergfex` | `bergfex.<tld>/sommer\|winter/<region>/touren/<kategorie>/<id>,<slug>/` (`.at/.de/.com/.ch/.it`, `m.`) | Titel, Beschreibung, Distanz, Höhenmeter, Dauer, höchster Punkt, Gipfel/Hütten des Wegverlaufs, Typ, Bild; Hinweise (bergfex-Stufe, Technik/Kondition, Region) in den Notizen | fertig; **kein GPX** (Download nur mit Konto), keine Startposition; **bergfex blockt automatische Abrufe vom Heim-Runner (`http_error`, 17.12. 2/2 Laeufen) - nicht umgehen, deshalb nicht im Canary (`tests/canary/urls.json`)**; Import kann auch in der App scheitern |
| `bergsteigen` | `bergsteigen.com/touren/<kategorie>/<slug>/` (nicht `/touren/pdf/`) | Titel, Charakter, Schwierigkeit (SAC alpin/Ski/UIAA/Klettersteig), Berg + Höhe, Aufstieg, Dauer, Startpunkt (JSON-LD), Hütte, Notizen (Region, Ausgangspunkt, Route, Abstieg, Ausrüstung), Bild, **GPX** (öffentlicher Link) | fertig; keine Distanz auf der Seite |
| `hikr` | `hikr.org/tour/post<id>.html` (+ Sprachpräfix, `m.`) | bei Sperre nichts | **blockiert** (Cloudflare-Prüfseite) -> `blocked_by_site` |
| `alpenvereinaktiv` | `/<sprache>/tour/<slug>/<id>/` | bei Sperre nichts | **blockiert** (nginx 403, schon `robots.txt`) -> `blocked_by_site` |
| `outdooractive` | `/<sprache>/route/.../<id>/`, `/r/<id>`, `oa.mg/...` | bei Sperre nichts | **blockiert** (nginx 403) -> `blocked_by_site` |

**Blockierende Seiten:** Antwortet eine Seite mit 401/403/429, einer Cloudflare-/Captcha-Prüfseite (`site-fetch.ts`: `fetchSitePage`), wird die Sperre nicht umgangen (keine Browser-Tarnung, keine Proxys, kein Captcha). Der Importer wirft `ImportError("blocked_by_site", "Seite blockiert automatische Abrufe: GPX herunterladen und hochladen")`; es gibt keinen OpenGraph-Rückfall. Ist die Seite einmal ohne Sperre erreichbar, liest `parseGenericTourPage` Titel, Bild, Beschreibung, Kennzahlen (OpenGraph/JSON-LD) und einen öffentlich verlinkten GPX. Die seitenspezifische HTML-Struktur von hikr/alpenvereinaktiv/Outdooractive ist nicht ausgewertet, weil sie nie ausgeliefert wurde (nicht raten).

**Offizielle Wege (alpenvereinaktiv/Outdooractive):** Die Outdooractive-Daten-API (`developers.outdooractive.com`, Daten + `download.tour.gpx`) braucht Projekt- und API-Schlüssel samt Vertrag/Nutzungsbedingungen (alpenvereinaktiv läuft auf derselben Plattform); eine oEmbed-Schnittstelle ist nicht dokumentiert. Beides ist nicht eingebaut. Ohne Vertrag bleibt: GPX auf der Seite herunterladen und in „Datei hochladen“ nutzen.

## Helfer

`html.ts` (alle liefern `null`/`undefined`/`[]`, wenn nichts erkannt wird):

| Funktion | Ergebnis |
|---|---|
| `loadHtml(html)` -> `Doc` (cheerio) | |
| `getJsonLd(doc)` | alle `ld+json`-Knoten flach (`@graph`, Arrays; kaputtes JSON übersprungen) |
| `findJsonLd(nodes, ...types)` | erster Knoten mit `@type` |
| `getMeta(doc, name\|property)` | Inhalt oder `undefined` |
| `getOpenGraph(doc)` | `{ title, description, image, url, siteName, type }` mit Rückfall auf `<title>`/`description` |
| `parseGermanNumber("1.234,5")` | `1234.5` (Punkt + genau 3 Ziffern = Tausender) |
| `parseDistanceKm("12,3 km")` | **Meter** (`12300`); `"850 m"` -> 850; ohne Einheit km |
| `parseAltitude("1.234 Hm")` | Meter (`1234`) |
| `parseDuration(...)` | **Sekunden** aus `5:30 h`, `5 Std. 30 Min.`, `PT5H30M`, `5,5 h`, `45 Min.`; nackte Zahl -> `null` |
| `parseGermanDate(...)` | ISO aus `12. Juli 2024`, `12.07.2024`, `12.7.24`, ISO |
| `mapDifficulty(text, { words?, wordScale? })` | `DifficultyRating[]`, siehe unten |
| `mapTourType(text)` | `TourType \| undefined` |
| `absoluteUrl(base, href)` | absolute http(s)-URL oder `undefined` |

`mapDifficulty` erkennt: SAC `T1–T6` (`T3-T4` -> höchster), `WT1–6`, Klettersteig `A–F` und `C/D` (nur mit „Klettersteig/KS“ im Text), Hochtour/Ski `L WS ZS S SS AS EX ±` (`L`/`S` nur mit Etikett wie „Hochtour: L“; mit „Ski“ im Text -> `sac_ski`), `WI1–7`, `M1–12`, UIAA `I–XII ±` (nur mit „UIAA“/„Klettern“/„Schlüsselstelle“ davor), Französisch `5a–9c`. Wörter nur, wenn nichts anderes gefunden: leicht/einfach -> `T1`, mittel -> `T2`, schwer/schwierig/anspruchsvoll -> `T4` (`{ words: false }` schaltet das ab). Ergebnis: höchstens ein Eintrag je Skala.

`fetch-page.ts`: `fetchPage(fetchFn, url, init?)` -> `{ url, status, contentType, text(), arrayBuffer(), json() }`, wirft `ImportError` bei 4xx/5xx/Netzfehler; erkennt den Zeichensatz.

`gpx-link.ts`: `fetchGpx(fetchFn, url)` (GPX/gzip laden, prüft Inhalt), `tryFetchGpx` (ohne Exception), `findGpxLinks(doc, base)`, `gpxFromPoints(points, name?)` (aus Koordinaten/JSON-API), `looksLikeGpx(text)`.

`http.ts` (nur Server): `safeFetch` / `safeFetchFn` — http/https, SSRF-Sperre nach DNS-Auflösung (Loopback, privat, Link-Local, Metadaten, IPv6-Varianten), max. 5 Weiterleitungen (jede neu geprüft), 10 s, 5 MB, Browser-User-Agent, `Accept-Language: de`. Im Importer nicht direkt aufrufen.

## Tests und Fixtures

- Fixtures sind echte, gespeicherte Seiten (unnötige Skripte/Styles gekürzt, JSON-LD/Daten-Skripte behalten) unter `tests/fixtures/importers/<id>/`. Pro Importer mindestens eine Tour-Seite, wenn sinnvoll eine zweite Variante (z. B. mit/ohne GPX, Mehrtagestour) und ein Fehlerfall.
- Test `tests/unit/importers/<id>.test.ts`: `fakeFetch` aus `./fake-fetch` liefert die Fixtures nach URL; unbekannte URLs -> 404.

```ts
import { fakeFetch } from "./fake-fetch";
const url = "https://www.komoot.com/tour/123456";
const fetchFn = fakeFetch({
  [url]: "komoot/tour-123456.html",                                   // Pfad unter tests/fixtures/importers/
  "https://api.example.com/gpx": { file: "komoot/123456.gpx" },       // oder { body, status, contentType, headers }
});
it("liest Titel und Kennzahlen", async () => {
  const tour = await komoot.parse(new URL(url), fetchFn);
  expect(tour).toMatchObject({ title: "…", distanceM: 12_300, ascentM: 850 });
  expect(fetchFn.calls).toContain(url);
});
```
- Prüfe außerdem `canHandle` (positive und negative URLs).
- Keine Netzzugriffe in Tests. Fixtures nur mit echten, öffentlichen Seiten erzeugen (zum Erstellen darf `curl` benutzt werden).

## Parser-Ueberwachung (Canary)

Seiten aendern ihr HTML ohne Vorwarnung. Der Workflow `.github/workflows/parser-health.yml` ruft deshalb taeglich (04:23 UTC, plus manuell per `workflow_dispatch`) je Parser 1-2 echte Beispiel-URLs aus `tests/canary/urls.json` ueber `importFromUrl` ab (`npm run parser:canary`, Skript `scripts/parser-canary.ts`, Logik `canary.ts`). Er laeuft nur auf dem Self-hosted-Runner (Heim-IP, bewusst kein GitHub-hosted Fallback) und braucht weder Secrets noch Datenbank. Geprueft werden Titel (Teilstring), die gelisteten Zahlenfelder (`distanceM`, `ascentM`, ... muessen > 0 sein) und, falls `gpx: true`, ein geliefertes GPX. Ein Rueckfall auf OpenGraph zaehlt als Fehler des Parsers. Jede Abweichung ergibt Exit-Code 1, damit eine fehlgeschlagene Actions-Ausfuehrung und die normale GitHub-Fehlermail; die Tabelle steht im Log und als Markdown in der Step-Summary.

**URL ergaenzen** (`tests/canary/urls.json`, Feld `entries`): stabile, oeffentliche Tourseite waehlen, die ohne Anmeldung laeuft.

```json
{ "parser": "komoot", "url": "https://www.komoot.com/tour/3065006692",
  "expect": { "title": "Wimbachklamm", "numbers": ["distanceM", "ascentM"], "gpx": true } }
```

`parser` = Importer-ID, `title` = Teilstring ohne Gross-/Kleinschreibung, `numbers` nur Felder, die die Seite sicher liefert, `gpx: false` = nicht geprueft. Lokal pruefen: `npm run parser:canary`.

**Bei Ausfall:** (1) Lauf oeffnen, in der Tabelle sehen, welches Feld fehlt oder ob auf OpenGraph zurueckgefallen wurde. (2) Seite im Browser pruefen: ist die URL noch da (404 -> URL in `urls.json` ersetzen)? Blockt die Seite Bots (403/429 -> nicht umgehen, abwarten oder Seite im Tourenbuch als eingeschraenkt vermerken)? (3) Sonst hat sich das HTML geaendert: aktuelle Seite als neue Fixture unter `tests/fixtures/importers/<id>/` speichern, Parser in `<id>.ts` anpassen, Unit-Test erweitern, dann Workflow per `workflow_dispatch` neu starten. Netzfehler und Zeitueberschreitungen werden einmal automatisch wiederholt; bleibt es dabei, ist meist der Runner/die Leitung schuld.
