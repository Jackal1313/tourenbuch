/**
 * Gesamtschema. Neue Tabellen in eine passende Datei dieses Ordners (oder neue Datei
 * + Export hier), dann `npm run db:generate` und `npm run db:migrate`.
 * Imports innerhalb von `lib/db/schema` relativ halten (drizzle-kit kennt keine `@/`-Pfade).
 */
export * from "./enums";
export * from "./auth";
export * from "./tours";
export * from "./huts";
export * from "./sharing";
export * from "./import-events";
export * from "./strava";
export * from "./jobs";
export * from "./rate-limits";
export * from "./relations";
