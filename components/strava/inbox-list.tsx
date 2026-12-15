"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArchiveRestoreIcon, BookPlusIcon, EyeOffIcon, InboxIcon, SparklesIcon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import {
  clearRemoteFlagsAction,
  ignoreInboxAction,
  importInboxAction,
  restoreInboxAction,
  type InboxActionResult,
} from "@/app/(app)/strava/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDuration } from "@/lib/dates";
import { formatKm } from "@/lib/format";
import { TOUR_TYPE_LABELS, TOUR_VISIBILITY_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { TOUR_TYPES, TOUR_VISIBILITIES, type StravaInboxState } from "@/lib/types";

export interface InboxListItem {
  id: string;
  name: string;
  type: string;
  typeLabel: string;
  startDate: string;
  distance: number | null;
  elevGain: number | null;
  movingTime: number | null;
  /** SVG-Pfad (viewBox 0 0 64 64) der Mini-Karte. */
  path: string | null;
  state: StravaInboxState;
  tourId: string | null;
  suggested: boolean;
  importError: string | null;
  remoteUpdated: boolean;
  remoteDeleted: boolean;
}

const dateFmt = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });

function selectable(item: InboxListItem): boolean {
  if (item.state === "pending" || item.state === "ignored") return true;
  return item.state === "imported" && (item.remoteUpdated || item.remoteDeleted);
}

