# Plan: Tourenbuch – Bergtouren-App (PWA, invite-only, kostenlos, umzugsfähig)

## Context
App zum Tracken **gemachter** und **geplanter** Bergtouren. Max. 5 Nutzer, **nur auf Einladung**, Hosting jetzt kostenlos in der Cloud, **später Umzug auf den Homeserver möglich** (wenn Supabase Free zu klein wird).
Entscheidungen:
- Name **Tourenbuch**, Ordner `C:\vs\00private\tourenbuch`
- Web-App / PWA (Handy + PC)
- Touren privat, teilbar mit Gruppen; geplante Touren mit Teilnehmern
- Import: URL-Parser, GPX/FIT, manuell, **Strava-Sync inkl. Erstbefüllung, jede Tour muss der Nutzer bestätigen (Mehrfachauswahl)**
- Gipfel aus Geofabrik-Extrakt **Alpen**, kein Overpass
- Umsetzung mit **Subagents** (siehe unten)
- Architektur: **portabel + Postgres** (bewusst gewählt statt Supabase-komplett, SQLite oder direkt Homeserver; Mehraufwand ~10–15 %, dafür Umzug per Dump)

Supabase-Bestand: DB 266/500 MB (Retuvio) → Tourenbuch bekommt eigenes Projekt, Daten kompakt halten.

## Architektur: portabel von Anfang an
Supabase wird **nur als Postgres-Host** genutzt (+ S3-kompatibler Storage). Keine supabase-js-Abfragen, keine Supabase-Auth, keine Edge Functions, kein pg_cron. Umzug = `pg_dump`/`pg_restore` + Env-Variablen ändern.

| Teil | Jetzt (Cloud, gratis) | Später (Homeserver) |
|---|---|---|
| App | Next.js auf **Vercel Hobby** | Docker-Image (GHCR) als Portainer-Stack in CT 102, von außen per Cloudflare Tunnel (nur HTTP, DB bleibt intern) – über Skill `ship-to-nas` |
| DB | Supabase Postgres + PostGIS (Free) | `postgis/postgis` Container |
| Dateien | Supabase Storage über **S3-API** | MinIO oder Dateisystem-Adapter |
| Auth | **Auth.js** (E-Mail Magic Link, Drizzle-Adapter, Tabellen in eigener DB) | unverändert |
| Mail | Brevo SMTP (Free, 300/Tag) | unverändert |
| Jobs | **GitHub Actions Schedule** (alle 15 min) ruft `POST /api/jobs/run` mit Secret auf | Cron-Container oder weiter GitHub Actions |
| Keep-alive | im selben Job (verhindert Pausieren nach 7 Tagen) | entfällt |

Regeln für Portabilität:
- **Drizzle ORM** + `DATABASE_URL`; Migrationen mit `drizzle-kit` in `drizzle/`, nur Standard-Postgres + PostGIS
- **Berechtigungen im App-Code** (`lib/authz.ts`, eine Stelle): jede Abfrage über Repository-Funktionen mit `userId`; keine RLS-Abhängigkeit von `auth.uid()`. Datenzugriff nur serverseitig (`server-only`)
- Speicher über Interface `BlobStore` (`lib/storage/`): `s3.ts` (Supabase/MinIO), `fs.ts`
- `Dockerfile` (Next.js standalone) + `docker-compose.yml` (App + PostGIS + MinIO) von Anfang an im Repo → dient auch als lokale Entwicklungsumgebung
- Skript `scripts/migrate-to-homeserver.md` + `scripts/db-dump.ps1`: Dump, Restore, Blob-Kopie (`rclone`/`mc mirror`)

### Wiederverwenden
- `C:\vs\00private\gpx-track-viewer\src\gpx.ts`, `simplify.ts`, `stats.ts`, `importers.ts` → `lib/gpx/` (GPX/FIT, Vereinfachung, Hm/Distanz)
- `C:\vs\00private\camper-alps\scripts\pbf_extract.py` → Vorlage für `scripts/build-peaks.py`
- `C:\vs\00private\climbfinder\packages\api\src\build\label.ts` / `label-peaks.ts` → prüfen für Gipfel-Abgleich
- Homeserver-Konventionen: `C:\vs\00private\homeserver\stacks/` (eine Compose-Datei pro Stack), Doku in `docs/services/`

