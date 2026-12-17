"use client";

import { MapPinIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PEAK_FOCUS_EVENT } from "./peak-map";

/** Zoomt die Gipfelkarte auf einen nicht besuchten Gipfel (die Karte steht oberhalb der Liste). */
export function FocusPeakButton({ osmId }: { osmId: number }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      title="Auf Karte zeigen"
      aria-label="Auf Karte zeigen"
      onClick={() => {
        document.getElementById("peak-map")?.scrollIntoView({ behavior: "smooth", block: "center" });
        window.dispatchEvent(new CustomEvent(PEAK_FOCUS_EVENT, { detail: osmId }));
      }}
    >
      <MapPinIcon aria-hidden />
    </Button>
  );
}
