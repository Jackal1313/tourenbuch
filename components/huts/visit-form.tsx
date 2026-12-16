"use client";

import { DateInputDE } from "@/components/ui/de-date-time-input";
import { useState } from "react";
import { PencilIcon, PlusIcon, StarIcon } from "lucide-react";
import { saveVisitAction } from "@/app/(app)/huts/actions";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { CompanionEditor, useCompanionOptions } from "@/components/tours/companion-editor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { chipsToInput, type CompanionChip } from "@/lib/companions";
import { suggestSeason } from "@/lib/hut-utils";
import { HUT_STAY_KIND_LABELS, SEASON_LABELS } from "@/lib/labels";
import { HUT_STAY_KINDS, SEASONS, type HutStayKind, type Season } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface VisitDraft {
  id: string;
  date: string | null;
  kind: HutStayKind;
  nights: number;
  season: Season | null;
  winterraum: boolean;
  tourId: string | null;
  rating: number | null;
  notes: string | null;
  /** Begleitung am Besuch (nur fuer den Besitzer sichtbar). */
  companions?: CompanionChip[];
}

/** Besuch eintragen (ohne `visit`) oder bearbeiten, im Dialog. Die Saison wird aus dem Datum vorgeschlagen, bleibt aber aenderbar. */
export function VisitDialog({ hutRef, hutName, visit, today }: { hutRef: string; hutName: string; visit?: VisitDraft; today: string }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(visit?.date ?? (visit ? "" : today));
  const [kind, setKind] = useState<HutStayKind>(visit?.kind ?? "overnight");
  const [nights, setNights] = useState(visit ? visit.nights : 1);
  const [season, setSeason] = useState<Season | "">(visit?.season ?? suggestSeason(visit ? visit.date : today) ?? "");
  const [seasonTouched, setSeasonTouched] = useState(Boolean(visit?.season));
  const [rating, setRating] = useState<number | null>(visit?.rating ?? null);
  const [companions, setCompanions] = useState<CompanionChip[]>(visit?.companions ?? []);
  const companionOptions = useCompanionOptions(open);

  function onDate(v: string) {
    setDate(v);
    if (!seasonTouched) setSeason(suggestSeason(v) ?? "");
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {visit ? (
          <Button variant="ghost" size="sm" aria-label={`Besuch bei ${hutName} bearbeiten`}>
            <PencilIcon aria-hidden /> Bearbeiten
          </Button>
        ) : (
          <Button>
            <PlusIcon aria-hidden /> Besuch eintragen
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{visit ? "Besuch bearbeiten" : "Besuch eintragen"}</DialogTitle>
          <DialogDescription>{hutName}</DialogDescription>
        </DialogHeader>
        <ActionForm action={saveVisitAction} className="space-y-4" resetOnSuccess={!visit} onSuccess={() => {
          setOpen(false);
          if (!visit) setCompanions([]);
        }}
        >
          {() => (
            <>
              <input type="hidden" name="hutRef" value={hutRef} />
              {visit && <input type="hidden" name="visitId" value={visit.id} />}
              {visit?.tourId && <input type="hidden" name="tourId" value={visit.tourId} />}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor={`v-date-${visit?.id ?? "new"}`}>Datum</Label>
                  <DateInputDE id={`v-date-${visit?.id ?? "new"}`} name="date" value={date} onChange={(iso) => onDate(iso)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`v-kind-${visit?.id ?? "new"}`}>Art</Label>
                  <NativeSelect
                    id={`v-kind-${visit?.id ?? "new"}`}
                    name="kind"
                    value={kind}
                    onChange={(e) => {
                      const k = e.target.value as HutStayKind;
                      setKind(k);
                      setNights(k === "stop" ? 0 : Math.max(1, nights));
                    }}
                  >
                    {HUT_STAY_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {HUT_STAY_KIND_LABELS[k]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                {kind === "overnight" && (
                  <div className="space-y-1.5">
                    <Label htmlFor={`v-nights-${visit?.id ?? "new"}`}>Nächte</Label>
                    <Input id={`v-nights-${visit?.id ?? "new"}`} name="nights" type="number" inputMode="numeric" min={1} max={60} value={nights} onChange={(e) => setNights(Math.max(1, Number(e.target.value) || 1))} />
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor={`v-season-${visit?.id ?? "new"}`}>Saison</Label>
                  <NativeSelect
                    id={`v-season-${visit?.id ?? "new"}`}
                    name="season"
                    value={season}
                    onChange={(e) => {
                      setSeason(e.target.value as Season | "");
                      setSeasonTouched(true);
                    }}
                  >
                    <option value="">Aus Datum</option>
                    {SEASONS.map((s) => (
                      <option key={s} value={s}>
                        {SEASON_LABELS[s]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              {kind === "overnight" && (
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" name="winterraum" defaultChecked={visit?.winterraum ?? false} className="size-4 accent-[var(--primary)]" />
                  Im Winterraum übernachtet
                </label>
              )}
              <div className="space-y-1.5">
                <Label id={`v-rating-${visit?.id ?? "new"}`}>Bewertung</Label>
                <div className="flex items-center gap-1" role="radiogroup" aria-labelledby={`v-rating-${visit?.id ?? "new"}`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={rating === n}
                      aria-label={`${n} ${n === 1 ? "Stern" : "Sterne"}`}
                      onClick={() => setRating(rating === n ? null : n)}
                      className="rounded p-1 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <StarIcon className={cn("size-6", rating != null && n <= rating ? "fill-alpenglow text-alpenglow" : "text-muted-foreground")} aria-hidden />
                    </button>
                  ))}
                </div>
                <input type="hidden" name="rating" value={rating ?? ""} />
              </div>
              <div className="space-y-1.5">
                <Label>Begleitung (privat, nur in deinem Hüttenbuch)</Label>
                <CompanionEditor value={companions} onChange={setCompanions} options={companionOptions} idPrefix={`v-companion-${visit?.id ?? "new"}`} />
                <input type="hidden" name="companions" value={JSON.stringify(chipsToInput(companions))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`v-notes-${visit?.id ?? "new"}`}>Notizen (privat)</Label>
                <Textarea id={`v-notes-${visit?.id ?? "new"}`} name="notes" rows={4} defaultValue={visit?.notes ?? ""} placeholder="Essen, Wirtsleute, Zustand, Tipps …" />
              </div>
              <div className="flex justify-end">
                <SubmitButton pendingLabel="Speichern …">
                  Speichern
                </SubmitButton>
              </div>
            </>
          )}
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