## Speicher sparen
- In DB nur **vereinfachter Track** (Douglas-Peucker ~10 m) als PostGIS-LineString, plus Höhenprofil vereinfacht → ca. 2–10 KB pro Tour
- Original-GPX gzip im Blob-Speicher; Fotos im Client auf ~1600 px WebP
- Gipfel nicht in DB, sondern als Datei

## Gipfeldaten
- `scripts/build-peaks.py` (pyosmium): Geofabrik **`europe/alps-latest.osm.pbf`** → `natural=peak|volcano` mit `name`, `ele`, `wikidata`
- Ausgabe `data/peaks.json.gz` im Repo; serverseitig beim Start laden, Index mit `kdbush` + `geokdbush`
- Nutzung: automatischer Gipfelvorschlag am Track (≤ 50 m, höchster Punkt bevorzugt), Autocomplete bei manueller Eingabe

## Invite-only
- Auth.js ohne Registrierung: Login nur für E-Mails mit gültiger Einladung oder bestehendem Konto (`signIn`-Callback prüft)
- `/admin/invites`: Admin lädt per E-Mail ein (Token, 7 Tage gültig), sieht offene Einladungen, kann widerrufen
- Erster Admin per Seed-Skript: `ADMIN_EMAIL=tim.modenbach@gmail.com` (nur in `.env.local` bzw. Vercel-Env, nicht im Repo; `.env.example` mit Platzhalter)

