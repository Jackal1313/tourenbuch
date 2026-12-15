import { CheckIcon, Trash2Icon } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { addChecklistItemAction, applyChecklistTemplateAction, deleteChecklistItemAction, toggleChecklistItemAction } from "@/app/(app)/tours/checklist-actions";
import type { ChecklistItem } from "@/lib/db/repos/checklist";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import type { TourType } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Packliste: abhaken ohne JavaScript (Formulare), Vorlage je Tourtyp als Vorschlag. */
export function ChecklistCard({ tourId, tourType, items, canEdit }: { tourId: string; tourType: string; items: ChecklistItem[]; canEdit: boolean }) {
  const done = items.filter((i) => i.done).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-baseline justify-between gap-2">
          Packliste
          {items.length > 0 && <span className="text-sm font-normal text-muted-foreground tabular-nums">{done} von {items.length} gepackt</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch nichts auf der Liste.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {items.map((i) => (
              <li key={i.id} className="flex min-h-11 items-center gap-1 px-1">
                {canEdit ? (
                  <form action={toggleChecklistItemAction} className="flex min-w-0 flex-1">
                    <input type="hidden" name="tourId" value={tourId} />
                    <input type="hidden" name="itemId" value={i.id} />
                    <input type="hidden" name="done" value={i.done ? "0" : "1"} />
                    <button
                      type="submit"
                      role="checkbox"
                      aria-checked={i.done}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md px-2 text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <span className={cn("grid size-5 shrink-0 place-items-center rounded border", i.done ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                        {i.done && <CheckIcon className="size-3.5" aria-hidden />}
                      </span>
                      <span className={cn("truncate", i.done && "text-muted-foreground line-through")}>{i.text}</span>
                    </button>
                  </form>
                ) : (
                  <span className={cn("flex min-h-11 flex-1 items-center gap-3 px-2", i.done && "text-muted-foreground line-through")}>
                    <span className={cn("grid size-5 shrink-0 place-items-center rounded border", i.done ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                      {i.done && <CheckIcon className="size-3.5" aria-hidden />}
                    </span>
                    {i.text}
                  </span>
                )}
                {canEdit && (
                  <form action={deleteChecklistItemAction}>
                    <input type="hidden" name="tourId" value={tourId} />
                    <input type="hidden" name="itemId" value={i.id} />
                    <Button type="submit" variant="ghost" size="icon-sm" aria-label={`„${i.text}“ löschen`} title="Löschen">
                      <Trash2Icon aria-hidden />
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}

        {canEdit && (
          <>
            <ActionForm action={addChecklistItemAction} className="flex gap-2">
              <input type="hidden" name="tourId" value={tourId} />
              <Input name="text" required maxLength={200} placeholder="Neuer Punkt, z. B. Stirnlampe" aria-label="Neuer Punkt auf der Packliste" autoComplete="off" />
              <SubmitButton variant="outline">
                Hinzufügen
              </SubmitButton>
            </ActionForm>
            <ActionForm action={applyChecklistTemplateAction} resetOnSuccess={false}>
              <input type="hidden" name="tourId" value={tourId} />
              <SubmitButton variant="ghost" size="sm">
                Vorschlag für „{TOUR_TYPE_LABELS[tourType as TourType] ?? tourType}“ übernehmen
              </SubmitButton>
            </ActionForm>
          </>
        )}
      </CardContent>
    </Card>
  );
}
