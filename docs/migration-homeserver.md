# Umzug von Vercel + Supabase auf den Homeserver

Anleitung für den Umzug der laufenden Installation (Vercel Hobby + Supabase Free) auf den Homeserver (Portainer-Stack in
CT 102, Cloudflare Tunnel). Die App ist dafür gebaut: Supabase wird nur als Postgres-Host und S3-Speicher genutzt, es gibt
keine supabase-js-Aufrufe, keine Supabase-Auth, keine Edge Functions und kein pg_cron. Umzug = Dump/Restore +
Blob-Kopie + Umgebungsvariablen + DNS.

Die Stack-Vorlage liegt in [`deploy/homeserver/`](../deploy/homeserver/README.md). Die Skripte (`scripts/db-dump.ps1`,
`scripts/db-restore.ps1`, `scripts/blob-mirror.ps1`) laufen unter Windows PowerShell 5.1/7 und brauchen entweder die
Postgres-/rclone-Clients oder Docker (dann werden Container-Clients verwendet).

> Grundregeln des Homeservers (`homeserver/AGENTS.md`): Neue Stacks/Container, Portainer-Updates und Neustarts nur nach
> ausdrücklicher Freigabe, nie Samstag 04:00 (fstrim) und Sonntag 03:00–05:00 (vzdump). Vor dem Umzug einen
> `vzdump 102 --storage nas-backup --mode snapshot --compress zstd` anbieten/anlegen.

## Überblick

```mermaid
flowchart LR
  subgraph vorher
    V[Vercel] --> S[(Supabase Postgres)]
    V --> SS[(Supabase Storage S3)]
  end
  subgraph nachher
    T[Cloudflare Tunnel<br/>nur HTTP] --> A[app :3000]
    A --> D[(db postgis)]
    A --> M[(minio)]
    C[jobs-cron / GitHub Runner] --> A
  end
  S -- pg_dump / pg_restore --> D
  SS -- rclone mirror --> M
```

| Phase | Wann | Was |
|---|---|---|
| 0 | Wochen vorher | Image bauen, Stack anlegen, Probelauf mit Testkopie |
| 1 | Tage vorher | Blobs vorab spiegeln (läuft im Betrieb, wiederholbar) |
| 2 | Wartungsfenster | Schreibzugriffe stoppen, finaler Dump + Restore, Blob-Delta, App starten |
| 3 | direkt danach | DNS/Tunnel umstellen, Funktionstest, Jobs/Strava prüfen |
| 4 | 2–4 Wochen später | Vercel/Supabase abbauen (Rollback-Reserve) |

## 1. Voraussetzungen

- [ ] Zugang: Supabase-Projekt (Dashboard, Datenbankpasswort), Vercel-Projekt (Env-Variablen lesbar), Cloudflare (DNS + Zero Trust),
  GitHub-Repo, SSH `homeserver`, Portainer.
- [ ] Tools auf dem PC: Docker (oder `pg_dump`/`pg_restore`/`psql` ≥ Server-Version von Supabase **und** `rclone`), PowerShell, `gh`.
- [ ] Env-Datei `.env.supabase.local` (nicht im Repo, `.gitignore` deckt `.env*` ab) mit den Werten der Cloud-Installation:
  ```
  DATABASE_URL_MIGRATE=postgres://postgres.<projekt-ref>:<passwort>@aws-0-<region>.pooler.supabase.com:5432/postgres
  S3_ENDPOINT=https://<projekt-ref>.supabase.co/storage/v1/s3
  S3_REGION=<region, z. B. eu-central-1>
  S3_BUCKET=<bucket>
  S3_ACCESS_KEY_ID=…
  S3_SECRET_ACCESS_KEY=…
  S3_FORCE_PATH_STYLE=true
  ```
  `DATABASE_URL_MIGRATE` ist der **Session-Pooler** (Port 5432, Benutzer `postgres.<ref>`), den die Skripte bevorzugen. Die
  Direktverbindung `db.<ref>.supabase.co` ist nur per IPv6 erreichbar; der Transaktions-Pooler (Port 6543, `DATABASE_URL`
  der App) ist für `pg_dump` ungeeignet.