## Datenmodell (Drizzle)
- Auth.js-Tabellen: `users`, `accounts`, `sessions`, `verification_tokens`; dazu `users.is_admin`, `display_name`
- `invites` (email, token_hash, invited_by, expires_at, used_at)
- `groups`, `group_members`
- `tours`: owner_id, status (`planned`/`done`/`aborted`), title, date, type, difficulty_scale, difficulty_grade (siehe Schwierigkeitsskalen), distance_m, ascent_m, descent_m, duration_s, max_alt_m, track (geography), start_point, profile (jsonb, vereinfacht), gpx_key, source (`manual`/`gpx`/`url`/`strava`), source_url, external_id (unique je Quelle), notes, rating, visibility
- `tour_peaks` (tour_id, osm_id, name, ele, **route_id**, **route_text**, order)
- `routes` (peak_osm_id, peak_name, name z. B. „Stüdlgrat", description, default_scale/grade, created_by) – gemeinsamer Routenkatalog für Autocomplete, aus Eingaben aller Nutzer wachsend
- `tour_weather` (tour_id, source `auto`/`manual`, date, lat/lon, temp_min/max, temp_summit_time, precipitation_mm, snowfall_cm, wind_max_kmh, gusts_kmh, cloud_cover_pct, weather_code, freezing_level_m, note)
- `tour_shares`, `tour_participants`, `tour_photos`, `tour_checklist_items`, `wishlist`
- `strava_accounts` (user_id, athlete_id, tokens verschlüsselt, backfill_page, backfill_done)
- `strava_inbox` (user_id, activity_id, name, type, start_date, distance, elev_gain, moving_time, summary_polyline, state `pending`/`accepted`/`ignored`/`imported`, tour_id)
- `jobs` (type, payload, state, run_after, attempts) – allgemeine Queue

## Hüttenkatalog
**Quellen, zusammengeführt per Skript `scripts/build-huts.ts` → `data/huts.json.gz`** (einige tausend Hütten, wenige MB, nicht in DB):
1. **Hutres = Hauptquelle** (`v_all_huts` + `caa_huts` aus `C:\vs\00private\hüttenreservierung\scripts\createdb\schema_postgres.sql`). Drei Teilquellen mit vereinheitlichter ID (hut-reservation `id`, Hütten-Holiday `id+10000`, CAA `id+20000`). Übernommene Eigenschaften:
   - **Buchbar über**: hut-reservation.org (online, `tenantCode`), Hütten-Holiday (online bzw. nur E-Mail-Anfrage bei `emailInquiry`), sonst „direkt bei der Hütte" (Telefon/E-Mail/Website)
   - **Selbstversorger ja/nein**: aus CAA `kategorie` (Kategorie I/II/III, Selbstversorgerhütte, Biwak); für Hütten ohne CAA-Eintrag aus Zuordnung zum CAA-Datensatz (`ohrshutid` verknüpft CAA ↔ hut-reservation)
   - **Kontakt**: E-Mail, Telefon, Homepage, Hüttenwirt (CAA), Website (alle Quellen)
   - **Gebirge**: `regionName` bzw. CAA `gruppe` (Gebirgsgruppe)
   - Verein/Sektion, Höhe, Betten, Bild
2. **OSM-Alpen-Extrakt (Ergänzung)**: `tourism=alpine_hut|wilderness_hut` (Biwaks, Winterräume, kleine Hütten) – im gleichen Skript wie die Gipfel (`scripts/build-osm-data.py`). OSM-Hütte wird verworfen, wenn eine Hutres-Hütte mit ähnlichem Namen ≤ 300 m entfernt liegt; sonst als eigene Hütte ohne Buchungsdaten. Gebirge für OSM-only-Hütten: von nächstgelegener Hutres-Hütte übernommen, manuell änderbar. Vorlage: Hütten-Logik in `C:\vs\00private\climbfinder`
3. **Eigene Einträge** (Alm, Gasthaus, fehlende Hütte)

**Zugriff auf Hutres-Daten** (Hutres-API verlangt Login): Skript liest entweder
- eine JSON-Exportdatei (einmalig manuell erzeugt, sofort nutzbar), oder
- direkt die Hutres-DB über einen **eigenen Read-only-Postgres-Nutzer**, der nur eine Export-View `v_hut_export` lesen darf (kleine Änderung im Hutres-Repo, siehe unten)
- Aktualisierung: GitHub-Action wöchentlich oder manuell; Hütten-IDs bleiben stabil (Hutres nutzt Upsert auf stabile Schlüssel)
- Lokale Ergänzungen (Notizen, Korrekturen) hängen an der Hütten-ID, nie in der Katalogdatei → überleben jede Aktualisierung (`hut_overrides`: user_id, hut_ref, Feld, Wert; **persönlich**: nur für den Nutzer sichtbar, der sie setzt, kein globaler Effekt; eindeutig je user_id/hut_ref/Feld)

- **Eigene Einträge** (Alm, Gasthaus, fehlende Hütte): Tabelle `huts_custom` (name, lat/lon, ele, type `hut`/`alm`/`biwak`/`gasthaus`, created_by) – für alle Nutzer sichtbar
- **Besuche**: `hut_visits` (user_id, hut_ref `hutres:<id>`/`osm:<id>`/`custom:<id>`, date, nights (0 = Einkehr), **kind `overnight`/`stop`**, **season `summer`/`winter`** (aus Datum vorgeschlagen, änderbar), winterraum (bool), tour_id (optional), rating, **notes**; strikt privat, nur der Besitzer liest/ändert)
- Touren verknüpfen Hütten (Einkehr unterwegs oder Übernachtung bei Mehrtagestour) → Besuche entstehen beim Speichern der Tour automatisch als Vorschlag; Tour bekommt dafür `end_date`
- Hütten werden am Track automatisch vorgeschlagen (≤ 100 m), wie bei Gipfeln
- **UI**: `/huts` Katalog mit Karte und Liste; Filter besucht/unbesucht, Übernachtung/Einkehr, Sommer/Winter, Gebirge, Selbstversorger, buchbar über, Verein; Hütten-Detail mit Kontaktdaten (Telefon/E-Mail anklickbar), Buchungsweg-Button, eigenen Besuchen und Notizen (Besuche sind strikt privat, auch bei geteilten Touren; Kommentare für alle, private Notiz, Änderungsvorschläge an den Admin (Übernahme unter `/admin/suggestions` gilt für alle)); Statistik „Hüttenbuch": Anzahl Hütten, Nächte, Lieblingshütte
- CSV-Export auch für Hüttenbesuche

## Anbindung Hutres (`C:\vs\00private\hüttenreservierung`)
Befund: Hutres vereint hut-reservation.org, Hütten-Holiday und CAA (Club Arc Alpin) mit Kontakt, Kategorie, Gebirgsgruppe, dazu Verfügbarkeiten und Tour-Alerts. Die API (`/api/huts`, `/api/huts/<id>/availability`, `/api/tour-alerts`) ist hinter Login (Cookie). Hutres nutzt ebenfalls Supabase (vermutlich ein Großteil der 266 MB).

**Sinnvoll, aber lose gekoppelt** (keine gemeinsame DB im Betrieb, keine gemeinsamen Konten):
1. **Stammdaten** (Teil dieses Plans): Hütten-Katalog aus Hutres, siehe Hüttenkatalog
2. **Deep Link** (Teil dieses Plans): „In Hutres öffnen / Verfügbarkeit prüfen" bzw. direkt Buchungsseite (hut-reservation.org mit `tenantCode`, Hütten-Holiday mit Slug)
3. **Kleine Änderung im Hutres-Repo** (eigene Aufgabe, vor dem ersten DB-Sync): View `v_hut_export` (vereinheitlichte Hütten inkl. CAA-Kontakt/Kategorie/Gruppe) + Read-only-Rolle nur darauf
4. **Später, braucht weitere Änderung in Hutres** (Roadmap):
   - Service-Token für lesende Server-zu-Server-Aufrufe → freie Betten direkt in Tourenbuch anzeigen (geplante Tour mit Übernachtung)
   - „Alarm in Hutres anlegen" aus geplanter Mehrtagestour (Hütte + Datum) über `/api/tour-alerts`
   - URL-Parameter in Hutres für vorausgewählte Hütte + Datum (aktuell nur `sharedRoute`)
- Nicht sinnvoll: gemeinsame Datenbank oder Benutzerkonten – koppelt beide Apps und erschwert den Homeserver-Umzug

## Routen auf Gipfel
- Pro Gipfel einer Tour: Route wählen oder neu anlegen, z. B. **Großglockner – Stüdlgrat**, Aufstieg und optional Abstieg getrennt (`role`: up/down)
- Autocomplete aus `routes` gefiltert nach Gipfel; Route trägt Standard-Schwierigkeit (Stüdlgrat: ZS, III), die in die Tour übernommen werden kann
- Anzeige im Gipfelbuch: „Großglockner (3798 m) – 2× bestiegen: Stüdlgrat, Normalweg"
- URL-Parser füllen Route, wenn die Quelle sie nennt

## Wetter am Tourtag
- **Automatisch** per Open-Meteo (gratis, ohne Key) als Job nach Speichern/Import:
  - Ort = höchster Gipfel der Tour, sonst Startpunkt; Höhe des Orts mitgeben (`elevation`-Parameter)
  - Datum der Vergangenheit: `historical-forecast-api` (zeitnah verfügbar) bzw. `archive-api` (ERA5, älter als ~5 Tage)
  - Mit Startzeit (GPX/Strava) zusätzlich Stundenwerte zur Gipfelzeit
  - Gespeichert: Min/Max-Temp, Niederschlag, Neuschnee, Wind/Böen, Bewölkung, Wettercode, Nullgradgrenze
- **Geplante Touren**: Vorhersage live anzeigen (nicht gespeichert); beim „als gemacht markieren" wird das tatsächliche Wetter ermittelt
- **Manuell**: Formular immer bearbeitbar (Symbolauswahl sonnig/wolkig/Regen/Schnee/Nebel/Sturm, Temp, Wind, Notiz); fehlt Ort oder Datum oder schlägt die API fehl → manuelle Eingabe angeboten. Manuelle Werte werden nie automatisch überschrieben
- Anzeige: Wetter-Karte in Tour-Detail, Wetter-Symbol in Liste

## CSV-Export
- `/api/export/tours.csv` (und Button in Liste): exportiert die **aktuell gefilterte** Liste (eigene + geteilte, nach Wahl)
- Spalten: Datum, Status, Titel, Typ, Gipfel (; getrennt), Routen, Skala, Grad, km, Hm auf/ab, Dauer, Max-Höhe, Wetter (Symbol, Temp min/max, Niederschlag, Wind), Teilnehmer, Gruppe, Quelle, Quell-URL, Notizen
- UTF-8 mit BOM, Trennzeichen `;` (Excel DE), Dezimalkomma optional
- Zusätzlich GPX-Export je Tour und ZIP aller GPX

## Schwierigkeitsskalen
In `lib/difficulty.ts` als Konstanten (Skala → geordnete Grade + Farbe), Tourtyp schlägt Standardskala vor, mehrere Skalen pro Tour möglich (z. B. Hochtour mit WI-Passage) → Tabelle `tour_difficulties (tour_id, scale, grade)` statt Einzelfeld.

| Tourtyp | Skala | Grade |
|---|---|---|
| Wandern / Bergwandern | SAC-Wanderskala | T1–T6 |
| Klettersteig | Schall | A, A/B, B … E/F, F |
| Hochtour | SAC-Hochtourenskala | L, WS, ZS, S, SS, AS, EX (je mit −/+) |
| Skitour | SAC-Skitourenskala | L, WS, ZS, S, SS, AS, EX (je mit −/+) |
| Schneeschuhtour | SAC-Schneeschuhskala | WT1–WT6 |
| Wasserfall-/Eisklettern | WI-Skala | WI1–WI7 (mit +); optional Mixed M1–M12 |
| Klettern (optional) | UIAA / Französisch | I–XII / 1–9c |
| Sonstige | frei | Text |

Filter und Statistik nach Skala + Grad (Grade sortierbar über Index).

## Strava-Ablauf (mit Bestätigung)
1. OAuth (`activity:read_all`), Tokens mit Refresh
2. **Erstbefüllung**: `/athlete/activities` seitenweise (200/Seite) → **nur Übersichtsdaten** in `strava_inbox` (`pending`). Filter-Vorschlag: Hike, Walk, TrailRun, BackcountrySki, NordicSki, Snowshoe, RockClimbing; Run/Ride nur mit > 300 Hm. Wenige Requests, weil die Übersicht schon Polyline + Kennzahlen enthält
3. **Strava-Eingang** (`/strava/inbox`): Liste mit Mini-Karte (summary_polyline), Datum, Typ, km, Hm; Filter nach Jahr/Typ; **Checkboxen, „alle auswählen" (auch gefiltert), Shift-Klick für Bereich**; Aktionen **„Ins Tourenbuch"** / **„Ignorieren"**; optional Tourtyp/Sichtbarkeit für die Auswahl setzen. Ignorierte werden nicht erneut angeboten (rückholbar über Filter „Ignoriert")
4. Bestätigte → Jobs `strava.fetchStreams` → Worker lädt `/activities/{id}/streams` (latlng, altitude, time) → Tour (`source=strava`, `external_id`) + Gipfelerkennung. Fortschrittsanzeige
5. Rate-Limit: Header `X-RateLimit-Usage`/`-Limit` auswerten, bei Annäherung Job mit `run_after` verschieben
6. Laufend: Webhook `/api/strava/webhook` → neue Aktivität landet als `pending` im Eingang (Badge in Navigation); Löschung/Änderung → Eingang aktualisieren, bestehende Tour nur mit Hinweis
7. Hinweis: Strava-API-Apps starten mit begrenzter Zahl verbundener Athleten → für 5 Nutzer ggf. Erhöhung beantragen

