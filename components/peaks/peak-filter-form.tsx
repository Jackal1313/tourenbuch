"use client";

import { useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PEAK_SORT_LABELS, PEAK_SORTS, UNVISITED_MIN_ELES, type PeakSort } from "@/lib/peak-book";

interface Props {
  view: "visited" | "unvisited";
  q: string;
  sort: PeakSort;
  minEle: number;
  mainOnly: boolean;
}

/**
 * Filterleiste des Gipfelbuchs. Sendet per Client-Navigation (statt Seitenneuladen), damit die
 * Karte erhalten bleibt und Zoom/Ausschnitt nach dem Filtern gleich bleiben.
 */
export function PeakFilterForm({ view, q, sort, minEle, mainOnly }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    const form = formRef.current;
    if (!form) return;
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (typeof v === "string" && v !== "") params.set(k, v);
    startTransition(() => router.replace(`${pathname}${params.size ? `?${params}` : ""}`, { scroll: false }));
  };

  return (
    <form
      ref={formRef}
      action="/peaks"
      method="get"
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {view === "unvisited" && <input type="hidden" name="view" value="unvisited" />}
      <div className="relative min-w-48 flex-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input type="search" name="q" defaultValue={q} placeholder="Gipfel oder Route suchen" aria-label="Suche" className="h-9 pl-8" />
      </div>
      {view === "visited" && (
        <NativeSelect name="sort" defaultValue={sort} onChange={submit} aria-label="Sortierung" className="h-9 w-auto min-w-40">
          {PEAK_SORTS.map((s) => (
            <option key={s} value={s}>
              Sortiert nach: {PEAK_SORT_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
      )}
      <NativeSelect name="minEle" defaultValue={String(minEle)} onChange={submit} aria-label="Mindesthöhe nicht besuchter Gipfel" className="h-9 w-auto min-w-32">
        {UNVISITED_MIN_ELES.map((m) => (
          <option key={m} value={m}>
            {m === 0 ? "Alle Höhen" : `ab ${m} m`}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect name="rank" defaultValue={mainOnly ? "main" : "all"} onChange={submit} aria-label="Haupt- und Nebengipfel" className="h-9 w-auto min-w-40">
        <option value="main">Nur Hauptgipfel</option>
        <option value="all">Auch Nebengipfel</option>
      </NativeSelect>
      <Button type="submit" size="lg" disabled={pending}>
        Anwenden
      </Button>
    </form>
  );
}
