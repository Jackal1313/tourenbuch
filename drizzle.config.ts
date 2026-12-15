import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  // PostGIS-eigene Tabellen/Views (spatial_ref_sys, ...) nicht verwalten
  extensionsFilters: ["postgis"],
  strict: true,
  verbose: true,
});
