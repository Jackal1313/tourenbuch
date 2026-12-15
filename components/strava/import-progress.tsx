"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircleIcon } from "lucide-react";

/**
 * Fortschritt von Import und Erstbefuellung. Solange etwas laeuft, wird die Seite alle
 * paar Sekunden neu geladen (Server-Daten), damit Zaehler und Liste aktuell bleiben.
 */
export function ImportProgress({ accepted, backfillRunning }: { accepted: number; backfillRunning: boolean }) {
  const router = useRouter();
  const active = accepted > 0 || backfillRunning;

  useEffect(() => {
    if (!active) return;
    // Hoechstens ~10 Minuten automatisch aktualisieren (danach laeuft es per Cron weiter)
    let n = 0;
    const t = setInterval(() => {
      if (++n > 120) clearInterval(t);
      else router.refresh();
    }, 5000);
    return () => clearInterval(t);
  }, [active, router]);

  if (!active) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-glacier/40 bg-glacier/10 px-3 py-2 text-sm" role="status">
      <LoaderCircleIcon className="mt-0.5 size-4 shrink-0 animate-spin text-glacier" aria-hidden />
      <div>
        {accepted > 0 && (
          <p>
            {accepted} {accepted === 1 ? "Aktivität wird" : "Aktivitäten werden"} ins Tourenbuch übernommen …
          </p>
        )}
        {backfillRunning && <p>Aktivitäten werden aus Strava geladen …</p>}
        <p className="text-muted-foreground">Bei vielen Aktivitäten pausiert der Abruf wegen der Strava-Limits und läuft später weiter.</p>
      </div>
    </div>
  );
}