## URL-Import
Interface `Importer { id; canHandle(url): boolean; parse(url, fetch): Promise<ImportedTour> }` in `lib/importers/`, Registry, Route `/api/import/url`. Ergebnis erst als Vorschau-Formular, dann speichern. Pro Parser: echte Seite ansehen, HTML/JSON-Fixture in `tests/fixtures/importers/`, Vitest.

**Jetzt umsetzen:**
1. komoot (nur öffentliche Touren)
2. bergtour-online.de
3. hoehenrausch.de
4. tourentipp.com
5. Fallback OpenGraph (Titel, Bild, Beschreibung, Link)

**Roadmap (später):** alpenvereinaktiv.com + outdooractive.com (eine Plattform; blockt automatische Abrufe mit 403, Stand 15.12.2026 → nur über offizielle Outdooractive-API mit Partner-Schlüssel; bis dahin GPX dort herunterladen und hochladen), bergfex, bergwelten.com, bergsteigen.com, hikr.org, gipfelbuch.ch, roberge.de, steinmandl.de, schweizmobil.ch, camptocamp.org (offene API), wikiloc; SAC-Tourenportal (Login) und AllTrails (blockt automatisches Auslesen) nur bei Bedarf.

## Funktionen nach Phase
1. **Grundlage**: Projekt, Docker-Compose lokal, Drizzle-Schema, Auth.js + Einladungen, Layout/Theme, Vercel-Deploy, GitHub-Actions-Job
2. **Touren**: manuell anlegen/bearbeiten, Liste mit Filter/Suche, Detail (Karte MapLibre + OpenTopoMap, Höhenprofil Recharts, Gipfel + Routen, Schwierigkeit), Wetter automatisch/manuell, CSV-Export
3. **Import**: GPX/FIT-Upload, Gipfeldaten, URL-Parser (6 Stück oben)
4. **Gemeinsam & Planung**: Gruppen, Teilen, Übersichtskarte, Teilnehmer + Zu-/Absage, Packliste, Wetter (Open-Meteo), .ics-Export, „als gemacht markieren" (Plan vs. Ist), Wunschliste
5. **Strava**: OAuth, Erstbefüllung, Eingang mit Mehrfachauswahl, Worker, Webhook
5b. **Hütten**: Katalog, eigene Einträge, Besuche (Übernachtung/Einkehr, Sommer/Winter, Notizen), Verknüpfung mit Touren, Hutres-Zuordnung + Deep Link
6. **Extras**: Statistik, Gipfelbuch (mit Routen), Hüttenbuch, Fotos, GPX-ZIP-Export, PWA-Offline (handgeschriebener Service Worker `public/sw.js`, da `@serwist/next` Webpack voraussetzt; Phase 6 umgesetzt)
7. **Umzugsfähigkeit prüfen**: kompletter Durchlauf lokal mit `docker-compose.yml` (App + PostGIS + MinIO) und Migrationsanleitung

