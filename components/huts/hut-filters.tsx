"use client";

import { useRef } from "react";
import Link from "next/link";
import { SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { hasActiveHutFilters, type HutFilters } from "@/lib/hut-filters";
import { BOOKING_KINDS, BOOKING_LABELS } from "@/lib/hut-utils";
import { HUT_STAY_KIND_LABELS, SEASON_LABELS } from "@/lib/labels";
import { HUT_STAY_KINDS, SEASONS } from "@/lib/types";

/** Filterleiste des Huettenkatalogs als GET-Formular; Auswahlfelder senden sofort ab, Text per Enter/Button. */
export function HutFiltersBar(props: { filters: HutFilters; ranges: string[]; showHutres: boolean }) {
  // Neu einhaengen, wenn sich Filter aus der URL aendern (z.B. "Zurücksetzen"), sonst behalten unkontrollierte Felder ihren Wert
  return <HutFiltersForm key={JSON.stringify(props.filters)} {...props} />;
}

function HutFiltersForm({ filters, ranges, showHutres }: { filters: HutFilters; ranges: string[]; showHutres: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const submit = () => formRef.current?.requestSubmit();
  return (
    <form ref={formRef} action="/huts" method="get" className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" name="q" defaultValue={filters.q ?? ""} placeholder="Hütte suchen" aria-label="Hütte suchen" className="h-9 pl-8" />
        </div>
        <Button type="submit" size="lg">
          Suchen
        </Button>
        {hasActiveHutFilters(filters) && (
          <Button asChild variant="outline" size="lg" title="Filter zurücksetzen">
            <Link href="/huts">
              <XIcon aria-hidden /> <span className="hidden sm:inline">Zurücksetzen</span>
            </Link>
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <NativeSelect name="visited" defaultValue={filters.visited ?? ""} onChange={submit} aria-label="Besucht">
          <option value="">Besucht und unbesucht</option>
          <option value="yes">Nur besucht</option>
          <option value="no">Nur unbesucht</option>
        </NativeSelect>
        <NativeSelect name="kind" defaultValue={filters.kind ?? ""} onChange={submit} aria-label="Übernachtung oder Einkehr">
          <option value="">Übernachtung und Einkehr</option>
          {HUT_STAY_KINDS.map((k) => (
            <option key={k} value={k}>
              Mit {HUT_STAY_KIND_LABELS[k]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="season" defaultValue={filters.season ?? ""} onChange={submit} aria-label="Saison">
          <option value="">Sommer und Winter</option>
          {SEASONS.map((s) => (
            <option key={s} value={s}>
              Besuch im {SEASON_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="range" defaultValue={filters.range ?? ""} onChange={submit} aria-label="Gebirge">
          <option value="">Alle Gebirge</option>
          {ranges.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="sc" defaultValue={filters.selfCatering ?? ""} onChange={submit} aria-label="Selbstversorger">
          <option value="">Selbstversorger egal</option>
          <option value="yes">Nur Selbstversorger</option>
          <option value="no">Nicht Selbstversorger</option>
        </NativeSelect>
        {showHutres && (
          <NativeSelect name="booking" defaultValue={filters.booking ?? ""} onChange={submit} aria-label="Buchbar über">
            <option value="">Buchbar über: egal</option>
            {BOOKING_KINDS.map((b) => (
              <option key={b} value={b}>
                {BOOKING_LABELS[b]}
              </option>
            ))}
          </NativeSelect>
        )}
        <Input type="search" name="club" defaultValue={filters.club ?? ""} placeholder="Verein / Sektion" aria-label="Verein" className="h-8" />
      </div>
    </form>
  );
}
