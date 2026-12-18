"use client";

import Link from "next/link";
import { restoreStaySuggestionsAction } from "@/app/(app)/huts/stay-actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { formatDateDE } from "@/lib/dates";
import { HUT_STAY_KIND_LABELS } from "@/lib/labels";
import type { StaySuggestionView } from "@/lib/db/repos/hut-stays";

/** Abgelehnte Hütten-Vorschläge (eingeklappt) mit "Wiederherstellen". */
export function DismissedStays({ suggestions }: { suggestions: StaySuggestionView[] }) {
  return (
    <details className="rounded-xl border bg-card/50 p-3">
      <summary className="cursor-pointer text-sm font-medium">Abgelehnte Vorschläge ({suggestions.length})</summary>
      <ul className="mt-3 space-y-2">
        {suggestions.map((s) => (
          <li key={s.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
            <div className="min-w-0 space-y-1">
              <p className="font-medium">{s.hutName}</p>
              <p className="text-sm text-muted-foreground tabular-nums">
                {formatDateDE(s.date)} · {HUT_STAY_KIND_LABELS[s.kind]}
                {s.kind === "overnight" && s.nights > 1 ? ` · ${s.nights} Nächte` : ""}
              </p>
              {s.tours.length > 0 && (
                <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  {s.tours.map((t) => (
                    <li key={t.id}>
                      <Link href={`/tours/${t.id}`} className="underline-offset-4 hover:underline">
                        {t.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <ActionForm action={restoreStaySuggestionsAction} resetOnSuccess={false} className="flex">
              {(pending) => (
                <>
                  <input type="hidden" name="pick" value={s.key} />
                  <Button type="submit" variant="outline" size="sm" disabled={pending} aria-label={`${s.hutName} wiederherstellen`}>
                    Wiederherstellen
                  </Button>
                </>
              )}
            </ActionForm>
          </li>
        ))}
      </ul>
    </details>
  );
}
