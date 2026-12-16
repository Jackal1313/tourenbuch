import { ArrowDownIcon, ArrowUpIcon, ClockIcon, DownloadIcon, HouseIcon, MountainIcon, RulerIcon, StarIcon, TrendingUpIcon, UsersIcon } from "lucide-react";
import { DifficultyBadge } from "@/components/tours/difficulty-badge";
import { StatusBadge } from "@/components/tours/status-badge";
import { TourViewer } from "@/components/tours/tour-viewer";
import { WeatherCard } from "@/components/tours/weather-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateDE, formatDuration } from "@/lib/dates";
import type { PublicTourView as PublicTourData } from "@/lib/db/repos/public-share";
import { SCALES } from "@/lib/difficulty";
import { formatKm, formatMeters } from "@/lib/format";
import { HUT_STAY_KIND_LABELS, TOUR_TYPE_LABELS } from "@/lib/labels";
import { PublicPhotoGallery } from "./public-photo-gallery";

function Figure({ icon: Icon, label, value }: { icon: typeof RulerIcon; label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden /> {label}
      </dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

const ROLE_LABEL = { up: "Aufstieg", down: "Abstieg" } as const;

/**
 * Tour-Ansicht fuer Aussenstehende (Link ohne Login). Rein lesend, ohne Abhaengigkeit von Session,
 * Bearbeiten- oder Teilen-Knoepfen. Die Daten kommen bereits gefiltert aus `getPublicTour`.
 */
export function PublicTourView({ tour, token }: { tour: PublicTourData; token: string }) {
  const dateText =
    tour.date && tour.endDate && tour.endDate > tour.date
      ? `${formatDateDE(tour.date)} – ${formatDateDE(tour.endDate)}`
      : tour.date
        ? formatDateDE(tour.date)
        : null;
  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <StatusBadge status={tour.status} aborted={tour.aborted} />
          {dateText && <time className="tabular-nums">{dateText}</time>}
          <span>{dateText ? "· " : ""}{TOUR_TYPE_LABELS[tour.type] ?? tour.type}</span>
          <span>· von {tour.ownerName}</span>
        </div>
        <h1 className="text-3xl font-semibold">{tour.title}</h1>
        {tour.gpxAvailable && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <a href={`/api/s/${token}/t/${tour.id}/gpx`} download>
                <DownloadIcon aria-hidden /> GPX herunterladen
              </a>
            </Button>
          </div>
        )}
      </div>

      {tour.track && <TourViewer track={tour.track} profile={tour.profile} publicView />}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tour.distanceM != null && <Figure icon={RulerIcon} label="Strecke" value={formatKm(tour.distanceM)} />}
        {tour.ascentM != null && <Figure icon={ArrowUpIcon} label="Aufstieg" value={formatMeters(tour.ascentM)} />}
        {tour.descentM != null && <Figure icon={ArrowDownIcon} label="Abstieg" value={formatMeters(tour.descentM)} />}
        {tour.durationS != null && <Figure icon={ClockIcon} label="Dauer" value={`${formatDuration(tour.durationS)} h`} />}
        {tour.maxAltM != null && <Figure icon={TrendingUpIcon} label="Höchster Punkt" value={formatMeters(tour.maxAltM)} />}
        {tour.rating != null && <Figure icon={StarIcon} label="Bewertung" value={"★".repeat(tour.rating) + "☆".repeat(5 - tour.rating)} />}
      </dl>

      {(tour.difficulties.length > 0 || tour.peaks.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>Gipfel, Routen und Schwierigkeit</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {tour.difficulties.length > 0 && (
              <ul className="flex flex-wrap gap-3">
                {tour.difficulties.map((d) => (
                  <li key={`${d.scale}-${d.grade}`} className="flex items-center gap-2 text-sm">
                    <DifficultyBadge scale={d.scale} grade={d.grade} className="h-6 text-sm" />
                    <span className="text-muted-foreground">{SCALES[d.scale].label}</span>
                  </li>
                ))}
              </ul>
            )}
            {tour.peaks.length > 0 && (
              <ul className="space-y-2">
                {tour.peaks.map((p, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <MountainIcon className="mt-0.5 size-4 shrink-0 text-latsche" aria-hidden />
                    <div>
                      <span className="font-medium">{p.name}</span>
                      {p.ele ? <span className="ml-1.5 text-sm text-muted-foreground tabular-nums">{p.ele} m</span> : null}
                      {p.routes.length > 0 && (
                        <ul className="text-sm text-muted-foreground">
                          {p.routes.map((r, j) => (
                            <li key={j}>
                              {r.role ? `${ROLE_LABEL[r.role]}: ` : "Route: "}
                              {r.text}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {tour.huts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Hütten</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {tour.huts.map((h, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <HouseIcon className="size-4 shrink-0 text-latsche" aria-hidden />
                  <span className="font-medium">{h.name}</span>
                  {h.ele ? <span className="text-sm text-muted-foreground tabular-nums">{h.ele} m</span> : null}
                  <span className="rounded-full border px-2 text-xs text-muted-foreground">{HUT_STAY_KIND_LABELS[h.kind]}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <PublicPhotoGallery token={token} photos={tour.photos.map((p) => ({ id: p.id, caption: p.caption, hasThumb: p.hasThumb }))} />

      {tour.weather && (
        <WeatherCard tourId="" mode="stored" view={tour.weather} source={undefined} canEdit={false} autoPossible={false} />
      )}

      {tour.companions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UsersIcon className="size-5 text-glacier" aria-hidden /> Mit dabei
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-wrap gap-2" aria-label="Begleitung">
              {tour.companions.map((c, i) => (
                <li key={i} className="rounded-full border bg-accent/50 px-3 py-0.5 text-sm">
                  {c}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {tour.notes && (
        <Card>
          <CardHeader>
            <CardTitle>Notizen</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-line">{tour.notes}</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
