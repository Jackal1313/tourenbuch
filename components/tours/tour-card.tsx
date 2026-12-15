import Link from "next/link";
import { ArrowDownIcon, ArrowUpIcon, ClockIcon, MountainIcon, RulerIcon, StarIcon } from "lucide-react";
import { formatDateDE, formatDuration } from "@/lib/dates";
import type { TourListItem } from "@/lib/db/repos/tours";
import { formatKm, formatMeters, formatTemp } from "@/lib/format";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { DifficultyBadge } from "./difficulty-badge";
import { StatusBadge } from "./status-badge";
import { WeatherIcon } from "./weather-icon";

function Stat({ icon: Icon, children, title }: { icon: typeof RulerIcon; children: React.ReactNode; title: string }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums" title={title}>
      <Icon className="size-3.5 text-muted-foreground" aria-hidden />
      {children}
    </span>
  );
}

export function TourCard({ tour }: { tour: TourListItem }) {
  const peaks = tour.peaks.slice(0, 3);
  const dateText =
    tour.date && tour.endDate && tour.endDate > tour.date
      ? `${formatDateDE(tour.date)} – ${formatDateDE(tour.endDate)}`
      : tour.date
        ? formatDateDE(tour.date)
        : "ohne Datum";
  return (
    <Link
      href={`/tours/${tour.id}`}
      className={cn(
        "block rounded-xl border bg-card p-4 text-card-foreground transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        tour.status === "idea" && "border-status-idea/40",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <time className="tabular-nums">{dateText}</time>
            <span aria-hidden>·</span>
            <span>{TOUR_TYPE_LABELS[tour.type] ?? tour.type}</span>
            {!tour.isOwner && (
              <>
                <span aria-hidden>·</span>
                <span>von {tour.ownerName}</span>
              </>
            )}
          </div>
          <h2 className="mt-1 truncate font-heading text-lg font-semibold">{tour.title}</h2>
        </div>
        <StatusBadge status={tour.status} aborted={tour.aborted} className="shrink-0" />
      </div>

      {peaks.length > 0 && (
        <p className="mt-1 flex items-center gap-1.5 text-sm">
          <MountainIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">
            {peaks.map((p) => (p.ele ? `${p.name} (${p.ele} m)` : p.name)).join(", ")}
            {tour.peaks.length > peaks.length ? ` +${tour.peaks.length - peaks.length}` : ""}
          </span>
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
        {tour.distanceM != null && (
          <Stat icon={RulerIcon} title="Strecke">
            {formatKm(tour.distanceM)}
          </Stat>
        )}
        {tour.ascentM != null && (
          <Stat icon={ArrowUpIcon} title="Aufstieg">
            {formatMeters(tour.ascentM)}
          </Stat>
        )}
        {tour.descentM != null && (
          <Stat icon={ArrowDownIcon} title="Abstieg">
            {formatMeters(tour.descentM)}
          </Stat>
        )}
        {tour.durationS != null && (
          <Stat icon={ClockIcon} title="Dauer">
            {formatDuration(tour.durationS)} h
          </Stat>
        )}
        {tour.rating != null && (
          <Stat icon={StarIcon} title="Bewertung">
            {tour.rating}/5
          </Stat>
        )}
        {tour.weather && (
          <span className="inline-flex items-center gap-1 tabular-nums" title="Wetter am Tourtag">
            <WeatherIcon symbol={tour.weather.symbol} code={tour.weather.weatherCode} className="size-4 text-glacier" />
            {tour.weather.tempMax != null && formatTemp(tour.weather.tempMax)}
          </span>
        )}
        {tour.difficulties.length > 0 && (
          <span className="ml-auto flex flex-wrap gap-1">
            {tour.difficulties.map((d) => (
              <DifficultyBadge key={`${d.scale}-${d.grade}`} scale={d.scale} grade={d.grade} />
            ))}
          </span>
        )}
      </div>
    </Link>
  );
}
