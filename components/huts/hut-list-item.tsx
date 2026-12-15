import Link from "next/link";
import { BedDoubleIcon, CheckIcon, MountainIcon } from "lucide-react";
import { formatDateDE } from "@/lib/dates";
import { BOOKING_LABELS, refToSlug, type HutView } from "@/lib/hut-utils";
import { CUSTOM_HUT_TYPE_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";

export interface OwnVisitSummary {
  visits: number;
  nights: number;
  lastDate: string | null;
}

function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex h-5 items-center rounded-full border px-2 text-xs whitespace-nowrap", className)}>{children}</span>;
}

/** Badges einer Huette: Selbstversorger, Buchungsweg, eigener Eintrag. */
export function HutBadges({ hut, showBooking = true }: { hut: HutView; showBooking?: boolean }) {
  return (
    <>
      {hut.selfCatering === true && <Pill className="border-glacier/40 bg-glacier/10 text-glacier">Selbstversorger</Pill>}
      {hut.selfCatering === false && hut.src !== "osm" && <Pill className="text-muted-foreground">bewirtschaftet</Pill>}
      {hut.winterRoom && <Pill className="text-muted-foreground">Winterraum</Pill>}
      {showBooking && hut.src !== "osm" && hut.src !== "custom" && hut.booking !== "direct" && <Pill className="border-alpenglow/40 text-alpenglow">{BOOKING_LABELS[hut.booking]}</Pill>}
      {hut.src === "custom" && <Pill className="text-muted-foreground">{hut.customType ? CUSTOM_HUT_TYPE_LABELS[hut.customType] : "Eigener Eintrag"}</Pill>}
    </>
  );
}

export function HutListItem({ hut, own }: { hut: HutView; own?: OwnVisitSummary }) {
  return (
    <Link
      href={`/huts/${refToSlug(hut.ref)}`}
      className="block rounded-xl border bg-card p-3.5 text-card-foreground transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{hut.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
            {hut.ele ? (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <MountainIcon className="size-3.5" aria-hidden /> {hut.ele} m
              </span>
            ) : null}
            {hut.beds ? (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <BedDoubleIcon className="size-3.5" aria-hidden /> {hut.beds}
              </span>
            ) : null}
            {hut.range && <span>{hut.range}</span>}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <HutBadges hut={hut} />
          </div>
        </div>
        {own && own.visits > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-status-done px-2 py-0.5 text-xs font-medium text-primary-foreground" title={own.lastDate ? `Zuletzt ${formatDateDE(own.lastDate)}` : undefined}>
            <CheckIcon className="size-3" aria-hidden />
            {own.visits}×{own.nights > 0 ? ` · ${own.nights} N` : ""}
          </span>
        )}
      </div>
    </Link>
  );
}
