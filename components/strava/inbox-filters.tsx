"use client";

import { useRef } from "react";
import Link from "next/link";
import { NativeSelect } from "@/components/ui/native-select";
import { sportLabel } from "@/lib/strava/activities";
import { cn } from "@/lib/utils";
import type { StravaInboxState } from "@/lib/types";

const STATE_TABS: { state: StravaInboxState; label: string }[] = [
  { state: "pending", label: "Offen" },
  { state: "accepted", label: "In Arbeit" },
  { state: "imported", label: "Importiert" },
  { state: "ignored", label: "Ignoriert" },
];

interface Props {
  filters: { year?: number; type?: string; state?: StravaInboxState; minElev?: number };
  years: number[];
  types: string[];
  counts: Record<StravaInboxState, number>;
}

/** Status-Reiter + Jahr/Typ als GET-Formular (Auswahl sendet sofort ab). */
export function InboxFilters({ filters, years, types, counts }: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const state = filters.state ?? "pending";
  const href = (s: StravaInboxState) => {
    const p = new URLSearchParams();
    if (s !== "pending") p.set("state", s);
    if (filters.year) p.set("year", String(filters.year));
    if (filters.type) p.set("type", filters.type);
    if (filters.minElev != null) p.set("minElev", String(filters.minElev));
    const q = p.toString();
    return `/strava/inbox${q ? `?${q}` : ""}`;
  };

  return (
    <div className="space-y-3">
      <nav aria-label="Status" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
        {STATE_TABS.filter((t) => t.state !== "accepted" || counts.accepted > 0 || state === "accepted").map((t) => (
          <Link
            key={t.state}
            href={href(t.state)}
            aria-current={state === t.state ? "page" : undefined}
            className={cn(
              "flex-1 rounded-md px-3 py-1.5 text-center text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
              state === t.state && "bg-card text-foreground shadow-sm",
            )}
          >
            {t.label} <span className="tabular-nums opacity-70">({counts[t.state]})</span>
          </Link>
        ))}
      </nav>
      <form ref={formRef} action="/strava/inbox" method="get" className="flex flex-wrap gap-2">
        {state !== "pending" && <input type="hidden" name="state" value={state} />}
        {filters.minElev != null && <input type="hidden" name="minElev" value={filters.minElev} />}
        <label className="flex min-w-36 flex-1 items-center gap-2 text-sm sm:flex-none">
          <span className="text-muted-foreground">Jahr</span>
          <NativeSelect name="year" defaultValue={filters.year ?? ""} onChange={() => formRef.current?.requestSubmit()}>
            <option value="">Alle</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex min-w-44 flex-1 items-center gap-2 text-sm sm:flex-none">
          <span className="text-muted-foreground">Typ</span>
          <NativeSelect name="type" defaultValue={filters.type ?? ""} onChange={() => formRef.current?.requestSubmit()}>
            <option value="">Alle</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {sportLabel(t)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <noscript>
          <button type="submit" className="rounded-md border px-3 text-sm">
            Filtern
          </button>
        </noscript>
      </form>
    </div>
  );
}
