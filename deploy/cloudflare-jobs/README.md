# Cloudflare-Worker `tourenbuch-jobs`

Loest alle 15 Minuten `POST https://tourenbuch.tmodenbach.de/api/jobs/run` aus. Grund: `schedule`-Workflows von GitHub
laufen unter Last verzoegert oder gar nicht (16./17.12.2026 nur ca. 4x/Tag statt alle 15 min).

## Einrichtung (einmalig)

```bash
cd deploy/cloudflare-jobs
npx wrangler login                    # oder CLOUDFLARE_API_TOKEN mit "Workers Scripts: Edit"
npx wrangler secret put JOBS_SECRET   # gleicher Wert wie in Vercel / GitHub-Secret JOBS_SECRET
npx wrangler deploy
```

Pruefen: Cloudflare-Dashboard -> Workers & Pages -> `tourenbuch-jobs` -> Logs (alle 15 min `jobs/run #1: {"ok":true,...}`)
oder `npx wrangler tail`. Fehlerhafte Laeufe erscheinen dort als Exceptions; Benachrichtigung: Dashboard -> Notifications.

## Danach

`gh workflow disable jobs.yml jobs-fallback.yml` (sonst meldet der Fallback weiter "Runner ohne Lauf").
Cloudflare-WAF/Rate-Limiting nicht auf `/api/jobs/run` anwenden.
