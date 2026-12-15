"use client";

import { useState } from "react";
import { addWishAction } from "@/app/(app)/wishlist/actions";
import { ActionForm } from "@/components/action-form";
import { Autocomplete } from "@/components/tours/autocomplete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import { TOUR_TYPES } from "@/lib/types";

interface PeakHit {
  osmId: number;
  name: string;
  ele: number | null;
}

async function searchPeaks(q: string, signal: AbortSignal): Promise<PeakHit[]> {
  const res = await fetch(`/api/peaks?q=${encodeURIComponent(q)}`, { signal });
  return res.ok ? ((await res.json()) as PeakHit[]) : [];
}

export function WishlistForm() {
  const [peak, setPeak] = useState("");
  const [osmId, setOsmId] = useState<number | null>(null);
  return (
    <ActionForm
      action={addWishAction}
      className="grid gap-3 sm:grid-cols-2"
      onSuccess={() => {
        setPeak("");
        setOsmId(null);
      }}
    >
      {(pending) => (
        <>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="wish-title">Titel</Label>
            <Input id="wish-title" name="title" required maxLength={200} placeholder="z. B. Watzmann-Überschreitung" autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wish-peak">Gipfel (optional)</Label>
            <Autocomplete<PeakHit>
              id="wish-peak"
              value={peak}
              onValueChange={(t) => {
                setPeak(t);
                setOsmId(null);
              }}
              fetchItems={searchPeaks}
              itemKey={(p) => String(p.osmId)}
              renderItem={(p) => (
                <span className="flex items-baseline justify-between gap-3">
                  <span>{p.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{p.ele ? `${p.ele} m` : ""}</span>
                </span>
              )}
              onSelect={(p) => {
                setPeak(p.name);
                setOsmId(p.osmId);
              }}
              placeholder="Gipfel suchen …"
            />
            <input type="hidden" name="peakName" value={peak} />
            <input type="hidden" name="peakOsmId" value={osmId ?? ""} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wish-route">Route (optional)</Label>
            <Input id="wish-route" name="routeText" maxLength={200} placeholder="z. B. Stüdlgrat" autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wish-type">Tourtyp</Label>
            <NativeSelect id="wish-type" name="type" defaultValue="">
              <option value="">Noch offen</option>
              {TOUR_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TOUR_TYPE_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wish-prio">Priorität</Label>
            <NativeSelect id="wish-prio" name="priority" defaultValue="">
              <option value="">Keine</option>
              <option value="1">Hoch</option>
              <option value="2">Mittel</option>
              <option value="3">Niedrig</option>
            </NativeSelect>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="wish-url">Link (optional)</Label>
            <Input id="wish-url" name="sourceUrl" type="url" inputMode="url" maxLength={2000} placeholder="https://…" autoComplete="off" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="wish-notes">Notiz</Label>
            <Textarea id="wish-notes" name="notes" rows={3} maxLength={5000} />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Wird gespeichert …" : "Zur Wunschliste"}
            </Button>
          </div>
        </>
      )}
    </ActionForm>
  );
}
