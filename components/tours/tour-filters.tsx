"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  currentUserId: string;
}

/** Filterleiste als GET-Formular; Aenderungen an Auswahlfeldern senden sofort ab (Textsuche per Enter/Button). */
export function TourFiltersBar({ filters, tab, years, people, currentUserId }: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const [scale, setScale] = useState<DifficultyScale | "">(filters.difficultyScale ?? "");
  const submit = () => formRef.current?.requestSubmit();
  const type = [filters.type ?? []].flat()[0] ?? "";
  const active = Boolean(type || filters.year || filters.search || (tab === "shared" && filters.person) || filters.difficultyScale || filters.aborted !== undefined);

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
        <NativeSelect name="year" defaultValue={filters.year ?? ""} onChange={submit} aria-label="Jahr">
          <option value="">Alle Jahre</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="type" defaultValue={type} onChange={submit} aria-label="Tourtyp">
          <option value="">Alle Typen</option>
          {TOUR_TYPES.map((t) => (
            <option key={t} value={t}>
              {TOUR_TYPE_LABELS[t]}
            </option>
          ))}
        </NativeSelect>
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