/** Liste mit Mehrfachauswahl: Checkboxen, "alle auswaehlen" (gefilterte Liste), Shift-Klick fuer Bereiche. */
export function InboxList({ items, state }: { items: InboxListItem[]; state: StravaInboxState }) {
  const selectableIds = useMemo(() => items.filter(selectable).map((i) => i.id), [items]);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(state === "pending" ? items.filter((i) => i.suggested && selectable(i)).map((i) => i.id) : []),
  );
  const lastIndex = useRef<number | null>(null);
  const [tourType, setTourType] = useState("");
  const [visibility, setVisibility] = useState("private");
  const [pending, startTransition] = useTransition();

  // Nur IDs beruecksichtigen, die (noch) in der Liste stehen
  const current = useMemo(() => new Set(selectableIds.filter((id) => selected.has(id))), [selectableIds, selected]);
  const count = current.size;
  const allSelected = count > 0 && count === selectableIds.length;
  const suggestedCount = items.filter((i) => i.suggested && selectable(i)).length;

  function toggle(index: number, shift: boolean) {
    const item = items[index];
    if (!item || !selectable(item)) return;
    const next = new Set(current);
    const target = !current.has(item.id);
    if (shift && lastIndex.current !== null) {
      const [a, b] = [Math.min(lastIndex.current, index), Math.max(lastIndex.current, index)];
      for (let i = a; i <= b; i++) {
        const it = items[i]!;
        if (!selectable(it)) continue;
        if (target) next.add(it.id);
        else next.delete(it.id);
      }
    } else if (target) next.add(item.id);
    else next.delete(item.id);
    lastIndex.current = index;
    setSelected(next);
  }

  function run(action: () => Promise<InboxActionResult>) {
    startTransition(async () => {
      try {
        const res = await action();
        if (res.ok) {
          toast.success(res.message);
          setSelected(new Set());
          lastIndex.current = null;
        } else toast.error(res.message);
      } catch {
        toast.error("Aktion fehlgeschlagen. Bitte erneut versuchen.");
      }
    });
  }

  const ids = [...current];
  const anyRemote = items.some((i) => i.remoteUpdated || i.remoteDeleted);

  if (!items.length) {
    return (
      <div className="rounded-xl border border-dashed p-10 text-center">
        <InboxIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
        <p className="mt-3 font-medium">Keine Einträge für diesen Filter.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="sticky top-14 z-30 -mx-4 space-y-2 border-b bg-background/95 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:px-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={allSelected}
              ref={(el) => {
                if (el) el.indeterminate = count > 0 && !allSelected;
              }}
              disabled={!selectableIds.length}
              onChange={() => {
                setSelected(allSelected ? new Set() : new Set(selectableIds));
                lastIndex.current = null;
              }}
            />
            Alle auswählen
          </label>
          <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
            {count} von {selectableIds.length} ausgewählt
          </span>
          {state === "pending" && suggestedCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelected(new Set(items.filter((i) => i.suggested && selectable(i)).map((i) => i.id)))}
            >
              <SparklesIcon aria-hidden /> Vorschläge ({suggestedCount})
            </Button>
          )}
        </div>

        {(state === "pending" || state === "ignored") && (
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              aria-label="Tourtyp für die Auswahl"
              value={tourType}
              onChange={(e) => setTourType(e.target.value)}
              className="w-auto min-w-40 flex-1 sm:flex-none"
            >
              <option value="">Tourtyp automatisch</option>
              {TOUR_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TOUR_TYPE_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label="Sichtbarkeit für die Auswahl"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
              className="w-auto min-w-36 flex-1 sm:flex-none"
            >
              {TOUR_VISIBILITIES.map((v) => (
                <option key={v} value={v}>
                  {v === "groups" ? "Meine Gruppen" : TOUR_VISIBILITY_LABELS[v]}
                </option>
              ))}
            </NativeSelect>
            <Button
              type="button"
              disabled={!count || pending}
              onClick={() => run(() => importInboxAction(ids, { tourType: tourType || undefined, visibility }))}
            >
              <BookPlusIcon aria-hidden /> Ins Tourenbuch
            </Button>
            {state === "pending" ? (
              <Button type="button" variant="outline" disabled={!count || pending} onClick={() => run(() => ignoreInboxAction(ids))}>
                <EyeOffIcon aria-hidden /> Ignorieren
              </Button>
            ) : (
              <Button type="button" variant="outline" disabled={!count || pending} onClick={() => run(() => restoreInboxAction(ids))}>
                <ArchiveRestoreIcon aria-hidden /> Zurückholen
              </Button>
            )}
          </div>
        )}
        {state === "imported" && anyRemote && (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" disabled={!count || pending} onClick={() => run(() => clearRemoteFlagsAction(ids))}>
              Hinweis entfernen
            </Button>
          </div>
        )}
      </div>

      <ul className="divide-y rounded-xl border bg-card">
        {items.map((item, index) => {
          const canSelect = selectable(item);
          const checked = current.has(item.id);
          return (
            <li key={item.id} className={cn("flex items-center gap-3 px-3 py-2.5", checked && "bg-accent/40")}>
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary disabled:opacity-30"
                aria-label={`${item.name} auswählen`}
                checked={checked}
                disabled={!canSelect}
                onChange={(e) => toggle(index, (e.nativeEvent as MouseEvent).shiftKey === true)}
              />
              <MiniMap path={item.path} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="truncate font-medium">{item.name}</span>
                  {item.suggested && state === "pending" && <Badge variant="secondary">Vorschlag</Badge>}
                  {item.remoteUpdated && <Badge variant="outline">In Strava geändert</Badge>}
                  {item.remoteDeleted && <Badge variant="destructive">In Strava gelöscht</Badge>}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground tabular-nums">
                  <span>{dateFmt.format(new Date(item.startDate))}</span>
                  <span>{item.typeLabel}</span>
                  {item.distance != null && <span>{formatKm(item.distance)}</span>}
                  {item.elevGain != null && <span>{Math.round(item.elevGain).toLocaleString("de-DE")} Hm</span>}
                  {item.movingTime != null && item.movingTime > 0 && <span>{formatDuration(item.movingTime)} h</span>}
                </div>
                {item.importError && (
                  <p className="mt-1 flex items-center gap-1 text-sm text-destructive">
                    <TriangleAlertIcon className="size-3.5" aria-hidden /> {item.importError}
                  </p>
                )}
              </div>
              {item.tourId && (
                <Button asChild variant="ghost" size="sm" className="shrink-0">
                  <Link href={`/tours/${item.tourId}`}>Zur Tour</Link>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function MiniMap({ path }: { path: string | null }) {
  return (
    <svg viewBox="0 0 64 64" className="size-14 shrink-0 rounded-md border bg-muted/50" aria-hidden>
      {path ? (
        <path d={path} fill="none" stroke="var(--color-alpenglow)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <text x="32" y="36" textAnchor="middle" fontSize="9" fill="currentColor" className="text-muted-foreground">
          ohne Karte
        </text>
      )}
    </svg>
  );
}
