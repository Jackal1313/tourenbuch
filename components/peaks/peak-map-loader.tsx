"use client";

import dynamic from "next/dynamic";
import type { MapPeak } from "./peak-map";

// MapLibre braucht `window`/WebGL: nur im Browser laden
const PeakMap = dynamic(() => import("./peak-map").then((m) => m.PeakMap), {
  ssr: false,
  loading: () => <div className="h-[45vh] min-h-64 w-full animate-pulse rounded-xl bg-muted" aria-hidden />,
});

export function PeakMapLoader({ peaks, unvisitedUrl, showUnvisitedInitially }: { peaks: MapPeak[]; unvisitedUrl?: string; showUnvisitedInitially?: boolean }) {
  return <PeakMap peaks={peaks} unvisitedUrl={unvisitedUrl} showUnvisitedInitially={showUnvisitedInitially} />;
}
