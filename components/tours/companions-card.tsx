"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserIcon } from "lucide-react";
import { toast } from "sonner";
import { removeSelfAsCompanionAction, setTourCompanionsAction } from "@/app/(app)/tours/companion-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { chipsToInput, type CompanionChip } from "@/lib/companions";
import { CompanionEditor, useCompanionOptions } from "./companion-editor";

/**
 * Begleitung auf der Tourdetailseite. Besitzer: bearbeiten und speichern. Andere Leser: Liste mit
 * Namen; wer selbst als App-Nutzer eingetragen ist, kann sich austragen (danach evtl. kein Zugriff mehr).
 */
export function CompanionsCard({
  tourId,
  companions,
  canEdit,
  selfUserId,
}: {
  tourId: string;
  companions: CompanionChip[];
  canEdit: boolean;
  /** ID des angemeldeten Nutzers (nur fuer "Mich austragen" bei fremden Touren). */
  selfUserId?: string;
}) {
  const [value, setValue] = useState(companions);
  const [pending, startTransition] = useTransition();
  const options = useCompanionOptions(canEdit);
  const router = useRouter();
  const dirty = JSON.stringify(chipsToInput(value)) !== JSON.stringify(chipsToInput(companions));
  const isSelfListed = !canEdit && Boolean(selfUserId) && companions.some((c) => c.userId === selfUserId);

  function save() {
    startTransition(async () => {
      const res = await setTourCompanionsAction(tourId, chipsToInput(value));
      if (res.status === "error") {
        toast.error(res.message);
        return;
      }
      toast.success("Begleitung gespeichert.");
      router.refresh();
    });
  }

  function leave() {
    startTransition(async () => {
      const res = await removeSelfAsCompanionAction(tourId);
      if (res.status === "error") {
        toast.error(res.message);
        return;
      }
      toast.success("Du wurdest als Begleitung ausgetragen.");
      // Der Lesezugriff kann mit der Begleitung entfallen: zur Tourenliste statt auf die (evtl. gesperrte) Tour
      router.push("/tours?tab=shared");
      router.refresh();
    });
  }

  if (!canEdit && companions.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Begleitung</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {canEdit ? (
          <>
            <CompanionEditor value={value} onChange={setValue} options={options} disabled={pending} idPrefix="detail-companion" />
            <div className="flex items-center gap-3">
              <Button type="button" onClick={save} disabled={pending || !dirty}>
                {pending ? "Wird gespeichert …" : "Begleitung speichern"}
              </Button>
              <p className="text-xs text-muted-foreground">App-Nutzer in der Begleitung können die Tour lesen.</p>
            </div>
          </>
        ) : (
          <>
            <ul className="flex flex-wrap gap-2" aria-label="Begleitung">
              {companions.map((c) => (
                <li key={c.userId ?? `n:${c.name}`} className="inline-flex items-center gap-1 rounded-full border bg-accent/50 px-2.5 py-0.5 text-sm">
                  {c.userId && <UserIcon className="size-3.5 text-latsche" aria-hidden />}
                  {c.name}
                </li>
              ))}
            </ul>
            {isSelfListed && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-accent/40 p-3 text-sm">
                <p>Du bist als Begleitung eingetragen.</p>
                <Button type="button" variant="outline" size="sm" onClick={leave} disabled={pending}>
                  Mich austragen
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
