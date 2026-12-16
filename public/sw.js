/*
 * Tourenbuch Service Worker (handgeschrieben, ohne Build-Schritt).
 *
 * - Statische Assets (/_next/static, Icons, Schriften): cache-first, unveraenderlich.
 * - Seiten (Navigationen): network-first; erfolgreiche Antworten landen im Cache "pages", offline
 *   gibt es die zuletzt besuchte Fassung, sonst die Hinweisseite /offline. Hoechstens MAX_PAGES.
 *   Dasselbe bei Serverfehlern (HTTP >= 500, z. B. Datenbank-Ausfall): gecachte Fassung, sonst die Fehlerseite.
 * - Kartenkacheln (OpenTopoMap/OSM): cache-first, hoechstens MAX_TILES Eintraege (aelteste fliegen raus).
 * - NIE gecacht: /api/* (inkl. Auth, Fotos, Blobs, Exporte, /api/s/), nicht-GET, Anmelde-/Einladungsseiten
 *   und geheime Freigabe-Links (/s/).
 * - Der Seiten-Cache enthaelt private Daten und wird beim Abmelden, bei Nutzerwechsel und auf der
 *   Anmeldeseite geleert (Nachricht { type: "clear-private-caches" } bzw. lib/offline-cache.ts).
 */
const VERSION = "v2";
const STATIC = `tb-static-${VERSION}`;
const PAGES = `tb-pages-${VERSION}`;
const TILES = `tb-tiles-${VERSION}`;
const KNOWN = [STATIC, PAGES, TILES];
const MAX_PAGES = 30;
const MAX_TILES = 150;
const OFFLINE_URL = "/offline";
const TILE_HOSTS = /^[abc]\.tile\.(opentopomap|openstreetmap)\.org$/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC)
      .then((c) => c.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("tb-") && !KNOWN.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear-private-caches") {
    event.waitUntil(caches.delete(PAGES));
  }
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/logo.svg" ||
    url.pathname === "/favicon.ico"
  );
}

function isNeverCached(url) {
  return (
    url.pathname.startsWith("/api/") ||
    url.pathname === "/s" ||
    url.pathname.startsWith("/s/") ||
    url.pathname === "/login" ||
    url.pathname.startsWith("/login/") ||
    url.pathname.startsWith("/invite/")
  );
}

async function cacheFirst(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    await cache.put(request, res.clone());
    if (max) trimLater(cacheName, max);
  }
  return res;
}

function trimLater(cacheName, max) {
  trim(cacheName, max).catch(() => {});
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(request);
    // Serverfehler (z. B. 500 der Wartungsseite bei DB-Ausfall, 502/503 vom Proxy): zuletzt
    // besuchte Fassung ausliefern, sonst die Fehlerantwort selbst durchreichen.
    if (res.status >= 500) {
      const stale = await cache.match(request);
      return stale || res;
    }
    // Nur echte 200er (keine Weiterleitungen, z. B. auf /login) ablegen
    if (res.ok && !res.redirected && res.type === "basic") {
      await cache.put(request, res.clone());
      trimLater(PAGES, MAX_PAGES);
    }
    return res;
  } catch {
    const hit = await cache.match(request);
    if (hit) return hit;
    const offline = await caches.match(OFFLINE_URL);
    return offline || new Response("Offline", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (TILE_HOSTS.test(url.hostname)) {
    event.respondWith(cacheFirst(request, TILES, MAX_TILES).catch(() => Response.error()));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (isNeverCached(url)) return;

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
  }
  // alles andere (RSC-Abrufe, Server Actions, Daten): direkt ans Netz, nie cachen
});
