import Link from "next/link";
import { ArrowUpIcon, MountainIcon, RulerIcon } from "lucide-react";
import { MarkDoneDialog } from "@/components/tours/mark-done-dialog";
import type { TourListItem } from "@/lib/db/repos/tours";
import { formatKm, formatMeters } from "@/lib/format";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import { DifficultyBadge } from "./difficulty-badge";

/** Kompakte Karte einer eigenen Idee mit Knopf "Als gemacht eintragen". */
export function IdeaCard({ tour, today }: { tour: TourListItem; today: string }) {
  const peaks = tour.peaks.slice(0, 2);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-status-idea/40 bg-card p-3 text-card-foreground">
      <Link
        href={`/tours/${tour.id}`}
        className="min-w-0 flex-1 basis-56 rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <h2 className="truncate font-heading text-base font-semibold hover:underline">{tour.title}</h2>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>{TOUR_TYPE_LABELS[tour.type] ?? tour.type}</span>
          {peaks.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <MountainIcon className="size-3.5" aria-hidden />
              {peaks.map((p) => (p.ele ? `${p.name} (${p.ele} m)` : p.name)).join(", ")}
            </span>
          )}
          {tour.distanceM != null && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <RulerIcon className="size-3.5" aria-hidden />
              {formatKm(tour.distanceM)}
            </span>
          )}
          {tour.ascentM != null && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <ArrowUpIcon className="size-3.5" aria-hidden />
              {formatMeters(tour.ascentM)}
            </span>
          )}
          {tour.difficulties.map((d) => (
            <DifficultyBadge key={`${d.scale}-${d.grade}`} scale={d.scale} grade={d.grade} />
          ))}
        </div>
      </Link>
      <MarkDoneDialog tourId={tour.id} tourTitle={tour.title} today={today} defaultDate={tour.date} size="sm" variant="outline" />
    </div>
  );
}
