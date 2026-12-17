"use client";

import Link from "next/link";
import { useState } from "react";
import { HouseIcon } from "lucide-react";
import { acceptStaySuggestionsAction, dismissStaySuggestionsAction } from "@/app/(app)/huts/stay-actions";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DateInputDE } from "@/components/ui/de-date-time-input";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDateDE } from "@/lib/dates";
import { HUT_STAY_KIND_LABELS } from "@/lib/labels";
import type { StaySuggestionView } from "@/lib/db/repos/hut-stays";
import { HUT_STAY_KINDS, type HutStayKind } from "@/lib/types";

/**
 * Hütten-Vorschläge aus den GPX-Tracks gemachter Touren (nur Besitzer).
 * Nichts ist vorausgewählt, nichts wird ohne "Übernehmen" eingetragen.
 */
export function StaySuggestions({ suggestions }: { suggestions: StaySuggestionView[] }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const togglePick = (key: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const clearPicked = () => setPicked(new Set());
  const none = picked.size === 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HouseIcon className="size-5 text-latsche" aria-hidden />
          Hütten-Vorschläge aus dem Track
        </CardTitle>
        <CardDescription>
          Ausgewählte Vorschläge werden mit Art, Datum und Nächten in dein Hüttenbuch übernommen. Ablehnen blendet sie aus.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ActionForm action={acceptStaySuggestionsAction} className="space-y-3" onSuccess={clearPicked}>
          {(pending) => (
            <>
              <ul className="space-y-2">
                {suggestions.map((s) => (
                  <StaySuggestionItem key={s.key} suggestion={s} checked={picked.has(s.key)} onToggle={(on) => togglePick(s.key, on)} />
                ))}
              </ul>
              <Button type="submit" disabled={pending || none}>
                {pending ? "Wird gespeichert …" : "Übernehmen"}
              </Button>
            </>
          )}
        </ActionForm>
        <ActionForm action={dismissStaySuggestionsAction} resetOnSuccess={false} onSuccess={clearPicked}>
          {(pending) => (
            <>
              {[...picked].map((key) => (
                <input key={key} type="hidden" name="pick" value={key} />
              ))}
              <Button type="submit" variant="ghost" size="sm" disabled={pending || none}>
                Ablehnen
              </Button>
            </>
          )}
        </ActionForm>
      </CardContent>
    </Card>
  );
}

function StaySuggestionItem({
  suggestion: s,
  checked,
  onToggle,
}: {
  suggestion: StaySuggestionView;
  checked: boolean;
  onToggle: (on: boolean) => void;
}) {
  const [kind, setKind] = useState<HutStayKind>(s.kind);
  const overnight = kind === "overnight";
  return (
    <li className="space-y-2 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
          <input
            type="checkbox"
            name="pick"
            value={s.key}
            checked={checked}
            onChange={(e) => onToggle(e.currentTarget.checked)}
            className="size-4 accent-[var(--primary)]"
          />
          {s.hutName}
          {s.hutEle ? <span className="text-sm font-normal text-muted-foreground tabular-nums">{s.hutEle} m</span> : null}
        </label>
        <Badge variant={s.confidence === "high" ? "secondary" : "outline"}>{s.confidence === "high" ? "Sicher" : "Unsicher"}</Badge>
      </div>
      <p className="text-sm text-muted-foreground tabular-nums">
        {formatDateDE(s.date)}
        {overnight && s.nights > 0 ? ` · ${s.nights} ${s.nights === 1 ? "Nacht" : "Nächte"}` : ""}
      </p>
      {s.reasons.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {s.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      {s.tours.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 text-sm">
          {s.tours.map((t) => (
            <li key={t.id}>
              <Link href={`/tours/${t.id}`} className="underline-offset-4 hover:underline">
                {t.title}
                {t.date ? ` (${formatDateDE(t.date)})` : ""}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="space-y-1 text-xs text-muted-foreground">
          Art
          <NativeSelect name={`kind:${s.key}`} aria-label={`Art für ${s.hutName}`} value={kind} onChange={(e) => setKind(e.currentTarget.value as HutStayKind)}>
            {HUT_STAY_KINDS.map((k) => (
              <option key={k} value={k}>
                {HUT_STAY_KIND_LABELS[k]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          {overnight ? "Erste Nacht" : "Datum"}
          <DateInputDE name={`date:${s.key}`} defaultValue={s.date} aria-label={`Datum für ${s.hutName}`} />
        </label>
        {overnight && (
          <label className="space-y-1 text-xs text-muted-foreground">
            Nächte
            <Input type="number" inputMode="numeric" min={1} step={1} name={`nights:${s.key}`} aria-label={`Nächte für ${s.hutName}`} defaultValue={Math.max(1, s.nights)} />
          </label>
        )}
      </div>
    </li>
  );
}
