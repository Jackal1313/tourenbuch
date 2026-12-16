import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDownIcon, ArrowUpIcon, ClockIcon, DownloadIcon, ExternalLinkIcon,HouseIcon, ListIcon, MountainIcon, PencilIcon, RulerIcon, StarIcon, TrendingUpIcon, TriangleAlertIcon } from "lucide-react";
import { AddToListPopover } from "@/components/lists/add-to-list-popover";
import { SecretLinkSection } from "@/components/share/secret-link-section";
import { ShareDialog } from "@/components/share/share-dialog";
import { CompanionsCard } from "@/components/tours/companions-card";
import { DeleteTourButton } from "@/components/tours/delete-tour-button";
import { DifficultyBadge } from "@/components/tours/difficulty-badge";
import { ChecklistCard } from "@/components/tours/checklist-card";
import { HutSuggestionsCard } from "@/components/tours/hut-suggestions-card";
import { PhotoGallery } from "@/components/tours/photo-gallery";
import { MarkDoneDialog } from "@/components/tours/mark-done-dialog";
import { StatusBadge } from "@/components/tours/status-badge";
import { TourViewer } from "@/components/tours/tour-viewer";
import { WeatherCard, weatherViewFromData, weatherViewFromRow, type WeatherView } from "@/components/tours/weather-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { berlinDate as berlinDateOf, berlinTime, formatDateDE, formatDuration, todayBerlin } from "@/lib/dates";
import { listChecklist, canUserEditChecklist } from "@/lib/db/repos/checklist";
import { listTourCompanions } from "@/lib/db/repos/companions";
import { listListsForTour, listOwnListsForTour } from "@/lib/db/repos/lists";
import { listTourPhotos } from "@/lib/db/repos/photos";
import { getInboxForTour } from "@/lib/db/repos/strava";
import { countOwnTourHutVisits, getHutSuggestions, listTourHuts } from "@/lib/db/repos/tour-huts";
import { getTourDetail } from "@/lib/db/repos/tours";
import { getWeather } from "@/lib/db/repos/weather";
import { SCALES } from "@/lib/difficulty";
import { formatKm, formatMeters } from "@/lib/format";
import { refToSlug } from "@/lib/hut-utils";
import { HUT_STAY_KIND_LABELS, TOUR_SOURCE_LABELS, TOUR_TYPE_LABELS, TOUR_VISIBILITY_LABELS } from "@/lib/labels";
import { getPeakById } from "@/lib/peaks";
import { requireUser } from "@/lib/session";
import { fetchWeather, pickWeatherLocation, selectWeatherEndpoint } from "@/lib/weather";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const user = await requireUser();
  const detail = await getTourDetail(user.id, (await params).id);
  return { title: detail?.tour.title ?? "Tour" };
}

function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Original";
  }
}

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

