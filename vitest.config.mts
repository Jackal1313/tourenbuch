import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      // `server-only` wirft ausserhalb von React Server Components; in Tests neutralisieren.
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // DB-Tests laufen nur mit TEST_DATABASE_URL (siehe tests/integration/*).
    testTimeout: 20_000,
    // Integrationstests teilen sich eine Datenbank (truncate in beforeAll) -> Dateien nacheinander.
    fileParallelism: false,
  },
});
