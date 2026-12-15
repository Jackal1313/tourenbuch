import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDaysIcon, DownloadIcon, FileArchiveIcon, MountainIcon, PlusIcon, UploadIcon } from "lucide-react";
import { TourCard } from "@/components/tours/tour-card";
import { TourFiltersBar } from "@/components/tours/tour-filters";
import { Button } from "@/components/ui/button";
import { getFilterOptions, listVisibleTours } from "@/lib/db/repos/tours";
import { requireUser } from "@/lib/session";
import { parseTourFilters, tourFiltersToSearchParams } from "@/lib/tour-filters";

export const metadata: Metadata = { title: "Touren" };

export default async function ToursPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const filters = parseTourFilters(await searchParams);
  const [tours, options] = await Promise.all([listVisibleTours(user.id, filters), getFilterOptions(user.id)]);
  const qs = tourFiltersToSearchParams(filters);
  const csvHref = `/api/export/tours.csv${qs.size ? `?${qs}` : ""}`;
  const zipHref = `/api/export/gpx.zip${qs.size ? `?${qs}` : ""}`;
  const csvCommaHref = `/api/export/tours.csv?${new URLSearchParams([...qs, ["decimal", "comma"]])}`;
  const filtered = qs.size > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Touren</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/tours/new">
              <PlusIcon aria-hidden /> Neue Tour
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/tours/import">
              <UploadIcon aria-hidden /> Import
            </Link>
          </Button>
        </div>
      </div>

      <TourFiltersBar filters={filters} years={options.years} people={options.people} currentUserId={user.id} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span aria-live="polite">
          {tours.length} {tours.length === 1 ? "Tour" : "Touren"}
          {filtered ? " (gefiltert)" : ""}
        </span>
        <span className="inline-flex flex-wrap items-center gap-1">
          <Button asChild variant="ghost" size="sm">
            <a href={csvHref} download>
              <DownloadIcon aria-hidden /> CSV exportieren
            </a>
          </Button>
          <Button asChild variant="ghost" size="sm" title="Alle angezeigten Touren mit Track als ZIP (höchstens 150)">
            <a href={zipHref} download>
              <FileArchiveIcon aria-hidden /> GPX (ZIP)
            </a>
          </Button>
          <Button asChild variant="ghost" size="sm" title="Alle geplanten Touren mit Datum als Kalenderdatei">
            <a href="/api/export/planned.ics" download>
              <CalendarDaysIcon aria-hidden /> Geplante Touren (.ics)
            </a>
          </Button>
          <Button asChild variant="ghost" size="sm" title="Zahlen mit Dezimalkomma (Excel DE)">
            <a href={csvCommaHref} download>
              mit Dezimalkomma
            </a>
          </Button>
        </span>
      </div>

      {tours.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <MountainIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">{filtered ? "Keine Touren zu diesen Filtern." : "Noch keine Touren."}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {filtered ? "Filter anpassen oder zurücksetzen." : "Lege deine erste Tour an oder importiere eine GPX-Datei."}
          </p>
          {!filtered && (
            <Button asChild className="mt-4">
              <Link href="/tours/new">Erste Tour anlegen</Link>
            </Button>
          )}
        </div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {tours.map((t) => (
            <li key={t.id}>
              <TourCard tour={t} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
