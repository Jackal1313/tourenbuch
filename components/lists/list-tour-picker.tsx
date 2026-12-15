"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { addTourToListAction, searchOwnToursAction, type OwnTourHit } from "@/app/(app)/lists/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateDE } from "@/lib/dates";
import { TOUR_STATUS_LABELS } from "@/lib/labels";

/** Touren aus den eigenen Touren (Ideen und gemachte) per Suche zu einer eigenen Liste hinzufügen. */
export function ListTourPicker({ listId }: { listId: string }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<OwnTourHit[] | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  // Treffer laden (entprellt); ohne Suchtext die zuletzt datierten Touren
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(
      () => {
        searchOwnToursAction(listId, query)
          .then((h) => !cancelled && setHits(h))
          .catch(() => !cancelled && setHits([]));
      },
      query ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [listId, query]);

  function add(hit: OwnTourHit) {
    startTransition(async () => {
      const res = await addTourToListAction(listId, hit.id);
      if (res.status === "error") {
        toast.error(res.message);
        return;
      }
      setHits((hs) => hs?.map((h) => (h.id === hit.id ? { ...h, inList: true } : h)) ?? hs);
      toast.success(`„${hit.title}“ hinzugefügt.`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <Input
        aria-label="Eigene Touren durchsuchen"
        placeholder="Eigene Touren suchen (Ideen und gemachte) …"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoComplete="off"
      />
      {hits === null ? (
        <p className="text-sm text-muted-foreground">Touren werden geladen …</p>
      ) : hits.length === 0 ? (
        <p className="text-sm text-muted-foreground">Keine eigenen Touren gefunden.</p>
      ) : (
        <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border" aria-label="Suchergebnisse">
          {hits.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{h.title}</span>
                <span className="text-xs text-muted-foreground">
                  {TOUR_STATUS_LABELS[h.status]}
                  {h.date ? ` · ${formatDateDE(h.date)}` : ""}
                </span>
              </span>
              {h.inList ? (
                <span className="shrink-0 text-xs text-muted-foreground">In der Liste</span>
              ) : (
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => add(h)} aria-label={`${h.title} hinzufügen`}>
                  <PlusIcon aria-hidden /> Hinzufügen
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
