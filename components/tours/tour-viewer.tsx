"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { pointAtProfileDistance, cumulativeDistances, summitPoint } from "@/lib/track-geometry";
import type { LngLat, ProfilePoint } from "@/lib/types";
import { ElevationChart } from "./elevation-chart";

// MapLibre braucht `window`/WebGL: nur im Browser laden
const TourMap = dynamic(() => import("./tour-map").then((m) => m.TourMap), {
  ssr: false,
  loading: () => <div className="h-72 w-full animate-pulse rounded-xl bg-muted sm:h-96" aria-hidden />,
});

/** Karte + Hoehenprofil; der Zeiger im Profil verschiebt einen Marker auf der Karte. */
export function TourViewer({ track, profile, publicView = false }: { track: LngLat[]; profile: ProfilePoint[] | null; publicView?: boolean }) {
  const [hoverM, setHoverM] = useState<number | null>(null);
  const cum = useMemo(() => cumulativeDistances(track), [track]);
  const summit = useMemo(() => (profile ? summitPoint(track, cum, profile) : null), [track, cum, profile]);
  const hover = useMemo(
    () => (hoverM != null && profile ? pointAtProfileDistance(track, cum, profile, hoverM) : null),
    [hoverM, track, cum, profile],
  );
  return (
    <div className="space-y-3">
      <TourMap track={track} summit={summit} hover={hover} hideBaseSwitch={publicView} />
      {profile && profile.length > 1 && <ElevationChart points={profile} onHover={setHoverM} />}
    </div>
  );
}