- [ ] Alle Vercel-Env-Variablen notiert (Dashboard → Settings → Environment Variables), insbesondere die unveränderlich zu
  übernehmenden (siehe [Tabelle](#umgebungsvariablen-alt--neu)).

## 2. Docker-Image (GHCR)

Der Workflow [`.github/workflows/docker.yml`](../.github/workflows/docker.yml) baut zwei Images und veröffentlicht sie in GHCR:

| Image | Dockerfile-Ziel | Inhalt |
|---|---|---|
| `ghcr.io/<owner>/tourenbuch` | `runner` | Next.js standalone (Node 24 Alpine, Port 3000), inkl. `data/*.json.gz` (Gipfel-/Hüttenkatalog, per `outputFileTracingIncludes` mitgetragen) |
| `ghcr.io/<owner>/tourenbuch-migrate` | `migrator` | einmaliger Drizzle-Migrationslauf (`tsx scripts/migrate.ts`) |

Der Workflow ist **nicht aktiv, bis du ihn auslöst**: Trigger sind nur `workflow_dispatch` und Tags `v*`, nicht jeder Push.
Er braucht keine eigenen Secrets (Anmeldung per `GITHUB_TOKEN`, `permissions: packages: write`). Es gibt also nichts
einzurichten außer:

1. Starten: `gh workflow run docker.yml` (oder Tag `v1.0.0` pushen). Plattform ist `linux/amd64` (Fujitsu ESPRIMO Q7010).
2. Das Paket ist anfangs **privat**. Auf CT 102 entweder einmalig anmelden
   (`echo $PAT | docker login ghcr.io -u <user> --password-stdin`, PAT mit `read:packages`) oder die Pakete in den
   GitHub-Paketeinstellungen auf öffentlich stellen (Image enthält keine Secrets, aber auch Katalogdaten – privat bevorzugt).
3. Probe lokal ohne GHCR: `docker build -t tourenbuch:local .` und `docker build --target migrator -t tourenbuch-migrate:local .`.

## 3. Stack auf dem Homeserver anlegen (Probelauf)

Details: [`deploy/homeserver/README.md`](../deploy/homeserver/README.md).

1. In Portainer einen Stack `tourenbuch` mit [`deploy/homeserver/docker-compose.yml`](../deploy/homeserver/docker-compose.yml)
   anlegen. Variablen aus [`.env.example`](../deploy/homeserver/.env.example) eintragen. Für den **Probelauf** zunächst
   `APP_URL=http://192.168.0.74:3000` (LAN, kein Tunnel) und neue Test-Passwörter; die Werte `AUTH_SECRET`, `STRAVA_TOKEN_KEY`
   aus Vercel jetzt schon verwenden.
2. `db`, `minio`, `minio-init`, `migrate` starten und `app` wird `healthy`. Da die DB leer ist, legt `migrate` das
   komplette Schema an (Drizzle-Migrationen inkl. `CREATE EXTENSION postgis`). **Vor dem echten Restore** diese leere
   Datenbank wieder löschen, weil `db-restore.ps1` ein leeres Ziel erwartet (siehe [3.1](#31-leeres-ziel-herstellen)).
3. Zum Üben jetzt Abschnitte 4 und 5 mit einer Kopie der Produktionsdaten durchspielen, App im LAN testen
   (Magic-Link-Mail geht an `APP_URL`, also an die LAN-Adresse), danach das Probeziel verwerfen.

### 3.1 Leeres Ziel herstellen

Entweder nur die Datenvolumes des **eigenen** Stacks verwerfen (`docker compose down -v` bzw. in Portainer Stack löschen
und Volumes `tourenbuch_db-data`/`tourenbuch_minio-data` entfernen – niemals `docker volume prune`/`system prune --volumes` in
CT 102, das löscht Daten anderer gestoppter Stacks) oder nur die DB neu anlegen:

```bash
docker exec tourenbuch_db sh -c 'dropdb -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
```

Die App vorher stoppen (`docker stop tourenbuch_app`), sonst hält sie Verbindungen offen. Bei einer *frischen* Installation ohne
Probelauf entfällt das; dann den Stack erst nach dem Restore (Abschnitt 5) vollständig hochfahren: `docker compose up -d db`.

## 4. Blobs spiegeln (Supabase Storage → MinIO)

Objekte liegen im Bucket `S3_BUCKET` unter dem Schlüssel-Schema aus `lib/storage/keys.ts`:

| Schlüssel | Inhalt |
|---|---|
| `tours/<tourId>/track.gpx.gz` | GPX-Track (gzip), referenziert von `tours.gpx_key` |
| `tours/<tourId>/photos/<photoId>` | Foto (WebP/JPEG), referenziert von `tour_photos` |

Die Schlüssel stehen in der Datenbank (`gpx_key`, Foto-IDs) und bleiben beim Umzug **unverändert** – es muss nichts in der DB
umgeschrieben werden. Die App liefert Blobs serverseitig aus; `S3_ENDPOINT` ist nirgends im Browser sichtbar.

**Treiber: MinIO (empfohlen).** `STORAGE_DRIVER=s3` bleibt, nur Endpoint und Zugang ändern sich. Der Dateisystem-Treiber
(`STORAGE_DRIVER=fs`, `STORAGE_FS_DIR`) geht ebenfalls, speichert den Content-Type aber in Sidecar-Dateien
`<key>.contenttype`, die beim Spiegeln von S3 nicht entstehen – daher nur nehmen, wenn du sie nachträglich erzeugst.

MinIO ist nur an `127.0.0.1` des CT gebunden. Zwei Wege für das Spiegeln:

**A. Auf dem Homeserver (CT 102), im Docker-Netz des Stacks** – kein offener Port nötig. `scripts/blob-mirror.ps1` ist
PowerShell; auf dem CT stattdessen direkt `rclone` per Docker (Env-Dateien `src.env`/`dst.env` mit den `RCLONE_CONFIG_*`-Werten
oder Aliase mit `mc`):

```bash
docker run --rm --network tourenbuch_default \
  -e RCLONE_CONFIG_SRC_TYPE=s3 -e RCLONE_CONFIG_SRC_PROVIDER=Other -e RCLONE_CONFIG_SRC_ENDPOINT -e RCLONE_CONFIG_SRC_REGION \
  -e RCLONE_CONFIG_SRC_ACCESS_KEY_ID -e RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY -e RCLONE_CONFIG_SRC_FORCE_PATH_STYLE=true \
  -e RCLONE_CONFIG_DST_TYPE=s3 -e RCLONE_CONFIG_DST_PROVIDER=Other -e RCLONE_CONFIG_DST_ENDPOINT=http://minio:9000 \
  -e RCLONE_CONFIG_DST_ACCESS_KEY_ID -e RCLONE_CONFIG_DST_SECRET_ACCESS_KEY -e RCLONE_CONFIG_DST_FORCE_PATH_STYLE=true \
  rclone/rclone copy SRC:<supabase-bucket> DST:tourenbuch --progress
```

(Die Variablen vorher mit `export` aus einer privaten Datei setzen; Werte nicht in den Shell-Verlauf schreiben.)

**B. Vom PC mit Skript** – MinIO vorübergehend per SSH-Tunnel erreichbar machen (`ssh -L 9000:127.0.0.1:9000 …` zum CT;
Hostname `homeserver` ist der Proxmox-Host, CT 102 erreichst du über `pct exec`, daher ggf. `MINIO_BIND` kurz auf die
LAN-IP des CT setzen) und die Ziel-Env-Datei `.env.homeserver.local` anlegen (`S3_ENDPOINT=http://localhost:9000`,
`S3_BUCKET=tourenbuch`, App-Zugang aus `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` des Stacks, `S3_FORCE_PATH_STYLE=true`):

```powershell
./scripts/blob-mirror.ps1 -SrcEnv .env.supabase.local -DstEnv .env.homeserver.local -DryRun   # Trockenlauf
./scripts/blob-mirror.ps1 -SrcEnv .env.supabase.local -DstEnv .env.homeserver.local            # kopieren (wiederholbar)
./scripts/blob-mirror.ps1 -SrcEnv .env.supabase.local -DstEnv .env.homeserver.local -Mode check # Vergleich
```

`copy` löscht im Ziel nichts und kann beliebig oft laufen: einmal vorab (Phase 1, im laufenden Betrieb), einmal im
Wartungsfenster als Delta. Mit `mc` ginge dasselbe: `mc alias set src … && mc alias set dst … && mc mirror src/<bucket> dst/tourenbuch`.
Schlüssel mit unerlaubten Zeichen gibt es nicht (nur `[A-Za-z0-9._-]` und `/`).

Alles im MinIO-Bucket gehört der App; der von `minio-init` angelegte Benutzer darf nur auf `S3_BUCKET` zugreifen.

## 5. Datenbank: Dump aus Supabase und Restore

### 5.1 Was gesichert wird

`scripts/db-dump.ps1` sichert **nur die eigenen Schemas** `public` (App-Tabellen, Enums) und `drizzle` (Migrationsjournal
`__drizzle_migrations`), im Custom-Format, ohne Eigentümer und Rechte (`--no-owner --no-privileges`). Nicht gesichert werden
Supabase-interne Schemas (`auth`, `storage`, `realtime`, `extensions`, `vault`, …) – die App nutzt sie nicht (Auth.js liegt
in `public.users/accounts/sessions/verification_tokens`).

**Extensions:** Der Dump enthält weder `CREATE EXTENSION postgis` noch PostGIS-Funktionen/`spatial_ref_sys` (Eigentum der
Extension, von `pg_dump -n` übergangen). `db-restore.ps1` legt PostGIS im Ziel selbst an (`CREATE EXTENSION IF NOT EXISTS postgis`)
– das Ziel-Image `postgis/postgis` bringt die Extension mit. Weitere Extensions nutzt das Schema nicht (`pgcrypto` ist
nicht nötig, `gen_random_uuid()` ist seit Postgres 13 eingebaut).

### 5.2 Vorab prüfen (Quelle)

Gegen Supabase im SQL-Editor oder mit `psql`:

```sql
select extname, extversion, extnamespace::regnamespace from pg_extension where extname = 'postgis';
select version();
```

- **`extnamespace` = `public`** (Normalfall, weil `drizzle/0000_enable_postgis.sql` die Extension im ersten Schema des
  `search_path` anlegt): nichts weiter zu tun.
- **`extnamespace` = `extensions`** (PostGIS wurde über das Supabase-Dashboard aktiviert): Der Dump führt Spalten als
  `extensions.geography(Point,4326)`. Dann beim Restore `-PostgisSchema extensions` angeben (legt Schema und Extension dort an und
  setzt den `search_path` der Zieldatenbank auf `public, extensions`). Mit dem Skript getestet.
- Postgres-Hauptversion: Der Client muss mindestens so neu sein wie der Server. Das Skript nutzt `postgis/postgis:17-3.5`
  (pg_dump 17); Ziel ist ebenfalls 17. Läuft Supabase noch auf 15, ist das unkritisch (Restore in eine neuere Version geht).

### 5.3 Dump

```powershell
./scripts/db-dump.ps1                      # liest .env.supabase.local, schreibt backups/tourenbuch-<JJJJMMTT-HHmmss>.dump
```

Ergebnis: `backups/tourenbuch-<datum>.dump` und `backups/tourenbuch-<datum>.counts.tsv` (Zeilenzahl je Tabelle der Quelle).
`backups/` ist in `.gitignore`. Das Skript gibt nur Host/Port/Datenbankname und die Dateinamen aus, nie Zugangsdaten
(die URL geht per Umgebungsvariable an `pg_dump`). Der Dump enthält **alle Nutzerdaten**: nach dem Umzug sicher löschen.

Der Dump läuft im Wartungsfenster (Phase 2) und einmal vorab zum Üben (Probelauf). Größe: Die Free-Datenbank ist < 500 MB;
`gzip`-komprimiert meist wenige MB bis zweistellige MB.

### 5.4 Restore

Ziel: leere Datenbank mit Schema `public`, noch **keine Migrationen** ausgeführt (der Dump bringt die Migrationstabelle mit).

**Weg 1 – Skript vom PC** (setzt voraus, dass die DB vom PC erreichbar ist: in der Stack-`.env` kurz `DB_BIND=0.0.0.0`,
nur im LAN, danach wieder `127.0.0.1`; Stack-Update nötig = Neustart `db`):

```powershell
# .env.homeserver.local: DATABASE_URL=postgres://tourenbuch:<pw>@192.168.0.74:5432/tourenbuch
./scripts/db-restore.ps1 -EnvFile .env.homeserver.local            # neuester Dump aus backups/
./scripts/db-restore.ps1 -EnvFile .env.homeserver.local -DumpFile backups\tourenbuch-20261215-120000.dump
./scripts/db-restore.ps1 -EnvFile .env.homeserver.local -Clean -Confirm   # Ziel überschreiben (löscht Daten dort!)
```

Das Skript (1) legt PostGIS an, (2) filtert `CREATE SCHEMA public` aus dem Inhaltsverzeichnis (existiert im Ziel schon), (3)
stellt mit `pg_restore --exit-on-error` wieder her, (4) vergleicht die Zeilenzahlen mit `*.counts.tsv` (Exit-Code 2 bei
Abweichung). Bricht der Restore ab, ist das Ziel halb gefüllt: Datenbank neu anlegen (siehe 3.1) und wiederholen.

**Weg 2 – direkt auf dem CT (kein offener DB-Port):** Dump per `scp` auf den Host und mit `pct push 102 <datei> /root/`
in den CT kopieren (Temp-Dateien danach löschen), dann:

```bash
docker cp /root/tourenbuch-<datum>.dump tourenbuch_db:/tmp/t.dump
docker exec tourenbuch_db sh -c '
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS postgis" &&
  pg_restore -l /tmp/t.dump | grep -v -E "^[0-9]+; [0-9]+ [0-9]+ (SCHEMA - public |COMMENT - SCHEMA public )" > /tmp/t.list &&
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error -L /tmp/t.list /tmp/t.dump'
docker exec tourenbuch_db rm /tmp/t.dump /tmp/t.list
```

### 5.5 Nach dem Restore

```sql
-- Zeilenzahlen mit counts.tsv vergleichen, Geometrien prüfen
select count(*), count(track), count(start_point) from tours;
select postgis_full_version();
select state, count(*) from jobs group by 1;
```

Dann die App starten (`docker start tourenbuch_app` bzw. Stack hochfahren). `migrate` läuft vor `app` und ist ein
No-op, weil alle Migrationen im mitkopierten Journal stehen; spätere App-Versionen migrieren automatisch beim Stack-Update.

## 6. Umgebungsvariablen (alt → neu)

Werte der Spalte „neu“ stehen in der Stack-`.env` (Portainer). **Fett** = muss exakt dem bisherigen Wert entsprechen.

| Variable | alt (Vercel) | neu (Homeserver) |
|---|---|---|
| `APP_URL` | `https://tourenbuch.tmodenbach.de` | **gleich** (Domain bleibt) |
| `DATABASE_URL` | Supabase Transaktions-Pooler `…pooler.supabase.com:6543/postgres` | `postgres://<user>:<pw>@db:5432/<db>` (im Compose aus `POSTGRES_*` gebaut) |
| `DATABASE_URL_MIGRATE` | nur lokal (`.env.supabase.local`, Session-Pooler) | entfällt im Stack; für Skripte lokal setzen |
| `AUTH_SECRET` | **Vercel-Wert** | **gleich** |
| `AUTH_TRUST_HOST` | `true` | `true` (im Compose fest) |
| `TRUST_CF_IP` / `TRUST_PROXY_IP` | – (Vercel setzt `VERCEL` automatisch) | **`TRUST_CF_IP=1`** (nur über Cloudflare Tunnel erreichbar) oder `TRUST_PROXY_IP=1` (eigener Reverse Proxy setzt `x-real-ip`); sonst ist die Client-IP für Rate-Limits „unknown“ |
| `STRAVA_TOKEN_KEY` | **Vercel-Wert (oder leer)** | **gleich** (leer bleibt leer, dann leitet sich der Schlüssel aus `AUTH_SECRET` ab) |
| `STORAGE_DRIVER` | `s3` | `s3` |
| `S3_ENDPOINT` | `https://<ref>.supabase.co/storage/v1/s3` | `http://minio:9000` |
| `S3_REGION` | z. B. `eu-central-1` | `us-east-1` (MinIO ignoriert die Region) |
| `S3_BUCKET` | Supabase-Bucket | `tourenbuch` (frei wählbar, muss zu `minio-init` passen) |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | Supabase-S3-Schlüssel | **neu** (vom Stack bei `minio-init` angelegt, nicht die Root-Werte) |
| `S3_FORCE_PATH_STYLE` | `true` | `true` |
| `SMTP_HOST`/`PORT`/`SECURE`/`USER`/`PASSWORD`, `EMAIL_FROM` | Brevo SMTP | **gleich** (Brevo bleibt; Absenderdomain unverändert, daher kein neues SPF/DKIM) |
| `JOBS_SECRET` | Vercel + GitHub-Secret | **gleich** (bleibt `JOBS_SECRET` im GitHub-Repo, wenn GitHub-Actions weiter genutzt werden) |
| `ADMIN_EMAIL` | nur für `db:seed-admin` | unnötig nach Restore (Admin steckt in `users.is_admin`) |
| `STRAVA_CLIENT_ID` / `STRAVA_CLIENT_SECRET` | Vercel | **gleich** |
| `STRAVA_WEBHOOK_VERIFY_TOKEN`, `STRAVA_WEBHOOK_SUBSCRIPTION_ID` | Vercel | **gleich** |
| `HUTRES_BASE_URL` | optional | gleich |
| `DATABASE_POOL_MAX` | optional | optional (Standard 5) |
| `POSTGRES_USER/PASSWORD/DB`, `MINIO_ROOT_*` | – | neu, nur im Stack |
| `APP_PORT`, `TOURENBUCH_IMAGE`, … | – | nur Stack |

## 7. Cloudflare Tunnel (nur HTTP)

- Ein öffentlicher Hostname des Tunnels (`tourenbuch.tmodenbach.de`) zeigt auf **`http://<CT-IP>:3000`** (bzw. `http://app:3000`,
  wenn `cloudflared` im selben Stack läuft). Läuft auf dem Homeserver bereits ein Tunnel in einem anderen Stack, dort einen
  weiteren Public Hostname eintragen (Ziel `http://192.168.0.74:3000`); sonst Profil `tunnel` (Token in
  `CLOUDFLARE_TUNNEL_TOKEN`) nutzen.
- **Keine** TCP-/SSH-Dienste, **kein** Tunnel zu Postgres (5432) oder MinIO (9000/9001). Beide sind nur im Stack-Netz bzw. auf
  `127.0.0.1` erreichbar.
- DNS: Der bestehende CNAME für die Domain zeigt auf Vercel. Beim Anlegen des Public Hostnames Cloudflare den
  Eintrag überschreiben lassen bzw. den alten CNAME vorher löschen (notieren: Ziel `cname.vercel-dns.com` o. Ä.,
  für den Rollback). TTL vorher auf 60 s setzen, wenn der Eintrag *DNS only* ist; ein proxied Eintrag wirkt sofort.
- Das TLS-Zertifikat erledigt Cloudflare. `AUTH_TRUST_HOST=true` ist gesetzt, damit Auth.js hinter dem Tunnel den
  `Host`/`X-Forwarded-*`-Headern vertraut; `APP_URL` muss `https://…` sein (Session-Cookie `__Secure-authjs.session-token`).
- `TRUST_CF_IP=1` setzen: Rate-Limits der Share-Links und des Logins nutzen dann `cf-connecting-ip`. Nur setzen, wenn die App ausschließlich über den Tunnel erreichbar ist. Hinter einem eigenen Reverse Proxy stattdessen `TRUST_PROXY_IP=1` (der Proxy muss `x-real-ip` selbst setzen/überschreiben).
- Cloudflare-WAF/Rate-Limiting nicht auf `/api/strava/webhook` und `/api/jobs/run` anwenden (Strava erwartet Antwort < 2 s).

## 8. Jobs

Die App hat keinen internen Scheduler; `POST /api/jobs/run` (Bearer `JOBS_SECRET`) arbeitet Jobs ab und legt wiederkehrende
an. Es genügt alle 15 min **ein** Auslöser:

| Variante | Einrichtung | Hinweis |
|---|---|---|
| **A. GitHub Actions bleibt** | nichts ändern: `jobs.yml` (Self-hosted-Runner `homeserver-tourenbuch` in CT 103) und `jobs-fallback.yml` rufen `$APP_URL/api/jobs/run` über die öffentliche Tunnel-URL auf. Secrets `APP_URL`, `JOBS_SECRET` bleiben gleich. | Kein Eingriff am Cutover nötig; der Fallback meldet per Mail, wenn der Runner ausfällt. Läuft über Cloudflare → Tunnel (kleine Abhängigkeit vom Internet). |
| **B. interner Cron-Container** | Stack-Profil `cron` (`COMPOSE_PROFILES=cron`): `jobs-cron` ruft `http://app:3000/api/jobs/run` auf (Intervall `JOBS_INTERVAL_SECONDS`, Standard 900). | Unabhängig von GitHub/Cloudflare. **Dann `jobs.yml` und `jobs-fallback.yml` deaktivieren** (`gh workflow disable jobs.yml`, `gh workflow disable jobs-fallback.yml`), sonst meldet der Fallback alle 2 h einen Ausfall des (nicht mehr genutzten) Runners per Mail. |

**Entscheidung (Dez. 2026): Variante B.** GitHub führt `schedule`-Workflows unter Last verzögert oder gar nicht aus; `jobs.yml` lief am 16./17.12. nur ca. 4× am Tag statt alle 15 min, der Fallback meldete deshalb mehrfach "Runner ohne Lauf" (die Arbeit lief über den Ersatzaufruf weiter). Umstellung: Profil `cron` im Stack aktivieren (Portainer: `COMPOSE_PROFILES` um `cron` ergänzen), Log prüfen (`docker logs --tail 20 tourenbuch_jobs_cron` zeigt alle 15 min `{"ok":true,…}`), **erst danach** `gh workflow disable jobs.yml jobs-fallback.yml`. Ausfallwarnung stattdessen per Uptime-Kuma-Check auf `/api/health`.

Parallele Auslöser sind unschädlich (`FOR UPDATE SKIP LOCKED`), aber unnötig. Der Keep-alive-`select 1` gegen Supabase im
Runner-Endpunkt ist ohne Supabase wirkungslos, schadet aber nicht. Während des Umzugs (Phase 2) **alle Auslöser anhalten**
(`gh workflow disable jobs.yml jobs-fallback.yml`, Wiedereinschalten nach dem Cutover bzw. bei Variante B nicht).

## 9. Strava und Mail

- **Strava**: Die Callback-Domain (Host von `APP_URL`) ändert sich nicht, die Webhook-Subscription zeigt auf
  `$APP_URL/api/strava/webhook` und bleibt gültig – **nichts neu anlegen**. Wichtig sind unveränderte
  `STRAVA_CLIENT_ID/SECRET`, `STRAVA_WEBHOOK_VERIFY_TOKEN` und `STRAVA_TOKEN_KEY`/`AUTH_SECRET` (sonst sind alle
  gespeicherten Tokens unlesbar und jeder muss neu verbinden). Prüfen mit `npx tsx scripts/strava-subscribe.ts --list` (Produktionswerte,
  `ENV_FILE=…`). Während der Downtime gesendete Webhook-Ereignisse können verloren gehen; Aktivitäten lassen sich im
  Strava-Eingang über den Backfill nachladen.
- **Mail (Brevo SMTP)**: unverändert, nur Variablen übernehmen. Der Homeserver braucht ausgehend Port 587 (STARTTLS,
  `SMTP_SECURE=false`) bzw. 465 (`SMTP_SECURE=true`). Test: Magic-Link an die Admin-Adresse.

## 10. Wartungsfenster (Cutover)

Voraussetzung: Probelauf (Abschnitt 3) erfolgreich, Blobs vorab gespiegelt (Phase 1), Stack mit finalen Werten vorbereitet
(`APP_URL` = Produktionsdomain), `app` zunächst **gestoppt**.

1. [ ] Nutzer informieren (max. 5 Personen), Zeitfenster nicht Sa 04:00 / So 03:00–05:00.
2. [ ] CT 102 sichern: `vzdump 102 --storage nas-backup --mode snapshot --compress zstd` (nur nach Freigabe).
3. [ ] Job-Auslöser anhalten: `gh workflow disable jobs.yml`, `gh workflow disable jobs-fallback.yml`; in Supabase prüfen, dass
   keine Jobs laufen: `select state, count(*) from jobs group by 1;` (`running` sollte 0 sein; hängende Jobs holt die Queue
   nach dem Lock-Timeout selbst zurück).
4. [ ] **Schreibstopp:** Vercel-Deployment pausieren bzw. Domain im Vercel-Projekt entfernen (oder Produktions-Env-Variable
   `DATABASE_URL` auf einen ungültigen Wert und neu deployen). Ab hier keine neuen Daten in Supabase.
5. [ ] `./scripts/db-dump.ps1` (Abschnitt 5.3), Dateinamen notieren.
6. [ ] Leeres Ziel sicherstellen (3.1), `./scripts/db-restore.ps1 …` (5.4); Zeilenzahlen müssen übereinstimmen.
7. [ ] `./scripts/blob-mirror.ps1 … ` (Delta) und `-Mode check` → „0 differences“.
8. [ ] `app` starten, `curl -fsS http://<CT-IP>:3000/api/health` → `{"ok":true}`, im LAN `/login` laden.
9. [ ] **DNS/Tunnel umstellen** (Abschnitt 7): alter CNAME → Tunnel-Public-Hostname.
10. [ ] Funktionstest (Checkliste unten). Erst dann `gh workflow enable jobs.yml jobs-fallback.yml` (Variante A) bzw. Profil `cron` starten (B).
11. [ ] Nutzer informieren.

**Downtime-Abschätzung** (bei < 500 MB Datenbank, wenigen hundert MB Fotos, Gigabit-LAN, ~50 Mbit/s Upload):

| Schritt | Dauer |
|---|---|
| Schreibstopp bis Dump fertig | 2–5 min |
| Restore + Zeilenzahlen-Vergleich | 2–5 min |
| Blob-Delta (nach Vorab-Spiegelung nur Änderungen) | 1–3 min |
| App starten + Health | 1 min |
| DNS-/Tunnel-Umschaltung (proxied: Sekunden, DNS-only: TTL) | 1–5 min |
| Funktionstest | 5–10 min |
| **Gesamt (Lesen und Schreiben nicht möglich)** | **ca. 15–30 min, eingeplant 60 min** |

Der Probelauf liefert die echten Zahlen; die Dauer von Dump/Restore skaliert mit der DB-Größe, der Blob-Delta mit den Fotos
seit dem Vorab-Spiegeln. Die Erstspiegelung selbst gehört nicht ins Fenster.

## 11. Checkliste

**Vor dem Umzug**

- [ ] Docker-Workflow gelaufen, beide Images in GHCR, `docker pull` auf CT 102 funktioniert
- [ ] `.env.supabase.local` und `.env.homeserver.local` angelegt (nicht committen)
- [ ] Alle Vercel-Env-Werte notiert; `AUTH_SECRET`, `STRAVA_TOKEN_KEY`, `JOBS_SECRET`, Strava- und SMTP-Werte in die Stack-`.env` übernommen
- [ ] Probelauf: Dump → Restore → Blobs → LAN-Login → Foto und GPX einer bestehenden Tour sichtbar
- [ ] Cloudflare-Tunnel-Hostname vorbereitet, alter DNS-Eintrag notiert
- [ ] vzdump von CT 102 vorhanden; Supabase-Projekt und Vercel-Deployment bleiben unangetastet bestehen (Rollback)
- [ ] Fenster mit den Nutzern abgestimmt

**Nach dem Umzug**

- [ ] `https://<domain>/api/health` → 200; bestehende Session bleibt eingeloggt (gleiches `AUTH_SECRET`/Sessions-Tabelle)
- [ ] Magic-Link-Login einer zweiten Person per Brevo-Mail funktioniert; Einladung verschicken geht
- [ ] Tour öffnen: Karte, Höhenprofil, Fotos (MinIO) und GPX-Export; neue Tour mit GPX-Upload und Foto speichern
- [ ] Gipfel-/Hüttenkatalog sichtbar (Dateien `data/*.json.gz` im Image)
- [ ] `POST /api/jobs/run` mit Bearer-Token → `{"ok":true,…}`; Job-Auslöser wieder aktiv, erster Lauf grün
- [ ] Strava: Verbindung ohne Neuverbinden aktiv, `strava-subscribe.ts --list` zeigt die Subscription, Test-Webhook (neue Aktivität) kommt an
- [ ] Zeilenzahlen und Blob-Check dokumentiert, Dump-Dateien an sicherem Ort (NAS) oder gelöscht
- [ ] Monitoring: Uptime-Kuma-Eintrag auf `/api/health`; Stack-Compose zurück ins Homeserver-Repo (`stacks/tourenbuch/`) und Doku/`offene-punkte.md` pflegen
- [ ] Vercel-Domain entfernt, nach Rollback-Frist Vercel-Projekt und Supabase-Projekt löschen; `DATABASE_URL`-Secrets in Vercel widerrufen

## 12. Rollback

Solange Vercel und Supabase unverändert bestehen, ist der Rückweg billig.

| Situation | Maßnahme |
|---|---|
| Fehler **vor** der DNS-Umschaltung | Vercel-Domain/Env wiederherstellen, Job-Workflows wieder aktivieren, Homeserver-Stack stoppen. Keine Daten verloren, da Supabase bis dahin die Quelle blieb. |
| Fehler **nach** der Umschaltung, noch keine relevanten neuen Daten | DNS-CNAME auf Vercel zurück (notierter Wert), Domain im Vercel-Projekt wieder zuweisen, Workflows aktivieren. |
| Fehler nach der Umschaltung, **neue Daten** auf dem Homeserver | Zuerst Schreibzugriff stoppen, `pg_dump` vom Homeserver ziehen (`docker exec tourenbuch_db pg_dump -Fc …`) und mit `db-restore.ps1 -EnvFile .env.supabase.local -Clean -Confirm` in Supabase einspielen, Blobs mit vertauschten Rollen spiegeln (`blob-mirror.ps1 -SrcEnv .env.homeserver.local -DstEnv .env.supabase.local`), dann DNS zurück. |

Aufpassen: Ein **Supabase-Free-Projekt wird nach 7 Tagen ohne Aktivität pausiert** (der Keep-alive lief über den Job-Runner,
der nach dem Umzug nicht mehr auf Supabase zeigt). Für eine Rollback-Reserve von mehreren Wochen ab und zu im Dashboard „Restore“
bzw. eine Abfrage senden. Pausierte Projekte bleiben eine begrenzte Zeit wiederherstellbar; nicht darauf verlassen, sondern
vor dem Löschen einen letzten Dump archivieren.

## 13. Bekannte Fallstricke

- **geography/PostGIS-Version.** Supabase liefert eine PostGIS-3.3/3.4, das Ziel-Image 3.5.2. Daten und Spaltentypen
  (`geography(LineString,4326)`, `geography(Point,4326)`) sind kompatibel; PostGIS wird im Ziel angelegt, nicht aus dem Dump
  übernommen. Liegt PostGIS bei Supabase im Schema `extensions`, scheitert der Restore ohne `-PostgisSchema extensions`
  (siehe 5.2). Nach einem späteren Image-Update (`postgis/postgis:17-3.x`) einmal
  `ALTER EXTENSION postgis UPDATE;` ausführen; ein Hauptversionssprung von Postgres geht nur per Dump/Restore.
- **`AUTH_SECRET` muss gleich bleiben.** Die Sitzungen sind Datenbank-Sessions (Tabelle `sessions`, `strategy: "database"`) und
  überleben den Umzug mit der Tabelle; das Secret braucht Auth.js zusätzlich für CSRF-Cookies und das Hashen der
  Magic-Link-Token (offene Links werden bei neuem Secret ungültig) sowie für Strava-Token-Schlüssel (siehe nächster Punkt) und
  – nur beim `fs`-Treiber – signierte Blob-URLs.
- **`STRAVA_TOKEN_KEY` bzw. `AUTH_SECRET` ändern = Strava-Tokens unlesbar.** Ist `STRAVA_TOKEN_KEY` leer, wird der Schlüssel per HKDF aus
  `AUTH_SECRET` abgeleitet. Jede Änderung zwingt alle Nutzer, Strava neu zu verbinden.
- **`rate_limits` und `jobs` sind normale Tabellen in `public`** und kommen mit dem Dump mit. Die Strava-Rate-Limits (Fenster
  `strava:15m`, `strava:day`) bleiben dadurch korrekt; offene Jobs laufen nach dem Start weiter, `running`-Jobs mit altem
  Lock werden neu eingeplant. Trotzdem vor dem Dump die Auslöser anhalten, damit kein Job während des Dumps halb
  durchläuft (z. B. Strava-Import, der Blobs schreibt).
- **Zeilenzahlen, nicht Dateigröße vergleichen.** Das Restore-Skript tut es automatisch; der Dump ist komprimiert.
- **Restore nur in leere DB.** Vorher kein `npm run db:migrate`/`migrate`-Dienst gegen das Ziel (er legt `public.*` an und der
  Restore bricht mit „already exists“ ab). Der Stack startet `app` erst nach `migrate` – für den Restore deshalb zunächst nur
  `db` hochfahren (`docker compose up -d db`) und danach den Rest.
- **Supabase-Rollen/Rechte.** Der Dump enthält keine Owner/GRANTs; alle Objekte gehören im Ziel dem Postgres-Benutzer des
  Stacks. Die App braucht nur diesen einen Benutzer.
- **MinIO-Image.** `minio/minio` liegt nicht mehr auf Docker Hub; die Vorlage nutzt wie die lokale Entwicklung den Community-Build
  `pgsty/minio`. Tag pinnen, sobald ein Stand geprüft ist.
- **Bind-Mounts im CT.** Die Vorlage nutzt nur Named Volumes (Homeserver-Konvention: Bind-Mounts nur für Ordner, CTs sind
  unprivilegiert). MinIO-Daten liegen damit auf der Root-Disk des CT 102 (120 GB, derzeit ~54 % belegt) – bei vielen Fotos Platz beobachten.
- **Service Worker/Cache.** Nach dem Umzug können Browser alte gecachte Seiten zeigen; `public/sw.js` aktualisiert sich selbst
  (`Cache-Control: no-store`). Im Zweifel einmal abmelden (leert den Offline-Cache).
- **Health-Check-Route.** `GET /api/health` ist öffentlich und gibt nur `{ok}` zurück; `proxy.ts` nimmt `/api/*` aus.
