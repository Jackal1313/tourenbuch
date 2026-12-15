/**
 * Parser-Canary: ruft je Beispiel-URL aus `tests/canary/urls.json` den echten URL-Import auf
 * (Netzabruf) und prueft die erwarteten Felder. Exit 1 bei jeder Abweichung.
 * Aufruf: `npm run parser:canary`. Keine Secrets, keine Datenbank.
 * Logik und Tests: `lib/importers/canary.ts`, `tests/unit/importers/canary.test.ts`.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { formatMarkdown, formatTable, parseCanaryConfig, runCanary } from "../lib/importers/canary";
import { importFromUrl } from "../lib/importers";

async function main() {
  const file = join(process.cwd(), "tests", "canary", "urls.json");
  const entries = parseCanaryConfig(JSON.parse(readFileSync(file, "utf8")));
  console.log(`Parser-Canary: ${entries.length} URLs\n`);
  const results = await runCanary(entries, { importFn: (url) => importFromUrl(url) });
  console.log(formatTable(results));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, formatMarkdown(results));
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? `\n${failed} von ${results.length} Abweichungen.` : `\nAlle ${results.length} ok.`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
