# Homeserver-Stack

Vorlage für den Betrieb von Tourenbuch auf dem Homeserver (Portainer-Stack in CT 102, Konventionen siehe Repo `homeserver`:
eine Compose-Datei pro Stack, Secrets nur als `${VAR}`, Named Volumes, `restart: always`, Doku und Kopie der Live-Datei
nach jeder Änderung nachziehen). Der vollständige Umzug von Vercel + Supabase steht in
[`docs/migration-homeserver.md`](../../docs/migration-homeserver.md).

## Dateien

| Datei | Zweck |
|---|---|
| `docker-compose.yml` | Stack `tourenbuch` |
| `.env.example` | Variablen-Vorlage (kopieren nach `.env` bzw. in Portainer unter „Environment variables“ eintragen) |

## Dienste

| Dienst | Container | Image | Zweck |
|---|---|---|---|
| `db` | `tourenbuch_db` | `postgis/postgis:17-3.5` | Postgres + PostGIS, Volume `db-data`, Port nur auf `127.0.0.1` des CT |
| `minio` | `tourenbuch_minio` | `pgsty/minio` | S3-Speicher für GPX/Fotos, Volume `minio-data`, Ports nur auf `127.0.0.1` |
| `minio-init` | `tourenbuch_minio_init` | `pgsty/minio` | einmalig: Bucket + eigener S3-Zugang für die App (Policy nur auf den Bucket), beendet sich |
| `migrate` | `tourenbuch_migrate` | `ghcr.io/…/tourenbuch-migrate` | einmalig: Drizzle-Migrationen (nach Restore ein No-op), beendet sich |
| `app` | `tourenbuch_app` | `ghcr.io/…/tourenbuch` | Next.js (standalone), Port `APP_PORT` (Standard 3000), Healthcheck `GET /api/health` |
| `jobs-cron` | `tourenbuch_jobs_cron` | `curlimages/curl` | optional (Profil `cron`): ruft alle 15 min `POST /api/jobs/run` auf |
| `cloudflared` | `tourenbuch_cloudflared` | `cloudflare/cloudflared` | optional (Profil `tunnel`): Cloudflare Tunnel auf `http://app:3000` |

Von außen wird **nur HTTP der App** erreichbar gemacht (Cloudflare Tunnel). Postgres und MinIO haben keinen
Tunnel-Eintrag und binden nur an `127.0.0.1`; das S3-API wird von der App intern (`http://minio:9000`) genutzt –
die App liefert Fotos und GPX selbst aus (`/api/photos/[id]`, Rechteprüfung), signierte S3-URLs gehen nie an den Browser.

## Start

```bash
cp .env.example .env            # Werte setzen (Passwörter: openssl rand -base64 24)
docker compose config -q        # validiert die Datei (fehlende Pflichtvariablen werden gemeldet)
docker compose up -d            # optional: --profile cron  und/oder  --profile tunnel
docker compose ps               # app muss "healthy" werden
```

Auf dem Homeserver stattdessen in Portainer einen Stack anlegen (Web editor, Inhalt der Compose-Datei, Variablen aus
`.env.example`). Ein neuer Stack startet neue Container – laut Homeserver-`AGENTS.md` nur nach ausdrücklicher
Genehmigung und außerhalb von Samstag 04:00 und Sonntag 03:00–05:00.

Pflichtvariablen (ohne Wert bricht `docker compose` mit einer Meldung ab): `POSTGRES_PASSWORD`, `MINIO_ROOT_USER`,
`MINIO_ROOT_PASSWORD`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `APP_URL`, `AUTH_SECRET`, `JOBS_SECRET`, `SMTP_HOST`, `EMAIL_FROM`.

## Images

Gebaut und nach GHCR veröffentlicht vom Workflow [`docker.yml`](../../.github/workflows/docker.yml) (manuell oder per Tag
`v*`): `ghcr.io/<owner>/tourenbuch` (Ziel `runner`) und `ghcr.io/<owner>/tourenbuch-migrate` (Ziel `migrator`).
Lokal bauen: `docker build -t tourenbuch:local .` und `docker build --target migrator -t tourenbuch-migrate:local .`,
dann `TOURENBUCH_IMAGE=tourenbuch:local TOURENBUCH_MIGRATE_IMAGE=tourenbuch-migrate:local` setzen.

## Betrieb

| Aufgabe | Befehl (im CT 102) |
|---|---|
| Logs der App | `docker logs --tail 100 tourenbuch_app` |
| Health | `docker inspect --format '{{.State.Health.Status}}' tourenbuch_app` bzw. `curl -fsS http://127.0.0.1:3000/api/health` |
| Neue Version | Image bauen/pushen, in Portainer „Update the stack“ mit „Re-pull image“ (läuft `migrate` automatisch vorher; Neustart der App = kurze Downtime) |
| DB-Backup | `docker exec tourenbuch_db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc --no-owner "$POSTGRES_DB"' > tourenbuch-$(date +%F).dump` |
| MinIO-Konsole | nur lokal: `ssh -L 9001:127.0.0.1:9001 …` (Port 9001 des CT) |
| Job-Runner von Hand | `curl -X POST -H "Authorization: Bearer $JOBS_SECRET" http://127.0.0.1:3000/api/jobs/run` |

Backups: `db-data` und `minio-data` sind Docker-Volumes im CT 102 und damit im wöchentlichen vzdump (Sonntag) des CT
enthalten; zusätzlich regelmäßig einen `pg_dump` (siehe oben) auf das NAS legen.
