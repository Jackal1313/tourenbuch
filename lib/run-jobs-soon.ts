import "server-only";
import { after } from "next/server";
import { runJobs } from "./jobs";

/** Nach der Antwort faellige Jobs (u. a. Wetter) abarbeiten, damit Ergebnisse ohne Cron-Wartezeit erscheinen. */
export function runJobsSoon(): void {
  after(async () => {
    try {
      await runJobs({ timeBudgetMs: 15_000, batchSize: 3 });
    } catch (e) {
      console.error("[jobs] Abarbeitung nach der Antwort fehlgeschlagen", e);
    }
  });
}
