import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpIcon, BookOpenIcon, ClockIcon, MountainIcon, RulerIcon, TrendingUpIcon } from "lucide-react";
import { StatsCharts } from "@/components/stats/stats-charts";
import { HutBookCard } from "@/components/huts/hut-book-card";
import { Button } from "@/components/ui/button";
import { formatDateDE, formatDuration } from "@/lib/dates";
import { getHutBook } from "@/lib/db/repos/huts";
import { listOwnDoneToursForStats } from "@/lib/db/repos/stats";
import { formatKm, formatMeters } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { computeStats } from "@/lib/stats";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Statistik" };

function Tile({ icon: Icon, label, value, hint }: { icon: typeof RulerIcon; label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden /> {label}
      </dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function parseYear(v: string | string[] | undefined): number | null {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n >= 1900 && n <= 2200 ? n : null;
}

export default async function StatsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const requested = parseYear((await searchParams).year);
  const [tours, book] = await Promise.all([listOwnDoneToursForStats(user.id), getHutBook(user.id)]);
  const all = computeStats(tours);
  const year = requested != null && all.years.includes(requested) ? requested : null;
  const stats = year == null ? all : computeStats(tours, year);
  const { totals, highest } = stats;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Statistik</h1>
        <Button asChild variant="outline">
          <Link href="/peaks">
            <BookOpenIcon aria-hidden /> Gipfelbuch
          </Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">Gezählt werden deine eigenen Touren mit Status „Gemacht“.</p>

      {all.years.length > 0 && (
        <nav aria-label="Jahr wählen" className="flex flex-wrap gap-2">
          {[null, ...all.years].map((y) => (
            <Link
              key={y ?? "all"}
              href={y == null ? "/stats" : `/stats?year=${y}`}
              aria-current={y === year ? "page" : undefined}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full border px-3 text-sm font-medium",
                y === year ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
              )}
            >
              {y ?? "Gesamt"}
            </Link>
          ))}
        </nav>
      )}

      {totals.count === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <MountainIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Noch keine gemachten Touren.</p>
          <p className="mt-1 text-sm text-muted-foreground">Sobald du Touren als „gemacht“ erfasst, erscheinen hier deine Kennzahlen.</p>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Tile icon={MountainIcon} label="Touren" value={totals.count} />
            <Tile icon={RulerIcon} label="Strecke" value={formatKm(totals.distanceM)} />
            <Tile icon={ArrowUpIcon} label="Höhenmeter" value={formatMeters(totals.ascentM)} />
            <Tile icon={ClockIcon} label="Dauer" value={`${formatDuration(totals.durationS)} h`} />
            <Tile icon={BookOpenIcon} label="Gipfel" value={stats.peakCount} />
            <Tile
              icon={TrendingUpIcon}
              label="Höchster Gipfel"
              value={highest ? formatMeters(highest.ele) : "–"}
              hint={
                highest ? (
                  <Link href={`/tours/${highest.tourId}`} className="underline-offset-2 hover:underline">
                    {highest.name}
                    {highest.date ? ` · ${formatDateDE(highest.date)}` : ""}
                  </Link>
                ) : undefined
              }
            />
          </dl>
          <StatsCharts stats={stats} />
        </>
      )}

      <HutBookCard stats={book.stats} names={Object.fromEntries(book.names)} />
      <p className="text-sm">
        <Link href="/huts" className="underline underline-offset-2">
          Mehr im Hüttenbuch
        </Link>
      </p>
    </div>
  );
}
