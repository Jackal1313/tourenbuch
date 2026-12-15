import type { Metadata } from "next";
import Link from "next/link";
import { WifiOffIcon } from "lucide-react";

export const metadata: Metadata = { title: "Offline" };

/** Hinweisseite des Service Workers, wenn eine Seite offline nicht verfuegbar ist (oeffentlich, ohne Daten). */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 py-20 text-center">
      <WifiOffIcon className="size-10 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-semibold">Du bist offline</h1>
      <p className="text-muted-foreground">
        Diese Seite wurde noch nicht geladen und ist ohne Verbindung nicht verfügbar. Bereits besuchte Touren und Seiten kannst du weiterhin lesen.
      </p>
      <Link href="/tours" className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
        Erneut versuchen
      </Link>
    </main>
  );
}
