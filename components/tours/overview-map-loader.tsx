"use client";

import dynamic from "next/dynamic";
import type { MapTour } from "@/lib/db/repos/tours";

// MapLibre braucht `window`/WebGL: nur im Browser laden
const OverviewMap = dynamic(() => import("@/components/tours/overview-map").then((m) => m.OverviewMap), {
  ssr: false,
  loading: () => <div className="h-[50vh] min-h-72 w-full animate-pulse rounded-xl bg-muted" aria-hidden />,
});

/** Uebersichtskarte als Client-Insel (z. B. fuer die Touren einer Liste). */
export function OverviewMapLoader({ tours, hrefBase }: { tours: MapTour[]; hrefBase?: string }) {
  return <OverviewMap tours={tours} hrefBase={hrefBase} />;
}
