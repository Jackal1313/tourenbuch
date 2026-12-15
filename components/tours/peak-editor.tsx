"use client";

import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, MountainIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { SCALES } from "@/lib/difficulty";
import { DIFFICULTY_SCALES, type DifficultyScale } from "@/lib/types";
import { Autocomplete } from "./autocomplete";
import { newKey, type PeakDraft, type RouteDraft } from "./form-types";

interface PeakHit {
  osmId: number;
  name: string;
  ele: number | null;
}
interface RouteHit {
  id: string;
  name: string;
  peakName: string;
  defaultScale: DifficultyScale | null;
  defaultGrade: string | null;
}

interface Props {
  value: PeakDraft[];
  onChange: (next: PeakDraft[]) => void;
  /** Standard-Schwierigkeit einer gewaehlten Route in die Tour uebernehmen. */
  onApplyDifficulty: (scale: DifficultyScale, grade: string) => void;
  suggestions: PeakHit[];
  error?: string;
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T[]> {
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  return (await res.json()) as T[];
}

export function PeakEditor({ value, onChange, onApplyDifficulty, suggestions, error }: Props) {
  const [query, setQuery] = useState("");
  const has = (p: PeakHit) => value.some((v) => (v.osmId && v.osmId === p.osmId) || v.name.toLowerCase() === p.name.toLowerCase());
  const add = (p: { osmId: number | null; name: string; ele: number | null }) => {
    if (value.some((v) => (p.osmId && v.osmId === p.osmId) || v.name.toLowerCase() === p.name.toLowerCase())) return;
    onChange([...value, { key: newKey(), osmId: p.osmId, name: p.name, ele: p.ele, up: null, down: null, showDown: false }]);
  };
  const patch = (key: string, p: Partial<PeakDraft>) => onChange(value.map((v) => (v.key === key ? { ...v, ...p } : v)));
  const open = suggestions.filter((s) => !has(s));

  return (
    <div className="space-y-3">
      {open.length > 0 && (
        <div className="rounded-lg border border-dashed border-glacier/50 bg-glacier/5 p-3 text-sm">
          <p className="mb-2 font-medium">Gipfel am Track gefunden</p>
          <div className="flex flex-wrap gap-2">
            {open.map((s) => (
              <Button key={s.osmId} type="button" size="sm" variant="outline" onClick={() => add(s)}>
                <PlusIcon aria-hidden /> {s.name}
                {s.ele ? ` (${s.ele} m)` : ""}
              </Button>
            ))}
            {open.length > 1 && (
              <Button type="button" size="sm" variant="secondary" onClick={() => open.forEach(add)}>
                Alle übernehmen
              </Button>
            )}
          </div>
        </div>
      )}

      {value.map((p) => (
        <PeakCard key={p.key} peak={p} onPatch={(x) => patch(p.key, x)} onRemove={() => onChange(value.filter((v) => v.key !== p.key))} onApplyDifficulty={onApplyDifficulty} />
      ))}

      <Autocomplete<PeakHit>
        value={query}
        onValueChange={setQuery}
        ariaLabel="Gipfel hinzufügen"
        placeholder="Gipfel suchen und hinzufügen …"
        invalid={Boolean(error)}
        fetchItems={(q, signal) => getJson<PeakHit>(`/api/peaks?q=${encodeURIComponent(q)}`, signal)}
        itemKey={(p) => String(p.osmId)}
        renderItem={(p) => (
          <span className="flex items-baseline justify-between gap-3">
            <span>{p.name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{p.ele ? `${p.ele} m` : ""}</span>
          </span>
        )}
        onSelect={(p) => {
          add(p);
          setQuery("");
        }}
        createLabel={(t) => `„${t}“ als eigenen Gipfel hinzufügen`}
        onCreate={(t) => {
          add({ osmId: null, name: t, ele: null });
          setQuery("");
        }}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

function PeakCard({
  peak,
  onPatch,
  onRemove,
  onApplyDifficulty,
}: {
  peak: PeakDraft;
  onPatch: (p: Partial<PeakDraft>) => void;
  onRemove: () => void;
  onApplyDifficulty: (scale: DifficultyScale, grade: string) => void;
}) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          <MountainIcon className="size-4 text-latsche" aria-hidden />
          {peak.name}
          {peak.ele ? <span className="text-sm font-normal text-muted-foreground tabular-nums">{peak.ele} m</span> : null}
          {!peak.osmId && <span className="text-xs font-normal text-muted-foreground">(eigener Eintrag)</span>}
        </p>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`${peak.name} entfernen`} onClick={onRemove}>
          <Trash2Icon aria-hidden />
        </Button>
      </div>
      <div className="mt-2 space-y-2">
        <RouteField
          label={peak.showDown ? "Aufstieg" : "Route"}
          icon={peak.showDown ? <ArrowUpIcon className="size-3.5" aria-hidden /> : null}
          peak={peak}
          route={peak.up}
          onChange={(up) => onPatch({ up })}
          onApplyDifficulty={onApplyDifficulty}
        />
        {peak.showDown ? (
          <RouteField
            label="Abstieg"
            icon={<ArrowDownIcon className="size-3.5" aria-hidden />}
            peak={peak}
            route={peak.down}
            onChange={(down) => onPatch({ down })}
            onApplyDifficulty={onApplyDifficulty}
            onRemove={() => onPatch({ showDown: false, down: null })}
          />
        ) : (
          <Button type="button" variant="ghost" size="xs" onClick={() => onPatch({ showDown: true })}>
            <PlusIcon aria-hidden /> Abstieg über andere Route
          </Button>
        )}
      </div>
    </div>
  );
}

function RouteField({
  label,
  icon,
  peak,
  route,
  onChange,
  onApplyDifficulty,
  onRemove,
}: {
  label: string;
  icon: React.ReactNode;
  peak: PeakDraft;
  route: RouteDraft | null;
  onChange: (r: RouteDraft | null) => void;
  onApplyDifficulty: (scale: DifficultyScale, grade: string) => void;
  onRemove?: () => void;
}) {
  const text = route?.name ?? "";
  const isNew = Boolean(route && !route.routeId && route.name.trim());
  const fromCatalog = route?.routeId && route.scale && route.grade ? { scale: route.scale, grade: route.grade } : null;
  const setText = (name: string) => onChange(name.trim() ? { routeId: null, name, scale: route && !route.routeId ? route.scale : null, grade: route && !route.routeId ? route.grade : null } : null);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
          {icon}
          {label}
        </span>
        {onRemove && (
          <Button type="button" variant="ghost" size="xs" onClick={onRemove}>
            Entfernen
          </Button>
        )}
      </div>
      <Autocomplete<RouteHit>
        value={text}
        onValueChange={setText}
        ariaLabel={`${label} für ${peak.name}`}
        placeholder="Route, z. B. Normalweg oder Stüdlgrat"
        minChars={1}
        fetchItems={(q, signal) => {
          const p = new URLSearchParams({ q, peakName: peak.name });
          if (peak.osmId) p.set("peakOsmId", String(peak.osmId));
          return getJson<RouteHit>(`/api/routes?${p}`, signal);
        }}
        itemKey={(r) => r.id}
        renderItem={(r) => (
          <span className="flex items-baseline justify-between gap-3">
            <span>{r.name}</span>
            {r.defaultScale && r.defaultGrade && <span className="text-xs text-muted-foreground">{r.defaultGrade}</span>}
          </span>
        )}
        onSelect={(r) => onChange({ routeId: r.id, name: r.name, scale: r.defaultScale, grade: r.defaultGrade })}
      />
      {fromCatalog && (
        <Button type="button" variant="link" size="xs" className="mt-1 h-auto p-0" onClick={() => onApplyDifficulty(fromCatalog.scale, fromCatalog.grade)}>
          Schwierigkeit der Route übernehmen ({fromCatalog.grade})
        </Button>
      )}
      {isNew && route && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Neue Route – wird im Katalog angelegt. Standard-Schwierigkeit (optional):</span>
          <NativeSelect
            aria-label="Skala der neuen Route"
            className="h-7 w-auto min-w-36 text-xs"
            value={route.scale ?? ""}
            onChange={(e) => onChange({ ...route, scale: (e.target.value || null) as DifficultyScale | null, grade: null })}
          >
            <option value="">–</option>
            {DIFFICULTY_SCALES.filter((s) => s !== "free").map((s) => (
              <option key={s} value={s}>
                {SCALES[s].label}
              </option>
            ))}
          </NativeSelect>
          {route.scale && (
            <NativeSelect
              aria-label="Grad der neuen Route"
              className="h-7 w-24 text-xs"
              value={route.grade ?? ""}
              onChange={(e) => onChange({ ...route, grade: e.target.value || null })}
            >
              <option value="">Grad</option>
              {SCALES[route.scale].grades.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </NativeSelect>
          )}
        </div>
      )}
    </div>
  );
}
