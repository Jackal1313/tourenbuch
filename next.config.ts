import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** Kartenkacheln (components/tours/map-base.ts, public/sw.js). */
const TILE_HOSTS = ["https://*.tile.opentopomap.org", "https://*.tile.openstreetmap.org"];

/**
 * Content-Security-Policy. Next.js nutzt Inline-Skripte (ohne Nonce-Proxy -> 'unsafe-inline'),
 * MapLibre startet Worker aus blob:-URLs, Fotos/Vorschaubilder kommen u. a. als blob:/data: bzw.
 * von S3 (presigned) oder Import-Seiten (https:). Vorerst als Report-Only ausgeliefert, bis sie im
 * Browser mit allen Seiten (Karte, Fotos, Offline) geprueft ist; dann Header-Namen umstellen.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${TILE_HOSTS.join(" ")}${isDev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  // Standalone-Build fuer das Docker-Image (siehe Dockerfile).
  output: "standalone",
  // Cache Components bewusst aus: fast alle Seiten sind pro Nutzer dynamisch
  // (Session-Cookie), das haelt das Datenzugriffsmodell fuer Feature-Agents einfach.
  cacheComponents: false,
  poweredByHeader: false,
  // GPX/FIT-Upload bis 15 MB per Server Action.
  experimental: { serverActions: { bodySizeLimit: "16mb" } },
  // Gipfel-/Huettendaten werden zur Laufzeit per fs gelesen (lib/peaks.ts, lib/huts-osm.ts):
  // explizit in die Serverless-Bundles / den Standalone-Build aufnehmen.
  outputFileTracingIncludes: { "/**": ["./data/**/*.json.gz"] },
  // Private App: nirgends indexieren (zusaetzlich zu robots.txt), keine Einbettung in fremde Seiten.
  async headers() {
    return [
      // Service Worker nie aus dem HTTP-Cache bedienen, damit Updates sofort greifen
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "text/javascript; charset=utf-8" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Nur ueber HTTPS wirksam (Browser ignorieren den Header bei http://); ohne includeSubDomains,
          // damit andere Dienste unter derselben Domain nicht betroffen sind.
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          // Standort nur fuer die eigene Seite (Eigene Huette: "Mein Standort"), alles andere aus.
          {
            key: "Permissions-Policy",
            value: "geolocation=(self), camera=(), microphone=(), payment=(), usb=()",
          },
          { key: "Content-Security-Policy-Report-Only", value: csp },
        ],
      },
      // Geheime Freigabe-Links (Seiten und Daten): nie cachen, nie weitergeben, nie indexieren.
      // Steht nach der globalen Regel und ueberschreibt deren Referrer-Policy.
      ...["/s/:path*", "/api/s/:path*"].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      })),
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
