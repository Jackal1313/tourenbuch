"use client";

import { useState } from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "cn";

export interface MultiSelectOption {
  value: string;
  label: string;
}

interface Props {
  /** Formularfeld-Name; je gewaehltem Wert ein Hidden-Input (GET-Formular). */
  name: string;
  options: MultiSelectOption[];
  defaultValue?: string[];
  /** Platzhalter bei leerer Auswahl, z. B. "Alle Jahre". */
  placeholder: string;
  "aria-label": string;
  /** Wird nach dem Schliessen aufgerufen, wenn sich die Auswahl geaendert hat (nach dem Rendern). */
  onCommit?: () => void;
}

/** Mehrfachauswahl als Popover mit Haekchenliste; sendet Werte als wiederholte Formularfelder. */
export function MultiSelect({ name, options, defaultValue = [], placeholder, onCommit, ...rest }: Props) {
  const [selected, setSelected] = useState<string[]>(defaultValue);
  const [initial, setInitial] = useState<string[]>(defaultValue);
  const summary = selected.length === 0 ? placeholder : selected.length === 1 ? (options.find((o) => o.value === selected[0])?.label ?? selected[0]) : `${selected.length} gewählt`;

  const toggle = (v: string) => setSelected((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]));

  return (
    <Popover
      onOpenChange={(open) => {
        if (open) return setInitial(selected);
        const changed = selected.length !== initial.length || selected.some((v) => !initial.includes(v));
        // Hidden-Inputs sind nach diesem Render aktuell
        if (changed) setTimeout(() => onCommit?.(), 0);
      }}
    >
      {selected.map((v) => (
        <input key={v} type="hidden" name={name} value={v} />
      ))}
      <PopoverTrigger
        type="button"
        aria-label={rest["aria-label"]}
        className={cn(
          "flex h-8 w-full min-w-0 items-center justify-between gap-1 rounded-lg border border-input bg-transparent px-2 py-1 text-left text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30",
          selected.length > 0 && "border-primary/60",
        )}
      >
        <span className="truncate">{summary}</span>
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </PopoverTrigger>
      <PopoverContent className="max-h-72 w-(--radix-popover-trigger-width) min-w-48 overflow-y-auto p-1">
        {selected.length > 0 && (
          <button type="button" className="w-full rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted" onClick={() => setSelected([])}>
            Auswahl aufheben
          </button>
        )}
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(o.value)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
            >
              <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on && "border-primary bg-primary text-primary-foreground")}>
                {on && <CheckIcon className="size-3" aria-hidden />}
              </span>
              <span className="truncate">{o.label}</span>
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
