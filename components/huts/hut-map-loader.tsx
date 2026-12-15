"use client";

import dynamic from "next/dynamic";
import type { MapHut } from "./hut-map";

// MapLibre braucht `window`/WebGL: nur im Browser laden
const HutMap = dynamic(() => import("./hut-map").then((m) => m.HutMap), {
  ssr: false,
  loading: () => <div className="h-[55vh] min-h-72 w-full animate-pulse rounded-xl bg-muted" aria-hidden />,
});

export function HutMapLoader({ huts, single = false }: { huts: MapHut[]; single?: boolean }) {
  return <HutMap huts={huts} single={single} />;
}
