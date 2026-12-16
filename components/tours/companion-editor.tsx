"use client";

import { useEffect, useId, useState } from "react";
import { UserIcon, XIcon } from "lucide-react";
import { getCompanionOptionsAction } from "@/app/(app)/tours/companion-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { addCompanion, MAX_COMPANIONS, type CompanionChip, type CompanionOptions } from "@/lib/companions";

/**
 * Auswahl der App-Nutzer und frueher genutzten Namen laden (einmal je Komponente, sobald `enabled`).
 * `null` = laedt noch bzw. nicht erreichbar (der Editor funktioniert dann mit Freitext weiter).
 */
export function useCompanionOptions(enabled = true): CompanionOptions | null {
  const [options, setOptions] = useState<CompanionOptions | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    getCompanionOptionsAction()
      .then((o) => !cancelled && setOptions(o))
      .catch(() => !cancelled && setOptions({ candidates: [], suggestions: [] }));
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return options;
}

/**
 * Begleitung bearbeiten: Chips mit Entfernen, Auswahl aus App-Nutzern und Freitext-Namen mit
 * Vorschlaegen. Enthaelt keine Formularelemente mit `name`; der Aufrufer serialisiert `value`.
 * Enter im Namensfeld fuegt hinzu und sendet das umgebende Formular nicht ab.
 */
export function CompanionEditor({
  value,
  onChange,
  options,
  disabled,
  idPrefix = "companion",
}: {
  value: CompanionChip[];
  onChange: (next: CompanionChip[]) => void;
  options: CompanionOptions | null;
  disabled?: boolean;
  idPrefix?: string;
}) {
  const [text, setText] = useState("");
  const listId = useId();
  const free = options?.suggestions ?? [];
  const takenUsers = new Set(value.flatMap((c) => (c.userId ? [c.userId] : [])));
  const candidates = (options?.candidates ?? []).filter((c) => !takenUsers.has(c.id));
  const full = value.length >= MAX_COMPANIONS;

  function addName() {
    const next = addCompanion(value, { userId: null, name: text });
    if (next.length !== value.length) onChange(next);
    setText("");
  }

  return (
    <div className="space-y-3">
      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Eingetragene Begleitung">
          {value.map((c) => (
            <li
              key={c.userId ?? `n:${c.name}`}
              className="inline-flex items-center gap-1 rounded-full border bg-accent/50 py-0.5 pr-1 pl-2.5 text-sm"
              data-testid="companion-chip"
            >
              {c.userId && <UserIcon className="size-3.5 text-latsche" aria-label="App-Nutzer" />}
              <span>{c.name}</span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(value.filter((x) => x !== c))}
                aria-label={`${c.name} entfernen`}
                className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <XIcon className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Noch niemand eingetragen.</p>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <NativeSelect
          id={`${idPrefix}-user`}
          aria-label="App-Nutzer als Begleitung hinzufügen"
          value=""
          disabled={disabled || full || candidates.length === 0}
          onChange={(e) => {
            const c = candidates.find((x) => x.id === e.target.value);
            if (c) onChange(addCompanion(value, { userId: c.id, name: c.name }));
          }}
        >
          <option value="">{options === null ? "Nutzer werden geladen …" : candidates.length ? "App-Nutzer wählen …" : "Keine weiteren App-Nutzer"}</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <div className="flex gap-2">
          <Input
            id={`${idPrefix}-name`}
            aria-label="Name als Begleitung"
            list={listId}
            value={text}
            maxLength={80}
            disabled={disabled || full}
            placeholder="Oder Namen eingeben"
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addName();
              }
            }}
          />
          <datalist id={listId}>
            {free.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <Button type="button" variant="outline" disabled={disabled || full || !text.trim()} onClick={addName} aria-label="Namen als Begleitung hinzufügen">
            Hinzufügen
          </Button>
        </div>
      </div>
      {full && <p className="text-xs text-muted-foreground">Höchstens {MAX_COMPANIONS} Personen.</p>}
    </div>
  );
}
