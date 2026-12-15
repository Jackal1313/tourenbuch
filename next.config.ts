import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone-Build fuer das Docker-Image (siehe Dockerfile).
  output: "standalone",
  // Cache Components bewusst aus: fast alle Seiten sind pro Nutzer dynamisch
  // (Session-Cookie), das haelt das Datenzugriffsmodell fuer Feature-Agents einfach.
  cacheComponents: false,
  poweredByHeader: false,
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
