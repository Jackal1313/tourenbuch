"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MultiSelect } from "@/components/ui/multi-select";
import { NativeSelect } from "@/components/ui/native-select";
import { SCALES } from "@/lib/difficulty";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import type { TourFilters, TourTab } from "@/lib/tour-filters";
import { DIFFICULTY_SCALES, TOUR_TYPES, type DifficultyScale } from "@/lib/types";

interface Props {
  filters: TourFilters;
  /** Aktiver Reiter (wirksam, auch wenn nicht in der URL). */
  tab: TourTab;
  years: number[];
  people: { id: string; name: string }[];
  companions: { value: string; label: string }[];
  currentUserId: string;
}

/** Filterleiste als GET-Formular; Aenderungen an Auswahlfeldern senden sofort ab (Textsuche per Enter/Button). */
export function TourFiltersBar(props: Props) {
  // Neu einhaengen, wenn sich Filter aus der URL aendern (z.B. "Zurücksetzen"), sonst behalten unkontrollierte Felder ihren Wert
  return <TourFiltersForm key={`${props.tab}|${JSON.stringify(props.filters)}`} {...props} />;
}

function TourFiltersForm({ filters, tab, years, people, companions, currentUserId }: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const [scale, setScale] = useState<DifficultyScale | "">(filters.difficultyScale ?? "");
  const submit = () => formRef.current?.requestSubmit();
  const types = [filters.type ?? []].flat();
  const selYears = [filters.year ?? []].flat().map(String);
  const withs = [filters.companion ?? []].flat();
  const active = Boolean(types.length || selYears.length || filters.search || withs.length || (tab === "shared" && filters.person) || filters.difficultyScale || filters.aborted !== undefined);

  return (
    <form ref={formRef} action="/tours" method="get" className="space-y-3">
      <input type="hidden" name="tab" value={tab} />
      <div className="flex gap-2">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            name="q"
            defaultValue={filters.search ?? ""}
            placeholder="Suche in Titel, Gipfel, Route, Notizen"
            aria-label="Suche"
            className="h-9 pl-8"
          />
        </div>
        <Button type="submit" size="lg">
          Suchen
        </Button>
        {active && (
          <Button asChild variant="outline" size="lg" title="Filter zurücksetzen">
            <Link href={`/tours?tab=${tab}`}>
              <XIcon aria-hidden /> <span className="hidden sm:inline">Zurücksetzen</span>
            </Link>
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <MultiSelect
          name="year"
          defaultValue={selYears}
          onCommit={submit}
          placeholder="Alle Jahre"
          aria-label="Jahre"
          options={years.map((y) => ({ value: String(y), label: String(y) }))}
        />
        <MultiSelect
          name="type"
          defaultValue={types}
          onCommit={submit}
          placeholder="Alle Typen"
          aria-label="Tourtypen"
          options={TOUR_TYPES.map((t) => ({ value: t, label: TOUR_TYPE_LABELS[t] }))}
        />
        {tab === "done" && (
          <NativeSelect name="aborted" defaultValue={filters.aborted === undefined ? "" : filters.aborted ? "1" : "0"} onChange={submit} aria-label="Abgebrochene">
          <option value="">Auch abgebrochene</option>
          <option value="1">Nur abgebrochene</option>
          <option value="0">Ohne abgebrochene</option>
        </NativeSelect>
        )}
        {tab === "shared" && (
          <NativeSelect name="person" defaultValue={filters.person ?? ""} onChange={submit} aria-label="Person">
          <option value="">Alle Personen</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id === currentUserId ? `${p.name} (ich)` : p.name}
            </option>
          ))}
        </NativeSelect>
        )}
        {companions.length > 0 && (
          <MultiSelect
            name="with"
            defaultValue={withs}
            onCommit={submit}
            placeholder="Alle Tourenpartner"
            aria-label="Tourenpartner"
            options={companions}
          />
        )}
        <NativeSelect
          name="scale"
          value={scale}
          onChange={(e) => {
            setScale(e.target.value as DifficultyScale | "");
            // Grad passt nicht mehr zur neuen Skala: nach dem Rendern zuruecksetzen und absenden
            setTimeout(() => {
              const g = formRef.current?.elements.namedItem("grade");
              if (g instanceof HTMLSelectElement) g.value = "";
              submit();
            }, 0);
          }}
          aria-label="Schwierigkeitsskala"
        >
          <option value="">Alle Skalen</option>
          {DIFFICULTY_SCALES.map((s) => (
            <option key={s} value={s}>
              {SCALES[s].label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          name="grade"
          defaultValue={filters.gradeFrom ?? ""}
          onChange={submit}
          disabled={!scale || SCALES[scale].grades.length === 0}
          aria-label="Mindestgrad"
        >
          <option value="">Ab Grad …</option>
          {scale && SCALES[scale].grades.map((g) => (
            <option key={g} value={g}>
              ab {g}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="sort" defaultValue={filters.sort ?? "date_desc"} onChange={submit} aria-label="Sortierung">
          <option value="date_desc">Neueste zuerst</option>
          <option value="date_asc">Älteste zuerst</option>
        </NativeSelect>
      </div>
    </form>
  );
}
