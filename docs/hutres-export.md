# Hutres-Export für den Hüttenkatalog

`npm run data:huts` (`scripts/build-huts.ts`) baut `data/huts.json.gz` aus

1. dem **Hutres-Export** (JSON-Datei, siehe unten) und
2. den OSM-Hütten (`data/huts-osm.json.gz`, erzeugt von `scripts/build-osm-data.py`).

Ohne Export entsteht ein Katalog nur aus OSM (das Skript läuft trotzdem; Buchungswege, Kategorien,
Vereine und Gebirge aus Hutres fehlen dann). Das ist der eingecheckte Stand.

```
npm run data:huts                                          # nur OSM
npm run data:huts -- --export pfad/hutres-export.json      # mit Hutres
HUTRES_EXPORT=pfad/hutres-export.json npm run data:huts    # dasselbe per Umgebungsvariable
```

Weitere Optionen: `--out <Datei>` (Standard `data/huts.json.gz`), `--osm <Datei>`, `--warden`
(Hüttenwirt-Namen übernehmen; Standard: weglassen, da personenbezogen).

Exportdateien enthalten Kontaktdaten Dritter und gehören nicht ins Repo (`.gitignore`: `data/hutres-export*.json`).

## Erzeugen aus der lokalen Hutres-Datenbank

Liegt die SQLite-Datenbank des Hutres-Projekts lokal vor (`data/huts.db`), erzeugt

```
python scripts/export-hutres-sqlite.py <pfad/zu/huts.db> data/hutres-export.json [--hutinfos <pfad/zu/data/hutinfos>] [--with-warden]
```

den Export. Die Datenbank wird nur lesend geöffnet; gelesen werden ausschließlich `v_all_huts`, `caa_huts`
und `regions`, keine Nutzerdaten, keine Zugangsdaten. `--hutinfos` ergänzt Telefonnummern der
hut-reservation.org-Hütten aus den heruntergeladenen `hutinfo_<id>.json`.

Alternativ (siehe PLAN.md) kann später eine Export-View `v_hut_export` im Hutres-Repo dieselben Felder liefern.

## Format

Ein Objekt `{ "huts": [ ... ] }` (oder direkt ein Array). Optional `format`/`version`/`generatedAt` zur Doku.
Je Hütte (Pflicht: `id`, `source`, `name`):

| Feld | Typ | Bedeutung |
|---|---|---|
| `id` | Zahl | Vereinheitlichte ID wie in `v_all_huts`: hut-reservation `id`, Hütten-Holiday `id + 10000`, CAA `id + 20000`. Wird zu `hutres:<id>`; muss stabil bleiben. |
| `source` | Text | `hut-reservation`, `huetten-holiday` oder `caa` |
| `name` | Text | Hüttenname |
| `country` | Text | Ländercode (AT, CH, DE, IT, FR, SI ...) |
| `lat`, `lon` | Zahl | Koordinaten WGS84. Alternativ `coordinates` als Text (`"46.3036, 7.4617"`, auch `"46.9/8.69"`). Ohne Koordinaten wird die Hütte übersprungen (außer CAA mit `linkedHutId`, deren Daten dann in die verknüpfte Hütte fließen). |
| `ele` | Zahl | Höhe in m |
| `beds` | Zahl | Betten |
| `club` | Text | Verein/Sektion (CAA `verein_name`) |
| `mountainRange` | Text | Gebirge: `regionName`, sonst CAA `gruppe` |
| `category` | Text | CAA-Kategorie (`Kategorie I`, `Biwak`, `sonstige` ...) |
| `selfCatering` | Boolean | Optional, überschreibt die Ableitung aus `category` |
| `tenantCode` | Text | hut-reservation.org-Mandant (z. B. `SAC`) |
| `slug` | Text | Hütten-Holiday-Slug (Deep Link `huetten-holiday.com/huts/<slug>`) |
| `emailInquiry` | Boolean | Hütten-Holiday: nur E-Mail-Anfrage |
| `email`, `phone`, `website` | Text | Kontakt |
| `warden` | Text | Hüttenwirt (wird nur mit `--warden` übernommen) |
| `linkedHutId` | Zahl | Nur CAA: ID der hut-reservation-Hütte (`caa_huts.ohrsHutId`); der CAA-Eintrag wird in diese Hütte gemischt statt eigene Hütte zu sein |

Die Spaltennamen aus `v_all_huts`/`caa_huts` (`hutName`, `altitude`, `totalBedsInfo`, `regionName`, `kategorie`, `gruppe`,
`verein_name`, `hutWebsite`, `homepage`, `telefon`, `hutSlug`, `lng`, `ohrsHutId`, `huettenwirtName`) werden ebenfalls verstanden.

## Zusammenführung (`lib/huts-merge.ts`)

- **Selbstversorger** (`selfCatering`): aus der CAA-Kategorie: Biwak/Selbstversorger/unbewirtschaftet = ja;
  Kategorie I–III, Jugendherberge, Gasthaus = nein; sonst unbekannt. hut-reservation- und Hütten-Holiday-Hütten
  (online buchbar, bewirtschaftet) = nein, sofern kein CAA-Eintrag etwas anderes sagt. OSM: `self_catering=yes/no`,
  `tourism=wilderness_hut` = ja.
- **Buchungsweg**: hut-reservation (`tenantCode`) -> hut-reservation.org; Hütten-Holiday -> Hütten-Holiday bzw.
  E-Mail-Anfrage bei `emailInquiry`; alles andere -> direkt bei der Hütte.
- **CAA zu hut-reservation/Hütten-Holiday**: per `linkedHutId` oder gleicher Name im Umkreis von 300 m;
  der CAA-Eintrag füllt Lücken (Kontakt, Kategorie, Verein, Gebirge), restliche CAA-Hütten bleiben eigene Einträge.
- **OSM-Dubletten**: eine OSM-Hütte entfällt, wenn eine Hutres-Hütte mit ähnlichem Namen höchstens 300 m entfernt ist
  (ähnlich = gleicher Kernname ohne „Hütte/Haus/Rifugio ...“, Teilstring ab 4 Zeichen, kleine Schreibabweichung,
  zweisprachige Namen aufgeteilt), außerdem bei höchstens 25 m Abstand unabhängig vom Namen und bei namenlosen
  Einträgen („Biwak“, „Notraum“) bis 60 m.
- **Gebirge für OSM-only-Hütten**: von der nächsten Hutres-Hütte mit Gebirge (bis 60 km). Danach per Korrektur
  (`hut_overrides`, Feld `range`) änderbar.
- Korrekturen und Notizen liegen in der Datenbank (`hut_overrides`, je Nutzer, nur für diesen sichtbar) und hängen an `hutres:<id>`/`osm:<id>`,
  überleben also jeden Neuaufbau, solange die IDs stabil bleiben.

## Deep Links

- hut-reservation.org: `https://www.hut-reservation.org/reservation/book-hut/<id>/wizard` (die Hutres-ID der Hütte
  ist die hut-reservation-ID); `tenantCode` wird als Mandant angezeigt.
- Hütten-Holiday: `https://www.huetten-holiday.com/huts/<slug>`.
- Eigene Hutres-Instanz: Umgebungsvariable `HUTRES_BASE_URL` (optional); dann erscheint „In Hutres öffnen“.
