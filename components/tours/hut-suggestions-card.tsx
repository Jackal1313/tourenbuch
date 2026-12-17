"use client";

import { HouseIcon } from "lucide-react";
import { acceptHutSuggestionsAction, confirmHutVisitsAction, dismissHutSuggestionsAction } from "@/app/(app)/tours/hut-suggestion-actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DateInputDE } from "@/components/ui/de-date-time-input";
import { NativeSelect } from "@/components/ui/native-select";
import { HUT_STAY_KIND_LABELS } from "@/lib/labels";
import { HUT_STAY_KINDS } from "@/lib/types";
import type { HutSuggestionData } from "@/lib/db/repos/tour-huts";

/**
 * Vorschlagskarte auf der Tourdetailseite (nur Besitzer).
 * "track": Hütten ≤ 100 m am Track, ohne ausdrücklichen Klick wird nichts übernommen.
 * "confirm": Hütten der Tour ohne Besuch, Besuch per Klick bestätigen.
 */
export function HutSuggestionsCard({ tourId, data }: { tourId: string; data: HutSuggestionData }) {
  const track = data.mode === "track";
  const isIdea = data.status === "idea";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HouseIcon className="size-5 text-latsche" aria-hidden />
          {track ? "Hütten am Track gefunden" : "Besuche im Hüttenbuch eintragen"}
        </CardTitle>
        <CardDescription>
          {track
            ? isIdea
              ? "Hütten höchstens 100 m neben dem Track. Wähle aus, was zur Tour gehört. Besuche entstehen erst, wenn die Tour gemacht ist."
              : "Hütten höchstens 100 m neben dem Track. Wähle aus, wo du eingekehrt bist oder übernachtet hast. Nur Ausgewähltes wird übernommen, mit Besuch im Hüttenbuch."
            : "Diese Hütten gehören zur Tour, haben aber noch keinen Besuch im Hüttenbuch. Bestätige, was du tatsächlich besucht hast."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ActionForm action={track ? acceptHutSuggestionsAction : confirmHutVisitsAction} className="space-y-3">
          {(pending) => (
            <>
              <input type="hidden" name="tourId" value={tourId} />
              <ul className="space-y-2">
                {data.items.map((h) => (
                  <li key={h.ref} className="space-y-2 rounded-lg border bg-card p-3">
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
                      <input type="checkbox" name="pick" value={h.ref} defaultChecked={!track} className="size-4 accent-[var(--primary)]" />
                      {h.name}
                      {h.ele ? <span className="text-sm font-normal text-muted-foreground tabular-nums">{h.ele} m</span> : null}
                    </label>
                    {h.hint ? <p className="text-xs text-muted-foreground">{h.hint}</p> : null}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {track ? (
                        <label className="space-y-1 text-xs text-muted-foreground">
                          Art
                          <NativeSelect name={`kind:${h.ref}`} aria-label={`Art für ${h.name}`} defaultValue={h.defaultKind ?? "stop"}>
                            {HUT_STAY_KINDS.map((k) => (
                              <option key={k} value={k}>
                                {HUT_STAY_KIND_LABELS[k]}
                              </option>
                            ))}
                          </NativeSelect>
                        </label>
                      ) : (
                        <p className="self-end text-sm text-muted-foreground">{h.kind ? HUT_STAY_KIND_LABELS[h.kind] : ""}</p>
                      )}
                      {(!track || !isIdea) && (
                        <label className="space-y-1 text-xs text-muted-foreground">
                          Datum
                          <DateInputDE name={`date:${h.ref}`} defaultValue={h.defaultDate ?? data.tourDate} aria-label={`Datum für ${h.name}`} />
                        </label>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <Button type="submit" disabled={pending}>
                {pending ? "Wird gespeichert …" : "Übernehmen"}
              </Button>
            </>
          )}
        </ActionForm>
        <ActionForm action={dismissHutSuggestionsAction} resetOnSuccess={false}>
          {(pending) => (
            <>
              <input type="hidden" name="tourId" value={tourId} />
              <Button type="submit" variant="ghost" size="sm" disabled={pending}>
                {track ? "Keine davon" : "Nicht eintragen"}
              </Button>
            </>
          )}
        </ActionForm>
      </CardContent>
    </Card>
  );
}
