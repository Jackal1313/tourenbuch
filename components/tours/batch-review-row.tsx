"use client";

import Link from "next/link";
import { AlertTriangleIcon, CheckCircle2Icon, LoaderCircleIcon, XCircleIcon } from "lucide-react";
import { CompanionEditor } from "@/components/tours/companion-editor";
import { Button } from "@/components/ui/button";
import { DateInputDE } from "@/components/ui/de-date-time-input";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { CompanionChip, CompanionOptions } from "@/lib/companions";
import { formatDateDE, formatDuration } from "@/lib/dates";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import { TOUR_TYPES, type TourType } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { BatchKind } from "@/lib/batch-import";

export interface BatchPreview {
  title: string | null;
  date: string | null;
  startTime: string | null;
  distanceKm: number;
  ascentM: number | null;
  descentM: number | null;
  durationS: number | null;
  maxAltM: number | null;
  peaks: { osmId: number; name: string; ele: number | null }[];
  huts: { ref: string; name: string; ele: number | null }[];
  pointCount: number;
}

export type BatchRowState = "queued" | "parsing" | "ready" | "error" | "saving" | "saved" | "failed";

export interface BatchRowData {
  key: string;
  file: File;
  state: BatchRowState;
  error?: string;
  preview?: BatchPreview;
  selected: boolean;
  title: string;
  /** ISO oder leer. */
  date: string;
  type: TourType;
  pickedPeaks: number[];
  pickedHuts: string[];
  /** Begleitung (nur bei gemachten Touren). */
  companions: CompanionChip[];
  /** Dubletten aus der Datenbank (Server-Abfrage). */
  serverDuplicates: { id: string; title: string; date: string | null }[];
  /** Schluessel (Datum|Distanz) der letzten Dublettenabfrage. */
  checkedKey?: string;
  tourId?: string;
}

/** Fehler einer auswaehlbaren, gelesenen Zeile, die das Speichern blockiert (sonst null). */
export function rowProblem(r: BatchRowData, kind: BatchKind): string | null {
  if (r.state !== "ready" && r.state !== "failed") return null;
  if (!r.title.trim()) return "Titel fehlt.";
  if (kind === "done" && !r.date) return "Datum fehlt.";
  return null;
}

