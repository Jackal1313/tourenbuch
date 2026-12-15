"use client";

import { DateInputDE } from "@/components/ui/de-date-time-input";
import { useState } from "react";
import { HouseIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { HUT_STAY_KIND_LABELS } from "@/lib/labels";
import { HUT_STAY_KINDS, type HutStayKind } from "@/lib/types";
import { Autocomplete } from "./autocomplete";
import { newKey, type HutDraft, type HutSuggestion } from "./form-types";

interface HutHit {
  ref: string;
  name: string;
  ele: number | null;
  range: string | null;
}

interface Props {
  value: HutDraft[];
  onChange: (next: HutDraft[]) => void;
  /** Vorschlaege: am Track gefunden oder aus einem Import eindeutig erkannt. Nichts davon wird ungefragt uebernommen. */
  suggestions: HutSuggestion[];
  /** Namen aus einem Import ohne eindeutigen Treffer im Katalog. */
  unmatched?: string[];
  status: "planned" | "done" | "aborted";
  tourDate: string;
  error?: string;
}

async function searchHuts(q: string, signal: AbortSignal): Promise<HutHit[]> {
  const res = await fetch(`/api/huts?q=${encodeURIComponent(q)}`, { signal });
  return res.ok ? ((await res.json()) as HutHit[]) : [];
}

export function HutEditor({ value, onChange, suggestions, unmatched = [], status, tourDate, error }: Props) {
  const [query, setQuery] = useState("");
  const planned = status === "planned";
  const has = (ref: string) => value.some((v) => v.ref === ref);
  const add = (h: { ref: string; name: string; ele: number | null }, kind: HutStayKind = "stop") => {
    if (has(h.ref)) return;
    onChange([...value, { key: newKey(), ref: h.ref, name: h.name, ele: h.ele, kind, date: "", nights: kind === "overnight" ? 1 : 0, createVisit: !planned }]);
  };
  const patch = (key: string, p: Partial<HutDraft>) => onChange(value.map((v) => (v.key === key ? { ...v, ...p } : v)));
  const open = suggestions.filter((s) => !has(s.ref));

  return (
    <div className="space-y-3">
      {open.length > 0 && (
        <div className="rounded-lg border border-dashed border-glacier/50 bg-glacier/5 p-3 text-sm">
          <p className="mb-2 font-medium">Hütten gefunden (Vorschlag, wird erst mit „Hinzufügen“ übernommen)</p>
          <div className="flex flex-wrap gap-2">
            {open.map((s) => (
              <Button key={s.ref} type="button" size="sm" variant="outline" onClick={() => add(s)}>
                <PlusIcon aria-hidden /> {s.name}
                {s.ele ? ` (${s.ele} m)` : ""}
              </Button>
            ))}
          </div>
        </div>
      )}
      {unmatched.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Laut Quelle, aber nicht eindeutig im Katalog gefunden: {unmatched.join(", ")}. Bitte unten suchen oder manuell anlegen.
        </p>
      )}

      {value.map((h) => (
        <div key={h.key} className="space-y-2 rounded-lg border bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-2 font-medium">
              <HouseIcon className="size-4 text-latsche" aria-hidden />
              {h.name}
              {h.ele ? <span className="text-sm font-normal text-muted-foreground tabular-nums">{h.ele} m</span> : null}
            </p>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`${h.name} entfernen`} onClick={() => onChange(value.filter((v) => v.key !== h.key))}>
              <Trash2Icon aria-hidden />
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-xs text-muted-foreground">
              Art
              <NativeSelect
                aria-label={`Art für ${h.name}`}
                value={h.kind}
                onChange={(e) => {
                  const kind = e.target.value as HutStayKind;
                  patch(h.key, { kind, nights: kind === "overnight" ? Math.max(1, h.nights) : 0 });
                }}
              >
                {HUT_STAY_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {HUT_STAY_KIND_LABELS[k]}
                  </option>
                ))}
              </NativeSelect>
            </label>
            {h.kind === "overnight" && (
              <label className="space-y-1 text-xs text-muted-foreground">
                Nächte
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={60}
                  value={h.nights}
                  aria-label={`Nächte in ${h.name}`}
                  onChange={(e) => patch(h.key, { nights: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })}
                />
              </label>
            )}
            <label className="space-y-1 text-xs text-muted-foreground">
              Datum {tourDate ? "(leer = Tourdatum)" : ""}
              <DateInputDE name={`hutdate-${h.key}`} value={h.date} aria-label={`Datum für ${h.name}`} onChange={(iso) => patch(h.key, { date: iso })} />
            </label>
          </div>
          <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={h.createVisit && !planned}
              disabled={planned}
              onChange={(e) => patch(h.key, { createVisit: e.target.checked })}
              className="size-4 accent-[var(--primary)]"
            />
            <span>
              Besuch im Hüttenbuch eintragen
              {planned && <span className="block text-xs text-muted-foreground">Erst bei einer gemachten Tour möglich.</span>}
            </span>
          </label>
        </div>
      ))}

      <Autocomplete<HutHit>
        value={query}
        onValueChange={setQuery}
        ariaLabel="Hütte hinzufügen"
        placeholder="Hütte suchen und hinzufügen …"
        invalid={Boolean(error)}
        fetchItems={searchHuts}
        itemKey={(h) => h.ref}
        renderItem={(h) => (
          <span className="flex items-baseline justify-between gap-3">
            <span>
              {h.name}
              {h.range && <span className="ml-2 text-xs text-muted-foreground">{h.range}</span>}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">{h.ele ? `${h.ele} m` : ""}</span>
          </span>
        )}
        onSelect={(h) => {
          add(h);
          setQuery("");
        }}
      />
      <p className="text-xs text-muted-foreground">
        Fehlt eine Hütte (Alm, Gasthaus, Biwak)? Unter <a href="/huts/new" className="underline" target="_blank" rel="noreferrer">Hütten → Neue Hütte</a> anlegen und hier suchen.
      </p>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
