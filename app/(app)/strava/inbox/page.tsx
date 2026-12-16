import type { Metadata } from "next";
import Link from "next/link";
import { FootprintsIcon, InboxIcon, SettingsIcon, TriangleAlertIcon } from "lucide-react";
import { ImportProgress } from "@/components/strava/import-progress";
import { InboxFilters } from "@/components/strava/inbox-filters";
import { InboxList, type InboxListItem } from "@/components/strava/inbox-list";
import { Button } from "@/components/ui/button";
import { countPendingRunsAbove, getStravaStatus, listInbox, inboxOverview, type InboxFilters as Filters } from "@/lib/db/repos/strava";
import { requireUser } from "@/lib/session";
import { isSuggestedActivity, polylineToSvgPath, RUN_HINT_MIN_ASCENT_M, sportLabel } from "@/lib/strava/activities";
import { STRAVA_INBOX_STATES, type StravaInboxState } from "@/lib/types";

export const metadata: Metadata = { title: "Strava-Eingang" };

type SP = Record<string, string | string[] | undefined>;

function parseFilters(sp: SP): Filters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) ?? "";
  const year = Number(one("year"));
  const state = one("state") || "pending";
  const type = one("type").slice(0, 60);
  const minElev = Number(one("minElev"));
  return {
    minElev: one("minElev") !== "" && Number.isFinite(minElev) && minElev >= 0 && minElev < 20000 ? minElev : undefined,
    year: Number.isInteger(year) && year > 1990 && year < 2200 ? year : undefined,
    type: type || undefined,
    state: (STRAVA_INBOX_STATES as readonly string[]).includes(state) ? (state as StravaInboxState) : "pending",
  };
}

export default async function StravaInboxPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const filters = parseFilters(await searchParams);
  const [status, overview, { rows, truncated }, runHintCount] = await Promise.all([
    getStravaStatus(user.id),
    inboxOverview(user.id),
    listInbox(user.id, filters),
    countPendingRunsAbove(user.id, RUN_HINT_MIN_ASCENT_M),
  ]);
  const runHintHref = `/strava/inbox?type=Run&minElev=${RUN_HINT_MIN_ASCENT_M}`;

  const items: InboxListItem[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    typeLabel: sportLabel(r.type),
    startDate: r.startDate.toISOString(),
    distance: r.distance,
    elevGain: r.elevGain,
    movingTime: r.movingTime,
    path: polylineToSvgPath(r.summaryPolyline),
    state: r.state,
    tourId: r.tourId,
    suggested: isSuggestedActivity(r.type),
    importError: r.importError,
    remoteUpdated: Boolean(r.remoteUpdatedAt),
    remoteDeleted: Boolean(r.remoteDeletedAt),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Strava-Eingang</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Aktivitäten aus Strava landen hier. Ins Tourenbuch kommt nur, was du auswählst und übernimmst.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/settings/strava">
            <SettingsIcon aria-hidden /> Strava-Einstellungen
          </Link>
        </Button>
      </div>

      {!status.connected && status.inboxTotal === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <InboxIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Strava ist noch nicht verbunden.</p>
          <p className="mt-1 text-sm text-muted-foreground">Nach dem Verbinden werden deine Aktivitäten hier aufgelistet.</p>
          <Button asChild className="mt-4">
            <Link href="/settings/strava">Strava verbinden</Link>
          </Button>
        </div>
      ) : (
        <>
          {status.reauthRequired && (
            <p className="flex items-center gap-2 rounded-lg border border-alpenglow/50 bg-alpenglow/10 px-3 py-2 text-sm">
              <TriangleAlertIcon className="size-4 shrink-0 text-alpenglow" aria-hidden />
              Die Strava-Verbindung muss erneuert werden.{" "}
              <Link href="/settings/strava" className="font-medium underline">
                Neu verbinden
              </Link>
            </p>
          )}
          <ImportProgress
            accepted={overview.counts.accepted}
            backfillRunning={status.connected && !status.backfillDone && !status.reauthRequired}
          />
          {(filters.state ?? "pending") === "pending" && runHintCount > 0 && filters.minElev == null && (
            <p className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm">
              <FootprintsIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span>
                {runHintCount} {runHintCount === 1 ? "Lauf" : "Läufe"} mit über {RUN_HINT_MIN_ASCENT_M} Höhenmetern – evtl. Trailruns.
              </span>
              <Link href={runHintHref} className="font-medium underline">
                Anzeigen
              </Link>
            </p>
          )}
          {filters.minElev != null && (
            <p className="text-sm text-muted-foreground">
              Filter: über {filters.minElev} Höhenmeter.{" "}
              <Link href={filters.type ? `/strava/inbox?type=${encodeURIComponent(filters.type)}` : "/strava/inbox"} className="font-medium underline">
                Zurücksetzen
              </Link>
            </p>
          )}
          <InboxFilters filters={filters} years={overview.years} types={overview.types} counts={overview.counts} />
          {truncated && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">Es werden nur die neuesten 1000 Einträge angezeigt – bitte nach Jahr oder Typ filtern.</p>
          )}
          <InboxList key={`${filters.state}-${filters.year ?? ""}-${filters.type ?? ""}-${filters.minElev ?? ""}`} items={items} state={filters.state ?? "pending"} />
        </>
      )}
    </div>
  );
}