## Logo & Farbthema
**Logo (Vorschlag A, Favorit):** aufgeschlagenes Buch, die zwei Seiten steigen zur Mitte an und bilden einen Berg mit zwei Gipfeln; eine gestrichelte Spur läuft von unten links auf den höheren Gipfel, dort ein kleines Gipfelkreuz. Flach, einfarbig nutzbar, ab 32 px lesbar.
**Vorschlag B:** Steinmandl (drei gestapelte Steine) mit Lesezeichen-Band.
Umsetzung als SVG (`public/logo.svg`, maskable PWA-Icons 192/512).

**Farbthema „Alpenglühen":**
| Rolle | Name | Hell | Dunkel |
|---|---|---|---|
| Primär | Latschengrün | `#1F4D3A` | `#5FA582` |
| Akzent / Aktionen | Alpenglühen | `#E0684B` | `#F08A6E` |
| Sekundär | Gletscherblau | `#3E7CA6` | `#7FB4D9` |
| Neutral | Fels | `#5B6670` | `#9AA4AD` |
| Hintergrund | Papier | `#F7F4EE` | `#121815` |
| Fläche/Karte | – | `#FFFFFF` | `#1B231F` |
| Text | Schiefer | `#1E2422` | `#E8E5DD` |

- Status: **gemacht** = Latschengrün gefüllt, **geplant** = Alpenglühen umrandet, **abgebrochen** = Fels
- Schwierigkeit: Wanderskala nach SAC-Markierung (T1 gelb, T2–T3 weiß-rot-weiß, T4–T6 weiß-blau-weiß); andere Skalen als Verlauf Gletscherblau → Alpenglühen → Schiefer nach Grad-Index
- Schrift: Inter (UI), Zahlen tabellarisch; optional Überschriften in „Fraunces" für Buch-Charakter
- Umsetzung als CSS-Variablen (Tailwind/shadcn-Theme), hell + dunkel

