"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCwIcon, WrenchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

const RETRY_MS = 15_000;

async function dbOk(): Promise<boolean> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Fehlerseite fuer alle Seiten. Fehlermeldungen von Server-Komponenten sind im Browser entfernt;
 * deshalb fragt die Seite `/api/health` ab: antwortet die DB nicht, ist es ein Wartungsfall (kein
 * Abmelden!), und die Seite laedt sich neu, sobald alles wieder laeuft.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [state, setState] = useState<"checking" | "maintenance" | "error">("checking");

  const check = useCallback(async () => {
    if (await dbOk()) {
      // DB laeuft wieder (oder war nie schuld): neu laden statt nur reset(), damit der Server neu rendert
      window.location.reload();
      return false;
    }
    setState("maintenance");
    return true;
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const loop = async () => {
      const wait = await check();
      if (!stopped && wait) timer = setTimeout(loop, RETRY_MS);
    };
    // Erster Check: laeuft die DB, war es ein anderer Fehler -> Fehlerseite statt Endlosschleife
    void (async () => {
      if (await dbOk()) setState("error");
      else void loop();
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [check]);

  if (state === "checking") return <main className="flex-1" aria-busy />;

  const maintenance = state === "maintenance";
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 py-20 text-center">
      <WrenchIcon className="size-10 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-semibold">{maintenance ? "Wartungsarbeiten" : "Da ist etwas schiefgelaufen"}</h1>
      <p className="text-muted-foreground">
        {maintenance
          ? "Das Tourenbuch ist gerade kurz nicht erreichbar. Du bist weiterhin angemeldet und deine Daten sind sicher. Die Seite lädt sich von selbst neu, sobald es wieder geht."
          : "Die Seite konnte nicht geladen werden. Bitte versuche es erneut."}
      </p>
      <Button
        onClick={() => (maintenance ? window.location.reload() : reset())}
        className="mt-2 min-h-10"
      >
        <RefreshCwIcon className="size-4" aria-hidden /> Erneut versuchen
      </Button>
    </main>
  );
}
