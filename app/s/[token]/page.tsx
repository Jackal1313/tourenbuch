import Link from "next/link";
import { notFound } from "next/navigation";
import { ClockIcon, MountainIcon, RulerIcon, ArrowUpIcon } from "lucide-react";
import { PublicTourView } from "@/components/public/public-tour-view";
import { DifficultyBadge } from "@/components/tours/difficulty-badge";
import { OverviewMapLoader } from "@/components/tours/overview-map-loader";
import { StatusBadge } from "@/components/tours/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateDE, formatDuration } from "@/lib/dates";
import { getPublicList, getPublicTour } from "@/lib/db/repos/public-share";
import { formatKm, formatMeters } from "@/lib/format";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import { requireLink } from "@/lib/public-page";

export const dynamic = "force-dynamic";

/** Oeffentliche Ansicht eines Links: Tour (direkt) oder Liste (mit Tourenkarten). */
export default async function PublicSharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await requireLink(token);

  if (link.kind === "tour") {
    const tour = link.tourId ? await getPublicTour(link, link.tourId) : null;
    if (!tour) notFound();
    return <PublicTourView tour={tour} token={token} />;
  }

  const list = await getPublicList(link);
  if (!list) notFound();
  const base = `/s/${token}/t`;
  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>Liste · von {list.ownerName}</span>
          <span>
            · {list.tours.length} {list.tours.length === 1 ? "Tour" : "Touren"}
          </span>
        </div>
        <h1 className="text-3xl font-semibold">{list.name}</h1>
        {list.description && <p className="max-w-prose whitespace-pre-line text-muted-foreground">{list.description}</p>}
      </div>

      {list.mapTours.some((t) => t.track.length >= 2 || t.start) && (
        <section aria-label="Karte der Listentouren">
          <OverviewMapLoader tours={list.mapTours} hrefBase={base} />
        </section>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Touren</CardTitle>
        </CardHeader>
        <CardContent>
          {list.tours.length === 0 ? (
            <p className="text-sm text-muted-foreground">Diese Liste ist noch leer.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2" aria-label="Touren der Liste">
              {list.tours.map((t) => (
                <li key={t.id} data-testid="public-list-tour" className="rounded-xl border bg-card p-4">
                  <div className="space-y-2">
                    <Link prefetch={false} href={`${base}/${t.id}`} className="block text-lg font-medium underline-offset-2 hover:underline">
                      {t.title}
                    </Link>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <StatusBadge status={t.status} aborted={t.aborted} />
                      {t.date && <span className="tabular-nums">{formatDateDE(t.date)}</span>}
                      <span>{TOUR_TYPE_LABELS[t.type] ?? t.type}</span>
                    </p>
                    {t.peaks.length > 0 && (
                      <p className="flex items-start gap-1.5 text-sm">
                        <MountainIcon className="mt-0.5 size-4 shrink-0 text-latsche" aria-hidden />
                        <span>{t.peaks.map((p) => p.name).join(", ")}</span>
                      </p>
                    )}
                    {t.difficulties.length > 0 && (
                      <p className="flex flex-wrap gap-1.5">
                        {t.difficulties.map((d) => (
                          <DifficultyBadge key={`${d.scale}-${d.grade}`} scale={d.scale} grade={d.grade} />
                        ))}
                      </p>
                    )}
                    <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
                      {t.distanceM != null && (
                        <span className="inline-flex items-center gap-1">
                          <RulerIcon className="size-3.5" aria-hidden /> {formatKm(t.distanceM)}
                        </span>
                      )}
                      {t.ascentM != null && (
                        <span className="inline-flex items-center gap-1">
                          <ArrowUpIcon className="size-3.5" aria-hidden /> {formatMeters(t.ascentM)}
                        </span>
                      )}
                      {t.durationS != null && (
                        <span className="inline-flex items-center gap-1">
                          <ClockIcon className="size-3.5" aria-hidden /> {formatDuration(t.durationS)} h
                        </span>
                      )}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
