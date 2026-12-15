"use client";

import dynamic from "next/dynamic";
import type { MapTour } from "@/lib/db/repos/tours";

// MapLibre braucht `window`/WebGL: nur im Browser laden
const OverviewMap = dynamic(() => import("@/components/tours/overview-map").then((m) => m.OverviewMap), {
  ssr: false,
  loading: () => <div className="h-[65vh] min-h-80 w-full animate-pulse rounded-xl bg-muted" aria-hidden />,
});

export function MapLoader({ tours }: { tours: MapTour[] }) {
  return <OverviewMap tours={tours} />;
}