## Umsetzung mit Subagents
Hauptsession (Opus) plant, verteilt, prüft jede Rückgabe (Diff lesen, Tests laufen lassen) und integriert. Parallele Agents nur mit getrennten Dateien, dann mit `isolation: "worktree"`.

| Schritt | Agent | Modell | Parallel |
|---|---|---|---|
| 0. Projekt-Gerüst, Theme, Docker-Compose, Drizzle-Schema, Auth.js + Einladungen, `lib/authz.ts` | general-purpose | **opus** (sicherheitskritisch, Fundament) | nein |
| 1a. `lib/gpx/` portieren + Tests | general-purpose | sonnet | ja |
| 1b. `scripts/build-osm-data.py` (Gipfel + Hütten) + `lib/peaks.ts`, `lib/huts.ts` | general-purpose | sonnet | ja |
| `scripts/build-huts.ts` (Hutres + OSM zusammenführen, Dubletten, Selbstversorger-/Buchungs-Ableitung) | general-purpose | sonnet | nach 1b |
| Hüttenkatalog-UI + Besuche + Deep Links | general-purpose | sonnet | nach Schritt 2 |
| 1c. `lib/storage/` (S3 + fs) | general-purpose | haiku | ja |
| 1d. Logo-SVG + PWA-Icons | general-purpose | sonnet | ja |
| 2. Touren-UI (Liste, Detail, Formular, Karte, Profil) | general-purpose | sonnet | nein (nach 1a) |
| 3. URL-Importer: je Parser ein Agent (AVA/OA, komoot, bergtour-online, hoehenrausch, tourentipp, OpenGraph) | general-purpose | sonnet | ja, 6 parallel, eigene Dateien |
| 4. Gruppen, Teilen, Planung, Wetter, ics | general-purpose | sonnet | nein |
| 5. Strava (OAuth, Queue, Worker, Rate-Limit, Webhook, Eingang-UI) | general-purpose | **opus** | nein |
| 6. Statistik, Gipfelbuch, Fotos, Export, PWA | general-purpose | sonnet | teilweise |
| 7. Migrationsanleitung + Homeserver-Compose | general-purpose | sonnet | – |
| Code-Suche zwischendurch | Explore | haiku | – |
| Review je Phase | `/code-review` bzw. Review-Agent | opus | – |
| E2E-Tests (Playwright) | general-purpose | sonnet | – |

