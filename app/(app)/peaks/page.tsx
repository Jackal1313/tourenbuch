import type { Metadata } from "next";
import Link from "next/link";
import { MountainIcon, SearchIcon } from "lucide-react";
import { PeakMapLoader } from "@/components/peaks/peak-map-loader";
import type { MapPeak } from "@/components/peaks/peak-map";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDateDE } from "@/lib/dates";
import { listOwnPeakBookRows } from "@/lib/db/repos/stats";
import { filterPeakBook, formatPeakLine, groupPeakBook, PEAK_SORT_LABELS, PEAK_SORTS, parsePeakSort, sortPeakBook } from "@/lib/peak-book";
import { getPeakById } from "@/lib/peaks";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Gipfelbuch" };

export default async function PeaksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = (first(sp.q) ?? "").trim().slice(0, 100);
  const sort = parsePeakSort(first(sp.sort));

  const book = groupPeakBook(await listOwnPeakBookRows(user.id));
  const entries = sortPeakBook(filterPeakBook(book, q), sort);

  const mapPeaks: MapPeak[] = entries.flatMap((e) => {
    const p = e.osmId != null ? getPeakById(e.osmId) : null;
    return p ? [{ key: e.key, name: e.name, ele: e.ele ?? p.ele, ascents: e.ascents, lat: p.lat, lon: p.lon }] : [];
  });
  const totalAscents = book.reduce((n, e) => n + e.ascents, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Gipfelbuch</h1>
        <Button asChild variant="outline">
          <Link href="/stats">Statistik</Link>
        </Button>
      </div>

      <form action="/peaks" method="get" className="flex flex-wrap gap-2">
        <div className="relative min-w-48 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" name="q" defaultValue={q} placeholder="Gipfel oder Route suchen" aria-label="Suche" className="h-9 pl-8" />
        </div>
        <NativeSelect name="sort" defaultValue={sort} aria-label="Sortierung" className="h-9 w-auto min-w-40">
          {PEAK_SORTS.map((s) => (
            <option key={s} value={s}>
              Sortiert nach: {PEAK_SORT_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" size="lg">
          Anwenden
        </Button>
      </form>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {book.length} Gipfel, {totalAscents} {totalAscents === 1 ? "Besteigung" : "Besteigungen"} auf gemachten Touren
        {q ? ` · ${entries.length} Treffer` : ""}
      </p>

      {book.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <MountainIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Noch keine Gipfel.</p>
          <p className="mt-1 text-sm text-muted-foreground">Gipfel erscheinen, sobald du sie bei gemachten Touren einträgst.</p>
        </div>
      ) : (
        <>
          {mapPeaks.length > 0 && <PeakMapLoader peaks={mapPeaks} />}
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">Keine Treffer.</p>
          ) : (
            <ul className="space-y-3">
              {entries.map((e) => (
                <li key={e.key} className="rounded-xl border bg-card p-4">
                  <p className="font-medium">{formatPeakLine(e)}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
                    {e.firstDate && e.lastDate && e.firstDate !== e.lastDate
                      ? `Erste Besteigung ${formatDateDE(e.firstDate)} · letzte ${formatDateDE(e.lastDate)}`
                      : e.firstDate
                        ? `Bestiegen am ${formatDateDE(e.firstDate)}`
                        : "Ohne Datum"}
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {e.tours.map((t) => (
                      <li key={t.tourId}>
                        <Link href={`/tours/${t.tourId}`} className="inline-flex min-h-8 items-center rounded-full border px-2.5 text-xs hover:bg-muted">
                          {t.date ? `${formatDateDE(t.date)} · ` : ""}
                          {t.tourTitle}
                          {t.routes.length ? ` (${t.routes.join(", ")})` : ""}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
