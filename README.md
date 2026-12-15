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
| `APP_URL` | öffentliche Basis-URL (Links in E-Mails) |
| `DATABASE_URL` | Postgres mit PostGIS (lokal Docker, Cloud: Supabase-Connection-String; Pooler-tauglich, `prepare: false`) |
| `AUTH_SECRET` | Auth.js-Secret (`npx auth secret`) |
| `AUTH_TRUST_HOST` | `true` hinter Proxy/Tunnel/Vercel |
| `ADMIN_EMAIL` | erster Admin für `npm run db:seed-admin` (nur in `.env.local` bzw. Hosting-Env) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | Mailversand. Lokal Mailpit; Prod z. B. Resend SMTP (`smtp.resend.com`, 465, secure, User `resend`, Passwort = API-Key) |
| `JOBS_SECRET` | Bearer-Token für `POST /api/jobs/run` (≥ 16 Zeichen) |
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
- Nur Standard-Postgres + PostGIS, keine Supabase-Spezialitäten → Umzug per `pg_dump`/`pg_restore`.

## Einladungen & Anmeldung (invite-only)

1. Admin lädt unter `/admin/invites` per E-Mail ein (Token 7 Tage gültig; in der DB nur SHA-256).
2. Link `/invite/<token>` → „Einladung annehmen“ schickt einen Magic Link an die eingeladene Adresse.
3. `signIn`-Callback (`lib/auth.ts`) erlaubt nur bestehende Nutzer oder Adressen mit offener Einladung; beim ersten
   Login wird die Einladung atomar verbraucht. Nicht eingeladene Adressen sehen dieselbe „Postfach prüfen“-Seite,
   bekommen aber keine Mail (keine Konto-Enumeration).
4. Admins sind `users.is_admin = true` (erster Admin per `db:seed-admin`).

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
- **Docker/Homeserver:** `docker build -t tourenbuch .` (Next.js standalone, Node 24 Alpine), Port 3000.
- **CI:** `.github/workflows/ci.yml` (typecheck, lint, test inkl. DB-Tests gegen PostGIS-Service).