Jeder Brief enthält: Dateien/Bereich, Schnittstellen (Typen aus `lib/types.ts`), Definition of Done (Tests grün, `npm run typecheck`), Verbot von Dateien außerhalb des Bereichs.

## Projektstruktur
```
C:\vs\00private\tourenbuch\
  app/(auth)/login  app/admin/invites  app/tours/{[id],new,import}
  app/map  app/groups  app/stats  app/strava/inbox  app/settings
  app/api/{auth,import/url,strava/callback,strava/webhook,jobs/run}/
  lib/{db,authz,gpx,peaks,importers,storage,strava,jobs,weather}/
  drizzle/  scripts/{build-peaks.py,seed-admin.ts,db-dump.ps1}
  data/peaks.json.gz  public/{logo.svg,icons/}
  tests/{unit,fixtures/importers,e2e}
  Dockerfile  docker-compose.yml  .github/workflows/{ci.yml,jobs.yml}
  docs/migration-homeserver.md
```

## Verifikation
- Vitest: GPX-Kennzahlen (Samples aus gpx-track-viewer), jeder Importer gegen Fixture, Wetter-Abruf (gemockte Open-Meteo-Antwort, richtige API je Datum, manuelle Werte bleiben erhalten), CSV (Spalten, BOM, Umlaute, `;` in Notizen korrekt gequotet), Routen-Autocomplete, Hütten-Abgleich am Track, Saison-Vorschlag aus Datum, Hütten-Zusammenführung (bekannte Paare Hutres↔OSM, keine Dubletten, Selbstversorger/Buchungsweg korrekt abgeleitet, Overrides überleben Neuaufbau), Gipfel-Abgleich, `authz` (A sieht private Tour von B nicht, Gruppenfreigabe greift), Login ohne Einladung schlägt fehl
- Strava-Logik mit gemockten API-Antworten: Erstbefüllung füllt nur Eingang, nichts landet ohne Bestätigung im Tourenbuch, Mehrfachauswahl übernimmt genau die Auswahl, Ignorierte kommen nicht wieder, Rate-Limit verschiebt Jobs
- Playwright: Einladung → Login → Tour anlegen → GPX hochladen → teilen → zweiter Nutzer sieht Tour; Strava-Eingang Mehrfachauswahl
- Lokal komplett mit `docker compose up` (PostGIS + MinIO) = Probelauf für Homeserver
- Nach Strava-Erstbefüllung DB-Größe im Supabase-Dashboard prüfen
- Browser-Pane: Mobilansicht, Hell/Dunkel, PWA-Installation, Karte/Höhenprofil