export function distanceMOf(r: BatchRowData): number | null {
  return r.preview ? Math.round(r.preview.distanceKm * 1000) : null;
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
        on ? "border-latsche bg-latsche/15 font-medium" : "border-border bg-background text-muted-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

const km = (n: number) => `${String(n).replace(".", ",")} km`;

export function BatchReviewRow({
  row,
  kind,
  internalDuplicates,
  onChange,
  onRemove,
  disabled,
  options,
  onApplyCompanionsToAll,
}: {
  row: BatchRowData;
  kind: BatchKind;
  /** Titel anderer Zeilen dieses Durchgangs mit gleichem Datum und aehnlicher Distanz. */
  internalDuplicates: string[];
  onChange: (patch: Partial<BatchRowData>) => void;
  onRemove: () => void;
  disabled: boolean;
  /** Auswahl fuer die Begleitung (einmal je Durchgang geladen; null = laedt). */
  options?: CompanionOptions | null;
  /** Begleitung dieser Zeile fuer alle anderen bearbeitbaren Zeilen uebernehmen. */
  onApplyCompanionsToAll?: () => void;
}) {
  const p = row.preview;
  const problem = row.selected ? rowProblem(row, kind) : null;
  const editable = (row.state === "ready" || row.state === "failed") && !disabled;
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <li className={cn("space-y-3 rounded-xl border bg-card p-3 text-sm", !row.selected && row.state === "ready" && "opacity-60")} data-testid="batch-row">
      <div className="flex flex-wrap items-center gap-2">
        {(row.state === "ready" || row.state === "failed") && (
          <input
            type="checkbox"
            className="size-4 accent-[var(--primary)]"
            checked={row.selected}
            disabled={disabled}
            onChange={(e) => onChange({ selected: e.target.checked })}
            aria-label={`${row.file.name} übernehmen`}
          />
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{row.file.name}</span>
        {(row.state === "queued" || row.state === "parsing") && (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden /> {row.state === "parsing" ? "Wird gelesen …" : "Wartet …"}
          </span>
        )}
        {row.state === "saving" && (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden /> Speichert …
          </span>
        )}
        {row.state === "saved" && row.tourId && (
          <span className="flex items-center gap-1.5 text-latsche">
            <CheckCircle2Icon className="size-4" aria-hidden /> Gespeichert:{" "}
            <Link href={`/tours/${row.tourId}`} className="underline">
              {row.title}
            </Link>
          </span>
        )}
        {(row.state === "error" || row.state === "failed") && (
          <span role="alert" className="flex items-center gap-1.5 text-destructive">
            <XCircleIcon className="size-4" aria-hidden /> {row.error}
          </span>
        )}
        {row.state !== "saving" && row.state !== "saved" && !disabled && (
          <button type="button" onClick={onRemove} className="text-xs text-muted-foreground underline" aria-label={`${row.file.name} entfernen`}>
            Entfernen
          </button>
        )}
      </div>

      {p && (row.state === "ready" || row.state === "failed") && (
        <>
          <div className="grid gap-3 sm:grid-cols-[1fr_9rem_11rem]">
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground" htmlFor={`t-${row.key}`}>
                Titel
              </label>
              <Input
                id={`t-${row.key}`}
                aria-label={`Titel ${row.file.name}`}
                value={row.title}
                maxLength={200}
                disabled={!editable}
                onChange={(e) => onChange({ title: e.target.value })}
                aria-invalid={(row.selected && !row.title.trim()) || undefined}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground" htmlFor={`d-${row.key}`}>
                {kind === "done" ? "Datum (Pflicht)" : "Datum (optional)"}
              </label>
              <DateInputDE
                id={`d-${row.key}`}
                name={`date-${row.key}`}
                aria-label={`Datum ${row.file.name}`}
                value={row.date}
                disabled={!editable}
                onChange={(iso) => onChange({ date: iso })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground" htmlFor={`y-${row.key}`}>
                Tourtyp
              </label>
              <NativeSelect
                id={`y-${row.key}`}
                aria-label={`Tourtyp ${row.file.name}`}
                value={row.type}
                disabled={!editable}
                onChange={(e) => onChange({ type: e.target.value as TourType })}
              >
                {TOUR_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TOUR_TYPE_LABELS[t]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            {[
              km(p.distanceKm),
              p.ascentM != null && `${p.ascentM} Hm ↑`,
              p.descentM != null && `${p.descentM} Hm ↓`,
              p.durationS != null && `${formatDuration(p.durationS)} h`,
              p.maxAltM != null && `max. ${p.maxAltM} m`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>

          {p.peaks.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Gipfel am Track:</span>
              {p.peaks.map((pk) => (
                <Chip key={pk.osmId} on={row.pickedPeaks.includes(pk.osmId)} onClick={() => editable && onChange({ pickedPeaks: toggle(row.pickedPeaks, pk.osmId) })}>
                  {pk.name}
                  {pk.ele != null ? ` (${pk.ele} m)` : ""}
                </Chip>
              ))}
            </div>
          )}
          {p.huts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Hütten am Track:</span>
              {p.huts.map((h) => (
                <Chip key={h.ref} on={row.pickedHuts.includes(h.ref)} onClick={() => editable && onChange({ pickedHuts: toggle(row.pickedHuts, h.ref) })}>
                  {h.name}
                </Chip>
              ))}
            </div>
          )}

          {kind === "done" && (
            <div className="space-y-2 rounded-lg border border-dashed p-2.5">
              <p className="text-xs text-muted-foreground">Begleitung (optional)</p>
              <CompanionEditor
                value={row.companions}
                onChange={(companions) => onChange({ companions })}
                options={options ?? null}
                disabled={!editable}
                idPrefix={`bc-${row.key}`}
              />
              {onApplyCompanionsToAll && row.companions.length > 0 && editable && (
                <Button type="button" variant="outline" size="sm" onClick={onApplyCompanionsToAll} aria-label={`Begleitung von ${row.file.name} für alle übernehmen`}>
                  Für alle übernehmen
                </Button>
              )}
            </div>
          )}

          {(row.serverDuplicates.length > 0 || internalDuplicates.length > 0) && (
            <div role="status" className="flex gap-2 rounded-lg border border-alpenglow/50 bg-alpenglow/10 p-2 text-xs">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-alpenglow" aria-hidden />
              <div>
                Mögliche Dublette (gleiches Datum, Strecke ±5 %):{" "}
                {row.serverDuplicates.map((d, i) => (
                  <span key={d.id}>
                    {i > 0 && ", "}
                    <Link href={`/tours/${d.id}`} className="underline" target="_blank">
                      {d.title}
                      {d.date ? ` (${formatDateDE(d.date)})` : ""}
                    </Link>
                  </span>
                ))}
                {internalDuplicates.length > 0 && (
                  <>
                    {row.serverDuplicates.length > 0 && ", "}
                    in dieser Auswahl: {internalDuplicates.join(", ")}
                  </>
                )}
                . Du kannst die Zeile abwählen.
              </div>
            </div>
          )}
          {problem && <p className="text-sm text-destructive">{problem}</p>}
        </>
      )}
    </li>
  );
}
