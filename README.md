# Tourenbuch

Bergtouren erfassen, planen und teilen – Web-App/PWA für einen kleinen, eingeladenen Nutzerkreis.
Gesamtplan: [`PLAN.md`](PLAN.md).

**Stack:** Next.js 16 (App Router, TypeScript strict) · Tailwind 4 + shadcn/ui (Radix) · Drizzle ORM + `postgres` ·
PostgreSQL 17 + PostGIS · Auth.js v5 (Magic Link, Datenbank-Sessions) · Vitest.

## Schnellstart (lokal mit Docker)

Voraussetzungen: Node ≥ 24, npm, Docker.

```bash
npm install
cp .env.example .env.local        # Werte anpassen (AUTH_SECRET, JOBS_SECRET, ADMIN_EMAIL, Ports)
npm run docker:up                 # PostGIS + MinIO + Mailpit
npm run db:migrate                # Migrationen aus drizzle/ anwenden
npm run db:seed-admin             # Admin aus ADMIN_EMAIL anlegen
npm run dev                       # http://localhost:3000
```

Anmelden: auf `/login` die Admin-Adresse eingeben, den Link aus **Mailpit** (http://localhost:8025) öffnen.

### Container (`docker-compose.yml`)

| Dienst | Zweck | Host-Port (Standard / Env) |
|---|---|---|
| `db` | `postgis/postgis:17-3.5` | `5432` / `POSTGRES_PORT` |
| `minio` | S3-Speicher (Community-Build `pgsty/minio`, da `minio/minio` nicht mehr auf Docker Hub liegt) | `9000`, Konsole `9001` / `MINIO_PORT`, `MINIO_CONSOLE_PORT` |
| `minio-init` | legt den Bucket `S3_BUCKET` an und beendet sich | – |
| `mailpit` | SMTP-Catch-all für Magic Links/Einladungen | SMTP `1025`, UI `8025` |
| `app` (Profil `app`) | die App selbst als Container | `3000` / `APP_PORT` |

`npm run docker:up` ruft `docker compose --env-file .env.local up -d` auf, damit Ports und MinIO-Zugang aus `.env.local`
kommen. Sind Standard-Ports belegt, einfach `POSTGRES_PORT` usw. ändern (und `DATABASE_URL`/`S3_ENDPOINT` anpassen).
App mit im Container: `docker compose --env-file .env.local --profile app up -d --build`.

## Umgebungsvariablen

Siehe [`.env.example`](.env.example). Wichtig:

| Variable | Bedeutung |
|---|---|
| `APP_URL` | öffentliche Basis-URL (Links in E-Mails), in Produktion Pflicht. Auth.js' `AUTH_URL` wird beim Start daraus gesetzt (Schutz vor Host-Header-Poisoning im Magic Link) – `AUTH_URL` nicht separat setzen |
| `TRUST_CF_IP` | `1`, wenn die App nur über Cloudflare (Tunnel/Proxy) erreichbar ist: dann gilt `cf-connecting-ip` als Client-IP für Rate-Limits. Auf Vercel wird automatisch `x-vercel-forwarded-for` genutzt, sonst nur der letzte `x-forwarded-for`-Eintrag (`lib/client-ip.ts`) |
| `TRUST_PROXY_IP` | `1`, wenn ein eigener Reverse Proxy `x-real-ip` selbst setzt/überschreibt: dann gilt `x-real-ip` als Client-IP. Ohne `VERCEL`, `TRUST_CF_IP` oder `TRUST_PROXY_IP` wird `x-real-ip` ignoriert (vom Client fälschbar); bei unbekannter IP entfällt der Fehlversuch-Lockout der Share-Links, das 60/min-Limit gilt weiter |
| `DATABASE_URL` | Postgres mit PostGIS (lokal Docker, Cloud: Supabase-Connection-String; Pooler-tauglich, `prepare: false`) |
| `AUTH_SECRET` | Auth.js-Secret (`npx auth secret`) |
| `AUTH_TRUST_HOST` | `true` hinter Proxy/Tunnel/Vercel |
| `ADMIN_EMAIL` | erster Admin für `npm run db:seed-admin` (nur in `.env.local` bzw. Hosting-Env) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | Mailversand. Lokal Mailpit; Prod: Brevo SMTP (`smtp-relay.brevo.com`, 587, User und SMTP-Key aus Brevo) |
| `JOBS_SECRET` | Bearer-Token für `POST /api/jobs/run` (≥ 16 Zeichen) |
| `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET` | Strava-OAuth-App (siehe [Strava](#strava)) |
| `STRAVA_WEBHOOK_VERIFY_TOKEN` | frei gewähltes Geheimnis für die Webhook-Subscription; optional `STRAVA_WEBHOOK_SUBSCRIPTION_ID` |
| `STRAVA_TOKEN_KEY` | optional: 32 Byte (base64/hex, `openssl rand -base64 32`) für die AES-256-GCM-Verschlüsselung der Strava-Tokens; ohne Wert per HKDF aus `AUTH_SECRET` abgeleitet. Schlüsselwechsel ⇒ alle Nutzer müssen Strava neu verbinden |
| `STORAGE_DRIVER` | Blob-Speicher: `s3` (Standard) oder `fs` (lokales Verzeichnis `STORAGE_FS_DIR`, Standard `./.data/blobs`; signierte URLs über `/api/blobs/…`, HMAC mit `AUTH_SECRET`) |
| `S3_*` | S3-kompatibler Blob-Speicher für `STORAGE_DRIVER=s3` (MinIO lokal, Supabase Storage S3 in der Cloud): `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` |
| `HUTRES_BASE_URL` | optional: Basis-URL einer eigenen Hutres-Instanz; Hütten mit Buchungsweg bekommen dann den Link „In Hutres öffnen“ |

`.env.local` und alle anderen `.env*`-Dateien außer `.env.example` sind per `.gitignore` ausgeschlossen.

## Befehle

| Befehl | Zweck |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` | `next typegen` + `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest (Unit-Tests; DB-Integrationstests nur mit `TEST_DATABASE_URL`, S3-Test nur mit `TEST_S3=1` gegen lokales MinIO) |
| `npm run test:e2e` | Playwright-E2E (deutsche UI, Chromium). Braucht laufende Postgres/PostGIS- und Mailpit-Container (`npm run docker:up`), legt die Datenbank `tourenbuch_e2e` selbst an (vorher einmalig: `CREATE DATABASE tourenbuch_e2e`), setzt sie bei jedem Lauf zurück und startet die App auf Port 3100. Einmalig: `npx playwright install chromium`. Mit `E2E_BUILD=1` gegen `next build` + `next start`. |
| `npm run parser:canary` | Parser-Canary: echte Beispiel-URLs je Importer abrufen und Pflichtfelder prüfen (Netz nötig, Exit 1 bei Abweichung) |
| `npm run db:generate` | Migration aus Schema-Änderungen erzeugen (+ PostGIS-Typ-Fix) |
| `npm run db:migrate` | Migrationen anwenden |
| `npm run db:studio` | Drizzle Studio |
| `npm run db:seed-admin` | Admin aus `ADMIN_EMAIL` anlegen/hochstufen |
| `npm run docker:up` / `docker:down` | lokale Container |
| `npm run data:huts` | Hüttenkatalog `data/huts.json.gz` neu bauen (Hutres-Export + OSM, siehe [`docs/hutres-export.md`](docs/hutres-export.md)) |

DB-Integrationstests lokal:

```bash
docker exec tourenbuch-db-1 createdb -U tourenbuch tourenbuch_test
TEST_DATABASE_URL=postgres://tourenbuch:tourenbuch@localhost:5432/tourenbuch_test npm test
```

## Migrationen

- Schema in `lib/db/schema/*.ts` (Imports dort relativ halten, drizzle-kit kennt keine `@/`-Pfade).
- `npm run db:generate` erzeugt SQL in `drizzle/`; danach entfernt `scripts/fix-geography-sql.mjs` die Anführungszeichen,
  die drizzle-kit um `geography(...)` setzt. Migrationen immer committen.
- `drizzle/0000_enable_postgis.sql` aktiviert PostGIS (`CREATE EXTENSION IF NOT EXISTS postgis`).
- Nur Standard-Postgres + PostGIS, keine Supabase-Spezialitäten → Umzug per `pg_dump`/`pg_restore` ([Anleitung](docs/migration-homeserver.md)).

## Einladungen & Anmeldung (invite-only)

1. Admin lädt unter `/admin/invites` per E-Mail ein (Token 7 Tage gültig; in der DB nur SHA-256).
2. Link `/invite/<token>` → „Einladung annehmen“ schickt einen Magic Link an die eingeladene Adresse.
3. `signIn`-Callback (`lib/auth.ts`) erlaubt nur bestehende Nutzer oder Adressen mit offener Einladung; beim ersten
   Login wird die Einladung atomar verbraucht. Nicht eingeladene Adressen sehen dieselbe „Postfach prüfen“-Seite,
   bekommen aber keine Mail (keine Konto-Enumeration).
   Rate-Limit (ebenfalls im `signIn`-Callback, gilt für Formular und `POST /api/auth/signin/nodemailer`): 10 Anforderungen/h
   je IP, 3 je Adresse/15 min; global max. 100 tatsächlich versendete Anmelde-Mails/Tag.
4. Admins sind `users.is_admin = true` (erster Admin per `db:seed-admin`).

## URL-Import

Unterstützt: Komoot, bergfex, bergsteigen.com, bergtour-online.de, hoehenrausch.de, tourentipp.com; alles andere liefert Titel, Bild und Link (OpenGraph). hikr.org, alpenvereinaktiv.com und outdooractive.com blockieren automatische Abrufe; die Importer melden das (`blocked_by_site`) mit dem Hinweis, die GPX-Datei von Hand herunterzuladen und hochzuladen. Sperren werden nie umgangen. Details: [`lib/importers/README.md`](lib/importers/README.md#unterstützte-seiten-stand-16122026).

## Parser-Überwachung

Die URL-Importer (`lib/importers/`) hängen am HTML fremder Seiten. `.github/workflows/parser-health.yml` prüft deshalb täglich (und per `workflow_dispatch`) auf dem Self-hosted-Runner je Parser 1–2 echte Beispiel-URLs aus `tests/canary/urls.json` (`npm run parser:canary`, auch lokal ausführbar; echter Netzabruf, keine Secrets, keine DB). Eine Abweichung (fehlender Titel/Kennzahl/GPX oder Rückfall auf OpenGraph) lässt den Lauf fehlschlagen und löst die normale GitHub-Fehlermail aus. Neue URL: Eintrag in `tests/canary/urls.json` ergänzen. Seiten, die automatische Abrufe sperren (hikr.org, alpenvereinaktiv.com, outdooractive.com), stehen bewusst nicht im Canary. Bei Ausfall: Tabelle im Lauf lesen, Seite prüfen, ggf. Fixture + Parser anpassen. Details: [`lib/importers/README.md`](lib/importers/README.md#parser-ueberwachung-canary).

## Strava

Ablauf: **Einstellungen → Strava** (`/settings/strava`) verbinden (OAuth, Scope `activity:read_all`) → Job
`strava.backfill` lädt `/athlete/activities` seitenweise (200/Seite, wiederaufnehmbar über `backfill_page`) **nur in den
Eingang** → `/strava/inbox`: Auswahl (Checkboxen, „Alle auswählen“ für den aktuellen Filter, Shift-Klick für Bereiche),
Tourtyp/Sichtbarkeit für die Auswahl, „Ins Tourenbuch“ / „Ignorieren“ / „Zurückholen“ → je bestätigter Aktivität Job
`strava.fetchStreams` (Streams → Tour wie GPX-Import, Gipfel am Track, Wetter-Job). Ohne Streams (manuelle Aktivität)
entsteht eine Tour aus den Übersichtsdaten. Nichts landet ohne Bestätigung in `tours`.

- **Tokens** nur verschlüsselt (AES-256-GCM, Kontext je Nutzer/Feld), Refresh 10 min vor Ablauf. Scheitert der Refresh,
  wird die Verbindung als „neu verbinden nötig“ markiert; nach dem Neuverbinden laufen Erstbefüllung und offene Importe
  weiter. „Trennen“ widerruft bei Strava (`/oauth/deauthorize`) und löscht die Tokens; Eingang und Touren bleiben.
- **Rate-Limit** (gilt je Strava-App): `X-RateLimit-*`/`X-ReadRateLimit-*` werden nach jeder Antwort in `rate_limits`
  (`strava:15m`, `strava:day`, Promille) gespeichert; ab 80 % bzw. bei 429 wird der Job per `JobDeferError` bis zum
  nächsten Fenster verschoben (ohne Fehlversuch). Andere Fehler: Backoff der Job-Queue.
- **Webhook** `/api/strava/webhook`: GET validiert `hub.verify_token`, POST antwortet sofort und reiht
  `strava.webhookEvent` ein (nur für verbundene Athleten). Da Strava-Ereignisse nicht signiert sind, prüft der Job jedes
  Ereignis bei Strava gegen (Aktivität abrufen bzw. Token testen): neu → `pending`; geändert → Eingangszeile
  aktualisiert, importierte Tour bleibt unverändert (Hinweis „In Strava geändert“); gelöscht → Eingangszeile entfernt
  bzw. bei importierten nur markiert; Deauthorize → Tokens gelöscht.

Einrichtung (einmalig, manuell):

1. Strava-App unter <https://www.strava.com/settings/api> anlegen, **Authorization Callback Domain** = Host von `APP_URL`
   (Produktion: `tourenbuch.tmodenbach.de`, lokal `localhost`). Client-ID/Secret als `STRAVA_CLIENT_ID`/`_SECRET` setzen.
2. `STRAVA_WEBHOOK_VERIFY_TOKEN` setzen, App deployen, dann `npx tsx scripts/strava-subscribe.ts` (mit den
   Produktionswerten, z. B. `ENV_FILE=.env.production.local`) – legt die Subscription auf `$APP_URL/api/strava/webhook` an
   (`--list`, `--delete <id>`). Pro Strava-App ist genau eine Subscription möglich.
3. **Athleten-Limit:** Neue Strava-API-Apps erlauben nur **1 verbundenen Athleten**. Für bis zu 5 Nutzer im
   Strava-Developer-Bereich eine Erhöhung beantragen (Formular „Developer Program“).
4. Ohne Cron dauern große Erstbefüllungen/Importe länger: Jobs laufen nach jeder Aktion kurz an und sonst über
   `POST /api/jobs/run` (alle 15 min).

## Statistik, Gipfelbuch, Fotos, Export, Offline

- **Statistik** (`/stats`): eigene Touren mit Status „Gemacht“; Jahresfilter, Recharts-Diagramme, Hüttenbuch-Kennzahlen
  (Details unter `/huts`). Aggregation in `lib/stats.ts`.
- **Gipfelbuch** (`/peaks`): Gipfel aus `tour_peaks` der eigenen gemachten Touren, gruppiert (OSM-ID, sonst Name),
  mit Routen, erster/letzter Besteigung, Suche, Sortierung und Karte (Koordinaten nur für Gipfel aus dem OSM-Katalog).
- **Fotos**: Upload je Datei per `POST /api/tours/[id]/photos` (Besitzer; Client verkleinert auf max. 1600 px WebP, Qualität 0,8,
  EXIF-Ausrichtung angewendet, EXIF-Daten entfallen). Server prüft Typ per Magic Bytes (WebP/JPEG), max. 3 MB je Bild,
  max. 40 Fotos je Tour. Blobs unter `tours/<id>/photos/`; Auslieferung über `GET /api/photos/[id]` mit Rechteprüfung
  (Foto lesbar, wenn die Tour lesbar ist). Beim Löschen der Tour werden die Blobs mit entfernt.
- **GPX-ZIP** (`/api/export/gpx.zip`): wie der CSV-Export mit denselben Filtern, nur sichtbare Touren mit Track,
  höchstens 150, Dateinamen `datum-titel.gpx`.
- **PWA / Offline**: handgeschriebener Service Worker `public/sw.js` (kein `@serwist/next`: das Plugin setzt Webpack
  voraus, der Build läuft mit Turbopack). Er wird nur in Produktion registriert. Statische Assets: cache-first. Seiten:
  network-first, zuletzt besuchte Seiten (max. 30) offline lesbar, sonst `/offline`. Kartenkacheln: max. 150 im Cache.
  `/api/*` (Auth, Fotos, Blobs, Exporte) wird nie gecacht. Der Seiten-Cache enthält private Daten und wird beim Abmelden,
  bei Nutzerwechsel und auf der Anmeldeseite geleert (`lib/offline-cache.ts`). Fotos sind offline nicht verfügbar.
  Nach Änderungen am Service Worker `VERSION` in `public/sw.js` erhöhen.

## Architektur

**Portabel:** Supabase wird nur als Postgres-Host (+ S3-API für Dateien) genutzt – keine supabase-js-Abfragen, keine
Supabase-Auth, keine Edge Functions, kein pg_cron. Später Homeserver: `postgis/postgis`-Container + MinIO + dieses
Docker-Image; Umzug = Dump/Restore + Env ändern.

```
app/
  (auth)/login, login/check-email, login/error, invite/[token]   öffentliche Seiten
  (app)/…                                                       geschützte Seiten (Layout ruft requireUser())
  (app)/admin/invites                                           Admin (Layout ruft requireAdmin())
  api/auth/[...nextauth]   Auth.js
  api/jobs/run             Job-Runner (Bearer JOBS_SECRET) + Keep-alive
  api/strava/{connect,callback,webhook}   Strava-OAuth und -Webhook
  (app)/strava/inbox, (app)/settings/strava  Strava-Eingang und -Einstellungen
components/ui/             shadcn/ui
components/app-shell/      Header, Navigation (nav-items.ts), Benutzer-Menü
lib/
  types.ts        gemeinsame Domänentypen (Enums als const-Arrays, ImportedTour, Importer, HutRef …)
  labels.ts       deutsche Anzeigetexte zu den Enums
  difficulty.ts   Schwierigkeitsskalen (geordnete Grade, Farben)
  authz.ts        ALLE Berechtigungsregeln (pure Funktionen + SQL-Prädikate)
  session.ts      getCurrentUser / requireUser / requireAdmin
  auth.ts         Auth.js-Konfiguration (invite-only)
  invites.ts, invite-token.ts, mail.ts, env.ts
  db/             Client, Schema, PostGIS-Typen, repos/ (Datenzugriff nur hierüber)
  jobs/           Queue, Registry, Runner, Handler
  strava/         OAuth/Tokens (verschlüsselt), API-Client + Rate-Limit, Import, Webhook
drizzle/          Migrationen
scripts/          migrate.ts, seed-admin.ts, fix-geography-sql.mjs
tests/unit, tests/integration
```

### Regeln für Erweiterungen

- **Datenzugriff** nur serverseitig (`import "server-only"`) über `lib/db/repos/*` mit `userId`. Keine RLS.
- **Berechtigungen** nur in `lib/authz.ts` ergänzen (pure Funktion + ggf. SQL-Prädikat) und testen.
  Touren lesen: Besitzer, Teilnehmer, Gruppenmitglieder bei `visibility = 'groups'` + `tour_shares`, alle bei
  `all_users`. Bearbeiten: nur Besitzer. Admins haben keinen Sonderzugriff auf fremde Touren.
- **Jobs:** Payload-Typ per Declaration Merging in `JobPayloads` (`lib/jobs/types.ts`), Handler mit
  `registerJobHandler()` und Import in `lib/jobs/handlers/index.ts`, Einreihen mit `enqueueJob()`.
  Rate-Limits: `throw new JobDeferError(date)`. Wiederkehrend: `RECURRING_JOBS` in `lib/jobs/recurring.ts`.
  GitHub Actions (`.github/workflows/jobs.yml`) ruft alle 15 min `POST /api/jobs/run` (Secrets `APP_URL`, `JOBS_SECRET`).
- **Navigation:** `components/app-shell/nav-items.ts`.
- **Geometrie:** `geographyPoint` / `geographyLineString` (`lib/db/postgis.ts`), Koordinaten als `[lon, lat]`.
- **Proxy** (`proxy.ts`, früher Middleware) prüft nur das Vorhandensein des Session-Cookies; die echte Prüfung
  macht `requireUser()`.
- `cacheComponents` ist bewusst aus (fast alles ist pro Nutzer dynamisch).

## Deployment

- **Vercel:** Env-Variablen setzen, `DATABASE_URL` auf Supabase (Pooler, Port 6543). Migrationen von lokal oder CI
  mit `DATABASE_URL=… npm run db:migrate` anwenden.
- **Docker/Homeserver:** `docker build -t tourenbuch .` (Next.js standalone, Node 24 Alpine), Port 3000; Health-Check `GET /api/health`.
  Image-Pipeline: `.github/workflows/docker.yml` (manuell/Tag `v*`, GHCR). Stack-Vorlage: [`deploy/homeserver/`](deploy/homeserver/README.md).
- **Umzug Vercel + Supabase → Homeserver:** [`docs/migration-homeserver.md`](docs/migration-homeserver.md)
  (Dump/Restore `scripts/db-dump.ps1`/`db-restore.ps1`, Blob-Kopie `scripts/blob-mirror.ps1`, Cutover, Rollback, Fallstricke).
- **CI:** `.github/workflows/ci.yml` (typecheck, lint, test inkl. DB-Tests gegen PostGIS-Service).
