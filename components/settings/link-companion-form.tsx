"use client";

import { linkCompanionAction } from "@/app/(app)/settings/actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

const selectClass = "h-9 w-full rounded-lg border bg-background px-2 text-sm";

export function LinkCompanionForm({ names, users }: { names: string[]; users: { id: string; name: string }[] }) {
  if (!names.length) return <p className="text-sm text-muted-foreground">Keine Freitext-Namen vorhanden.</p>;
  if (!users.length) return <p className="text-sm text-muted-foreground">Es gibt noch keine anderen Nutzer.</p>;
  return (
    <ActionForm action={linkCompanionAction} className="space-y-3">
      {(pending) => (
        <>
          <div className="grid max-w-md gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="link-name">Freitext-Name</Label>
              <select id="link-name" name="name" className={selectClass} required defaultValue="">
                <option value="" disabled>
                  Wählen …
                </option>
                {names.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="link-user">App-Nutzer</Label>
              <select id="link-user" name="userId" className={selectClass} required defaultValue="">
                <option value="" disabled>
                  Wählen …
                </option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Gilt für alle deine Touren und Hüttenbesuche. Der Nutzer bekommt dadurch Lesezugriff auf die betroffenen Touren.
          </p>
          <Button type="submit" disabled={pending}>
            {pending ? "Wird umgestellt …" : "Verknüpfen"}
          </Button>
        </>
      )}
    </ActionForm>
  );
}
