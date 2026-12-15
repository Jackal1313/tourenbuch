"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SCALES } from "@/lib/difficulty";
import { DIFFICULTY_SCALES, type DifficultyScale } from "@/lib/types";
import { DifficultyBadge } from "./difficulty-badge";
import type { DifficultyDraft } from "./form-types";

interface Props {
  value: DifficultyDraft[];
  onChange: (next: DifficultyDraft[]) => void;
  defaultScale: DifficultyScale;
  error?: string;
}

/** Mehrere Schwierigkeiten (Skala + Grad), z. B. Hochtour + WI-Passage. */
export function DifficultyEditor({ value, onChange, defaultScale, error }: Props) {
  const update = (key: string, patch: Partial<DifficultyDraft>) => onChange(value.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  return (
    <div className="space-y-2">
      {value.map((d) => {
        const def = SCALES[d.scale];
        return (
          <div key={d.key} className="flex flex-wrap items-center gap-2">
            <NativeSelect
              aria-label="Skala"
              className="w-auto min-w-44 flex-1 sm:flex-none"
              value={d.scale}
              onChange={(e) => update(d.key, { scale: e.target.value as DifficultyScale, grade: "" })}
            >
              {DIFFICULTY_SCALES.map((s) => (
                <option key={s} value={s}>
                  {SCALES[s].label}
                </option>
              ))}
            </NativeSelect>
            {def.grades.length > 0 ? (
              <NativeSelect aria-label="Grad" className="w-28" value={d.grade} onChange={(e) => update(d.key, { grade: e.target.value })}>
                <option value="">Grad …</option>
                {def.grades.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input aria-label="Grad (Text)" className="w-36" placeholder="Beschreibung" maxLength={40} value={d.grade} onChange={(e) => update(d.key, { grade: e.target.value })} />
            )}
            {d.grade && <DifficultyBadge scale={d.scale} grade={d.grade} />}
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Schwierigkeit entfernen" onClick={() => onChange(value.filter((x) => x.key !== d.key))}>
              <Trash2Icon aria-hidden />
            </Button>
          </div>
        );
      })}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...value, { key: `d${Date.now()}${value.length}`, scale: defaultScale, grade: "" }])}
      >
        <PlusIcon aria-hidden /> Schwierigkeit hinzufügen
      </Button>
    </div>
  );
}
