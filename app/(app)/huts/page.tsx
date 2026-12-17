import type { Metadata } from "next";
import Link from "next/link";
import { DownloadIcon, HouseIcon, PlusIcon } from "lucide-react";
import { HutFiltersBar } from "@/components/huts/hut-filters";
import { HutListItem, type OwnVisitSummary } from "@/components/huts/hut-list-item";
import { HutMapLoader } from "@/components/huts/hut-map-loader";
import { HutBookCard } from "@/components/huts/hut-book-card";
import { Button } from "@/components/ui/button";
import { getHutBook, listHutViews, listOwnVisits } from "@/lib/db/repos/huts";
import { listStaySuggestions } from "@/lib/db/repos/hut-stays";
import { listToursWithOpenHuts } from "@/lib/db/repos/tour-huts";
import { filterHuts, hasActiveHutFilters, hutFiltersToSearchParams, HUTS_PAGE_SIZE, parseHutFilters, type OwnVisitIndex } from "@/lib/hut-filters";
import { catalogHasHutres, catalogRanges } from "@/lib/huts";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Hütten" };

export default async function HutsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const filters = parseHutFilters(await searchParams);
  const [all, visits, book, openTours, staySuggestions] = await Promise.all([
    listHutViews(user.id),
    listOwnVisits(user.id),
    getHutBook(user.id),
    listToursWithOpenHuts(user.id, { includeTrack: false }),
    listStaySuggestions(user.id),
  ]);

  const index = new Map<string, { kind: "overnight" | "stop"; season: "summer" | "winter" | null }[]>();
  const summary = new Map<string, OwnVisitSummary>();
  for (const v of visits) {
    index.set(v.hutRef, [...(index.get(v.hutRef) ?? []), { kind: v.kind, season: v.season }]);
    const s = summary.get(v.hutRef) ?? { visits: 0, nights: 0, lastDate: null };
    s.visits++;
    s.nights += v.nights;
    if (v.date && (!s.lastDate || v.date > s.lastDate)) s.lastDate = v.date;
    summary.set(v.hutRef, s);
  }
  const hutsFiltered = filterHuts(all, filters, index as OwnVisitIndex);
  const sorted = [...hutsFiltered].sort((a, b) => a.name.localeCompare(b.name, "de"));
  const page = filters.page ?? 1;
  const pageCount = Math.max(1, Math.ceil(sorted.length / HUTS_PAGE_SIZE));
  const shown = sorted.slice((page - 1) * HUTS_PAGE_SIZE, page * HUTS_PAGE_SIZE);
  const mapHuts = hutsFiltered.map((h) => ({
    ref: h.ref,
    name: h.name,
    lat: Math.round(h.lat * 1e4) / 1e4,
    lon: Math.round(h.lon * 1e4) / 1e4,
    ele: h.ele,
    visited: summary.has(h.ref),
  }));
  const pageHref = (p: number) => {
    const qs = hutFiltersToSearchParams({ ...filters, page: p > 1 ? p : undefined });
    return `/huts${qs.size ? `?${qs}` : ""}`;
  };
  const filtered = hasActiveHutFilters(filters);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Hütten</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/huts/new">
              <PlusIcon aria-hidden /> Neue Hütte
            </Link>
          </Button>
          <Button asChild variant="outline">
            <a href="/api/export/huts.csv" download>
              <DownloadIcon aria-hidden /> Besuche als CSV
            </a>
          </Button>
        </div>
      </div>

      {openTours.length + staySuggestions.length > 0 && (
        <Link href="/huts/open" className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm transition-colors hover:bg-accent">
          <span>
            {staySuggestions.length > 0 && (
              <span className="font-medium">
                {staySuggestions.length} {staySuggestions.length === 1 ? "Vorschlag" : "Vorschläge"}
              </span>
            )}
            {staySuggestions.length > 0 && openTours.length > 0 ? " und " : ""}
            {openTours.length > 0 && (
              <span className="font-medium">
                {openTours.length} {openTours.length === 1 ? "Tour" : "Touren"}
              </span>
            )}
            {openTours.length > 0 ? " mit Hütten ohne Besuch." : " aus den Tracks."} Eingekehrt oder nicht?
          </span>
          <span className="shrink-0 text-muted-foreground">Ansehen</span>
        </Link>
      )}

      <HutBookCard stats={book.stats} names={Object.fromEntries(book.names)} />

      {!catalogHasHutres() && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          Der Katalog enthält derzeit nur Hütten aus OpenStreetMap. Buchungswege, Kategorien und Vereine kommen mit dem Hutres-Export (siehe docs/hutres-export.md).
        </p>
      )}

      <HutFiltersBar filters={filters} ranges={catalogRanges()} showHutres={catalogHasHutres()} />

      <HutMapLoader huts={mapHuts} />

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {sorted.length} {sorted.length === 1 ? "Hütte" : "Hütten"}
        {filtered ? " (gefiltert)" : ""}
        {sorted.length > HUTS_PAGE_SIZE ? ` · Seite ${page} von ${pageCount}` : ""}
      </p>

      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <HouseIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Keine Hütten zu diesen Filtern.</p>
          <p className="mt-1 text-sm text-muted-foreground">Filter anpassen oder zurücksetzen.</p>
        </div>
      ) : (
        <ul className="grid gap-2.5 lg:grid-cols-2">
          {shown.map((h) => (
            <li key={h.ref}>
              <HutListItem hut={h} own={summary.get(h.ref)} />
            </li>
          ))}
        </ul>
      )}

      {pageCount > 1 && (
        <nav className="flex items-center justify-between gap-2" aria-label="Seiten">
          {page > 1 ? (
            <Button asChild variant="outline">
              <Link href={pageHref(page - 1)}>Zurück</Link>
            </Button>
          ) : (
            <span />
          )}
          {page < pageCount && (
            <Button asChild variant="outline">
              <Link href={pageHref(page + 1)}>Weiter</Link>
            </Button>
          )}
        </nav>
      )}
    </div>
  );
}
