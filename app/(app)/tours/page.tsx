import type { Metadata } from "next";
import Link from "next/link";
import { LightbulbIcon, MountainIcon, PlusIcon, UsersIcon } from "lucide-react";
import { ExportMenu } from "@/components/tours/export-menu";
import { IdeaCard } from "@/components/tours/idea-card";
import { TourCard } from "@/components/tours/tour-card";
import { TourFiltersBar } from "@/components/tours/tour-filters";
import { Button } from "@/components/ui/button";
import { todayBerlin } from "@/lib/dates";
import { getFilterOptions, getTourTabCounts, listVisibleTours } from "@/lib/db/repos/tours";
import { requireUser } from "@/lib/session";
import { parseTourFilters, tourFiltersToSearchParams, type TourTab } from "@/lib/tour-filters";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Touren" };

const TABS: { id: TourTab; label: string }[] = [
  { id: "ideas", label: "Ideen" },
  { id: "done", label: "Gemacht" },
  { id: "shared", label: "Geteilt mit mir" },
];

const EMPTY: Record<TourTab, { icon: typeof MountainIcon; title: string; text: string; cta?: string }> = {
  ideas: {
    icon: LightbulbIcon,
    title: "Noch keine Ideen.",
    text: "Halte Tourenideen fest: per Link, GPX-Datei oder von Hand.",
    cta: "Idee hinzufügen",
  },
  done: {
    icon: MountainIcon,
    title: "Noch keine gemachten Touren.",
    text: "Übernimm Touren aus Strava, lade GPX-Dateien hoch oder trage sie von Hand ein.",
    cta: "Tour hinzufügen",
  },
  shared: {
    icon: UsersIcon,
    title: "Noch nichts mit dir geteilt.",
    text: "Hier erscheinen Touren anderer Nutzer, die sie mit dir teilen oder bei denen du als Begleitung eingetragen bist.",
  },
};

export default async function ToursPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const parsed = parseTourFilters(await searchParams);
  const counts = await getTourTabCounts(user.id);
  // Standard: Gemacht; ohne gemachte Touren (aber mit Ideen oder ganz leer) die Ideen
  const tab: TourTab = parsed.tab ?? (counts.done > 0 ? "done" : "ideas");
  const filters = { ...parsed, tab, ...(tab === "done" ? {} : { aborted: undefined }) };
  const [tours, options] = await Promise.all([listVisibleTours(user.id, filters), getFilterOptions(user.id)]);
  const qs = tourFiltersToSearchParams(filters);
  const filtered = [...qs.keys()].some((k) => k !== "tab");
  const today = todayBerlin();
  const empty = EMPTY[tab];
  const EmptyIcon = empty.icon;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Touren</h1>
        <Button asChild>
          <Link href="/tours/add">
            <PlusIcon aria-hidden /> Tour hinzufügen
          </Link>
        </Button>
      </div>

      <nav aria-label="Bereich" className="flex gap-1 border-b">
        {TABS.map((t) => {
          const active = t.id === tab;
          return (
            <Link
              key={t.id}
              href={`/tours?tab=${t.id}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
                active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{counts[t.id]}</span>
            </Link>
          );
        })}
      </nav>

      <TourFiltersBar key={tab} filters={filters} tab={tab} years={options.years} people={options.people} companions={options.companions} currentUserId={user.id} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span aria-live="polite">
          {tours.length} {tab === "ideas" ? (tours.length === 1 ? "Idee" : "Ideen") : tours.length === 1 ? "Tour" : "Touren"}
          {filtered ? " (gefiltert)" : ""}
        </span>
        <ExportMenu query={qs.toString()} />
      </div>

      {tours.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <EmptyIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">{filtered ? "Keine Treffer zu diesen Filtern." : empty.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{filtered ? "Filter anpassen oder zurücksetzen." : empty.text}</p>
          {!filtered && empty.cta && (
            <Button asChild className="mt-4">
              <Link href="/tours/add">{empty.cta}</Link>
            </Button>
          )}
        </div>
      ) : tab === "ideas" ? (
        <ul className="grid grid-cols-1 gap-2">
          {tours.map((t) => (
            <li key={t.id}>
              <IdeaCard tour={t} today={today} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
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
