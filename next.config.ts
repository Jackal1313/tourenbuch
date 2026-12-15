import type { NextConfig } from "next";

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
        ],
      },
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
