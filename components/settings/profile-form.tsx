"use client";

import { updateProfileAction } from "@/app/(app)/settings/actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ProfileForm({ displayName, placeholder }: { displayName: string; placeholder: string }) {
  return (
    <ActionForm action={updateProfileAction} resetOnSuccess={false} className="space-y-3">
      {(pending) => (
        <>
          <div className="max-w-sm space-y-1.5">
            <Label htmlFor="displayName">Anzeigename</Label>
            <Input id="displayName" name="displayName" defaultValue={displayName} placeholder={placeholder} maxLength={60} autoComplete="nickname" />
            <p className="text-xs text-muted-foreground">So erscheinst du bei anderen Nutzern, z. B. bei geteilten Touren. Leer = {placeholder}.</p>
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? "Wird gespeichert …" : "Speichern"}
          </Button>
        </>
      )}
    </ActionForm>
  );
}
