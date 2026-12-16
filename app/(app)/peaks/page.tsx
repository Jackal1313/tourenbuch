import type { Metadata } from "next";
import Link from "next/link";
import { MountainIcon, SearchIcon } from "lucide-react";
import { EvaluationTabs } from "@/components/stats/evaluation-tabs";
import { PeakMapLoader } from "@/components/peaks/peak-map-loader";
import type { MapPeak } from "@/components/peaks/peak-map";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { formatDateDE } from "@/lib/dates";
import { listOwnIdeaPeaks, listOwnPeakBookRows } from "@/lib/db/repos/stats";
import { filterPeakBook, formatPeakLine, groupPeakBook, peakKey, PEAK_SORT_LABELS, PEAK_SORTS, parsePeakSort, sortPeakBook } from "@/lib/peak-book";
import { getPeakById, listUnvisitedPeaks, type UnvisitedPeak } from "@/lib/peaks";
import { requireUser } from "@/lib/session";

const MIN_ELES = [0, 1000, 1500, 2000, 2500, 3000, 3500] as const;
const DEFAULT_MIN_ELE = 3000;
/** Liste zeigt die hoechsten LIST_LIMIT, die Karte bis zu MAP_LIMIT nicht besuchte Gipfel. */
const LIST_LIMIT = 200;
const MAP_LIMIT = 3000;

export const metadata: Metadata = { title: "Gipfelbuch" };

export default async function PeaksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = (first(sp.q) ?? "").trim().slice(0, 100);
  const sort = parsePeakSort(first(sp.sort));
  const view = first(sp.view) === "unvisited" ? "unvisited" : "visited";
  const minEleParam = Number(first(sp.minEle));
  const minEle = (MIN_ELES as readonly number[]).includes(minEleParam) ? minEleParam : DEFAULT_MIN_ELE;
  const mainOnly = first(sp.rank) !== "all";

  const [bookRows, ideaPeaks] = await Promise.all([listOwnPeakBookRows(user.id), view === "unvisited" ? listOwnIdeaPeaks(user.id) : Promise.resolve([])]);
  const book = groupPeakBook(bookRows);
  const totalAscents = book.reduce((n, e) => n + e.ascents, 0);

  const tabHref = (v: "visited" | "unvisited") => {
    const p = new URLSearchParams();
    if (v === "unvisited") p.set("view", v);
    if (q) p.set("q", q);
    return `/peaks${p.size ? `?${p}` : ""}`;
  };

  // Besucht
  const entries = view === "visited" ? sortPeakBook(filterPeakBook(book, q), sort) : [];
  const visitedMap: MapPeak[] = entries.flatMap((e) => {
    const p = e.osmId != null ? getPeakById(e.osmId) : null;
    return p ? [{ key: e.key, name: e.name, ele: e.ele ?? p.ele, ascents: e.ascents, lat: p.lat, lon: p.lon }] : [];
  });

  // Nicht besucht
  const unvisited =
    view === "unvisited"
      ? listUnvisitedPeaks({ visitedKeys: new Set(bookRows.map((r) => peakKey(r))), minEle, mainOnly, query: q, limit: MAP_LIMIT })
      : { peaks: [] as UnvisitedPeak[], total: 0 };
  // Idee vorhanden: ueber OSM-ID bzw. Namen eigener Ideen
  const ideaBy = new Map<string, string>();
  for (const i of ideaPeaks) ideaBy.set(peakKey(i), i.tourId);
  const ideaFor = (p: UnvisitedPeak) => ideaBy.get(`osm:${p.id}`) ?? ideaBy.get(peakKey({ osmId: null, name: p.name })) ?? null;
  const subText = (p: UnvisitedPeak) => (p.rank.role === "sub" && p.rank.parent ? `Nebengipfel von ${p.rank.parent.name}` : null);
  const unvisitedMap: MapPeak[] = unvisited.peaks.map((p) => ({
    key: `osm:${p.id}`,
    name: p.name,
    ele: p.ele,
    ascents: 0,
    lat: p.lat,
    lon: p.lon,
    unvisited: { osmId: p.id, ideaTourId: ideaFor(p), sub: subText(p) },
  }));

  const tabs = [
    { id: "visited" as const, label: "Besucht", count: book.length },
    { id: "unvisited" as const, label: "Nicht besucht", count: null },
  ];

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">Auswertung</h1>
      <EvaluationTabs active="/peaks" />

      <nav aria-label="Gipfelbuch" className="flex gap-1 border-b">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={tabHref(t.id)}
            aria-current={t.id === view ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
              t.id === view ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {t.count != null && <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{t.count}</span>}
          </Link>
        ))}
      </nav>

      <form action="/peaks" method="get" className="flex flex-wrap gap-2">
        {view === "unvisited" && <input type="hidden" name="view" value="unvisited" />}
        <div className="relative min-w-48 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" name="q" defaultValue={q} placeholder="Gipfel oder Route suchen" aria-label="Suche" className="h-9 pl-8" />
        </div>
        {view === "visited" ? (
          <NativeSelect name="sort" defaultValue={sort} aria-label="Sortierung" className="h-9 w-auto min-w-40">
            {PEAK_SORTS.map((s) => (
              <option key={s} value={s}>
                Sortiert nach: {PEAK_SORT_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <>
            <NativeSelect name="minEle" defaultValue={String(minEle)} aria-label="Mindesthöhe" className="h-9 w-auto min-w-32">
              {MIN_ELES.map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? "Alle Höhen" : `ab ${m} m`}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect name="rank" defaultValue={mainOnly ? "main" : "all"} aria-label="Haupt- und Nebengipfel" className="h-9 w-auto min-w-40">
              <option value="main">Nur Hauptgipfel</option>
              <option value="all">Auch Nebengipfel</option>
            </NativeSelect>
          </>
        )}
        <Button type="submit" size="lg">
          Anwenden
        </Button>
      </form>

      {view === "visited" ? (
        <>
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
              {visitedMap.length > 0 && <PeakMapLoader peaks={visitedMap} />}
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
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {unvisited.total} nicht besuchte Gipfel ({minEle ? `ab ${minEle} m` : "alle Höhen"}
            {mainOnly ? ", nur Hauptgipfel" : ""}){q ? ` mit „${q}“` : ""}
          </p>
          {unvisitedMap.length > 0 && <PeakMapLoader peaks={unvisitedMap} />}
          {unvisited.peaks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Keine Treffer.</p>
          ) : (
            <>
              <ul className="divide-y rounded-xl border bg-card">
                {unvisited.peaks.slice(0, LIST_LIMIT).map((p) => {
                  const idea = ideaFor(p);
                  return (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {p.name} <span className="font-normal text-muted-foreground tabular-nums">{p.ele != null ? `(${p.ele} m)` : "(Höhe unbekannt)"}</span>
                        </p>
                        {subText(p) && <p className="text-xs text-muted-foreground">{subText(p)}</p>}
                      </div>
                      <Button asChild size="sm" variant="outline">
                        {idea ? <Link href={`/tours/${idea}`}>Idee ansehen</Link> : <Link href={`/tours/new?status=idea&peak=${p.id}`}>Als Idee anlegen</Link>}
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {unvisited.total > LIST_LIMIT && (
                <p className="text-xs text-muted-foreground">
                  Liste: die höchsten {LIST_LIMIT} von {unvisited.total}. Karte: {Math.min(unvisited.total, MAP_LIMIT)}
                  {unvisited.total > MAP_LIMIT ? " (höchste)" : ""}. Mit Suche oder höherer Mindesthöhe eingrenzen.
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