export default async function TourDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const detail = await getTourDetail(user.id, id);
  if (!detail) notFound();
  const { tour, peaks, difficulties, canEdit, isOwner, ownerName } = detail;

  const location = pickWeatherLocation(tour, peaks, (osmId) => getPeakById(osmId));
  const [stored, companions, memberLists, ownLists, checklist, checklistAccess, tourHuts, photos, hutSuggestions, stravaInbox] = await Promise.all([
    getWeather(tour.id),
    listTourCompanions(user.id, tour.id),
    listListsForTour(user.id, tour.id),
    isOwner ? listOwnListsForTour(user.id, tour.id) : Promise.resolve(null),
    listChecklist(user.id, tour.id),
    canUserEditChecklist(user.id, tour.id),
    listTourHuts(user.id, tour.id),
    listTourPhotos(user.id, tour.id),
    isOwner ? getHutSuggestions(user.id, tour.id) : Promise.resolve(null),
    isOwner && tour.source === "strava" ? getInboxForTour(user.id, tour.id) : Promise.resolve(null),
  ]);
  const isIdea = tour.status === "idea";

  let weatherMode: "stored" | "forecast" | "none" = "none";
  let weatherView: WeatherView | null = null;
  let emptyHint: string | undefined;
  if (isIdea) {
    if (!tour.date) emptyHint = "Mit einem Datum und einem Gipfel oder Track gibt es hier eine Vorhersage.";
    else if (!location) emptyHint = "Für die Vorhersage fehlt ein Gipfel oder ein Track.";
    else if (!selectWeatherEndpoint(tour.date)) emptyHint = "Die Vorhersage reicht höchstens 16 Tage voraus.";
    else if (tour.date < todayBerlin()) emptyHint = "Das Datum liegt in der Vergangenheit. Trage die Tour als „gemacht“ ein, um das tatsächliche Wetter zu erhalten.";
    else {
      try {
        const data = await fetchWeather(
          { lat: location.lat, lon: location.lon, elevationM: location.elevationM, date: tour.date, endDate: tour.endDate },
          (url, init) => fetch(url, { ...init, next: { revalidate: 1800 } }),
        );
        if (data) {
          weatherMode = "forecast";
          weatherView = weatherViewFromData(data);
        }
      } catch {
        emptyHint = "Die Vorhersage ist gerade nicht erreichbar.";
      }
    }
  } else if (stored && stored.source === "auto" && stored.date !== tour.date) {
    // Datum wurde geaendert, der Job holt das Wetter gerade neu: keine veralteten Werte zeigen
    emptyHint = "Das Wetter wird für das neue Datum aktualisiert. Seite gleich neu laden.";
  } else if (stored) {
    weatherMode = "stored";
    weatherView = weatherViewFromRow(stored);
  } else if (!tour.date) {
    emptyHint = "Ohne Datum kein automatisches Wetter. Du kannst es manuell eintragen.";
  } else if (!location) {
    emptyHint = "Ohne Gipfel oder Track kein automatisches Wetter. Du kannst es manuell eintragen.";
  } else {
    emptyHint = "Das Wetter wird automatisch geholt, sobald der Job gelaufen ist. Oder jetzt abrufen.";
  }
  const autoPossible = !isIdea && Boolean(tour.date) && Boolean(location) && Boolean(tour.date && selectWeatherEndpoint(tour.date));

  const dateText =
    tour.date && tour.endDate && tour.endDate > tour.date
      ? `${formatDateDE(tour.date)} – ${formatDateDE(tour.endDate)}`
      : tour.date
        ? formatDateDE(tour.date)
        : "ohne Datum";
  const profilePoints = tour.profile?.points ?? null;

  // Gipfel mit gleicher sortOrder zusammenfassen
  const peakGroups = new Map<number, typeof peaks>();
  for (const p of peaks) peakGroups.set(p.sortOrder, [...(peakGroups.get(p.sortOrder) ?? []), p]);

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <StatusBadge status={tour.status} aborted={tour.aborted} />
          <time className="tabular-nums">{dateText}</time>
          {tour.startedAt && <span className="tabular-nums">· Start {berlinTime(tour.startedAt)} Uhr</span>}
          <span>· {TOUR_TYPE_LABELS[tour.type] ?? tour.type}</span>
          {!isOwner && <span>· von {ownerName}</span>}
        </div>
        <h1 className="text-3xl font-semibold">{tour.title}</h1>
        <div className="flex flex-wrap gap-2">
          {tour.track && (
            <Button asChild variant="outline">
              <a href={`/api/tours/${tour.id}/gpx`} download>
                <DownloadIcon aria-hidden /> GPX herunterladen
              </a>
            </Button>
          )}
          {tour.sourceUrl && /^https?:\/\//i.test(tour.sourceUrl) && (
            <Button asChild variant="outline">
              <a href={tour.sourceUrl} target="_blank" rel="noreferrer noopener">
                <ExternalLinkIcon aria-hidden /> Quelle: {sourceHost(tour.sourceUrl)}
              </a>
            </Button>
          )}
          {isOwner && isIdea && <MarkDoneDialog tourId={tour.id} tourTitle={tour.title} today={todayBerlin()} defaultDate={tour.date} />}
          {isOwner && ownLists && <AddToListPopover tourId={tour.id} lists={ownLists} />}
          {isOwner && (
            <ShareDialog target={{ kind: "tour", id: tour.id }} title={tour.title}>
              <SecretLinkSection target={{ kind: "tour", id: tour.id }} />
            </ShareDialog>
          )}
          {canEdit && (
            <>
              <Button asChild variant="outline">
                <Link href={`/tours/${tour.id}/edit`}>
                  <PencilIcon aria-hidden /> Bearbeiten
                </Link>
              </Button>
              <DeleteTourButton tourId={tour.id} title={tour.title} hutVisitCount={await countOwnTourHutVisits(user.id, tour.id)} />
            </>
          )}
        </div>
      </div>

      {memberLists.length > 0 && (
        <ul className="flex flex-wrap items-center gap-2 text-sm" aria-label="Listen">
          <li className="text-muted-foreground">In Liste:</li>
          {memberLists.map((l) => (
            <li key={l.id}>
              <Link href={`/lists/${l.id}`} className="inline-flex items-center gap-1 rounded-full border bg-accent/50 px-2.5 py-0.5 hover:bg-accent">
                <ListIcon className="size-3.5" aria-hidden /> {l.name}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {stravaInbox && (stravaInbox.remoteDeletedAt || stravaInbox.remoteUpdatedAt) && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-alpenglow/50 bg-alpenglow/5 p-3 text-sm">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-alpenglow" aria-hidden />
          <p>
            {stravaInbox.remoteDeletedAt
              ? `In Strava gelöscht (${formatDateDE(berlinDateOf(stravaInbox.remoteDeletedAt))}). Diese Tour bleibt unverändert im Tourenbuch erhalten.`
              : `In Strava geändert (${formatDateDE(berlinDateOf(stravaInbox.remoteUpdatedAt!))}). Diese Tour bleibt unverändert; Änderungen aus Strava werden nicht übernommen.`}
          </p>
        </div>
      )}

      {tour.track && tour.track.length >= 2 && <TourViewer track={tour.track} profile={profilePoints} />}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tour.distanceM != null && <Figure icon={RulerIcon} label="Strecke" value={formatKm(tour.distanceM)} />}
        {tour.ascentM != null && <Figure icon={ArrowUpIcon} label="Aufstieg" value={formatMeters(tour.ascentM)} />}
        {tour.descentM != null && <Figure icon={ArrowDownIcon} label="Abstieg" value={formatMeters(tour.descentM)} />}
        {tour.durationS != null && <Figure icon={ClockIcon} label="Dauer" value={`${formatDuration(tour.durationS)} h`} />}
        {tour.maxAltM != null && <Figure icon={TrendingUpIcon} label="Höchster Punkt" value={formatMeters(tour.maxAltM)} />}
        {tour.rating != null && <Figure icon={StarIcon} label="Bewertung" value={"★".repeat(tour.rating) + "☆".repeat(5 - tour.rating)} />}
      </dl>

      {(difficulties.length > 0 || peakGroups.size > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>Gipfel, Routen und Schwierigkeit</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {difficulties.length > 0 && (
              <ul className="flex flex-wrap gap-3">
                {difficulties.map((d) => (
                  <li key={`${d.scale}-${d.grade}`} className="flex items-center gap-2 text-sm">
                    <DifficultyBadge scale={d.scale} grade={d.grade} className="h-6 text-sm" />
                    <span className="text-muted-foreground">{SCALES[d.scale].label}</span>
                  </li>
                ))}
              </ul>
            )}
            {peakGroups.size > 0 && (
              <ul className="space-y-2">
                {[...peakGroups.values()].map((rows) => {
                  const p = rows[0]!;
                  return (
                    <li key={p.sortOrder} className="flex items-start gap-2">
                      <MountainIcon className="mt-0.5 size-4 shrink-0 text-latsche" aria-hidden />
                      <div>
                        <span className="font-medium">{p.name}</span>
                        {p.ele ? <span className="ml-1.5 text-sm text-muted-foreground tabular-nums">{p.ele} m</span> : null}
                        {rows.some((r) => r.routeText) && (
                          <ul className="text-sm text-muted-foreground">
                            {rows
                              .filter((r) => r.routeText)
                              .map((r) => (
                                <li key={r.id}>
                                  {r.role ? `${ROLE_LABEL[r.role]}: ` : "Route: "}
                                  {r.routeText}
                                </li>
                              ))}
                          </ul>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {hutSuggestions && <HutSuggestionsCard tourId={tour.id} data={hutSuggestions} />}

      {tourHuts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Hütten</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {tourHuts.map((h) => (
                <li key={`${h.hutRef}-${h.kind}`} className="flex flex-wrap items-center gap-2">
                  <HouseIcon className="size-4 shrink-0 text-latsche" aria-hidden />
                  <Link href={`/huts/${refToSlug(h.hutRef)}`} className="font-medium underline-offset-2 hover:underline">
                    {h.name}
                  </Link>
                  {h.ele ? <span className="text-sm text-muted-foreground tabular-nums">{h.ele} m</span> : null}
                  <span className="rounded-full border px-2 text-xs text-muted-foreground">{HUT_STAY_KIND_LABELS[h.kind]}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <PhotoGallery
        tourId={tour.id}
        canEdit={canEdit}
        photos={photos.map((p) => ({ id: p.id, caption: p.caption, width: p.width, height: p.height, hasThumb: p.hasThumb }))}
      />

      <WeatherCard
        tourId={tour.id}
        mode={weatherMode}
        view={weatherView}
        source={stored?.source}
        canEdit={canEdit}
        autoPossible={autoPossible}
        emptyHint={emptyHint}
      />

      {((isOwner && !isIdea) || companions.length > 0) && (
        <CompanionsCard
          tourId={tour.id}
          companions={companions.map((c) => ({ userId: c.userId, name: c.name }))}
          canEdit={isOwner}
          selfUserId={user.id}
        />
      )}

      {((isIdea && checklistAccess.allowed) || checklist.length > 0) && (
        <ChecklistCard tourId={tour.id} tourType={tour.type} items={checklist} canEdit={checklistAccess.allowed} />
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

      <p className="text-xs text-muted-foreground">
        {TOUR_VISIBILITY_LABELS[tour.visibility]} · Quelle: {TOUR_SOURCE_LABELS[tour.source]}
        {tour.sourceUrl ? (
          <>
            {" · "}
            <a href={tour.sourceUrl} className="underline" target="_blank" rel="noreferrer noopener">
              Original
            </a>
          </>
        ) : null}
      </p>
    </div>
  );
}
