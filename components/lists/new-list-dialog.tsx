"use client";

import { useState } from "react";
import { PlusIcon } from "lucide-react";
import { createListAction } from "@/app/(app)/lists/actions";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** "Neue Liste": Name und Beschreibung; nach dem Anlegen geht es direkt in die Liste. */
export function NewListDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <PlusIcon aria-hidden /> Neue Liste
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Neue Liste</DialogTitle>
          <DialogDescription>Sammle Touren zu einem Thema, z. B. „Ideen für den Herbst“. Die Liste ist zunächst privat.</DialogDescription>
        </DialogHeader>
        <ActionForm action={createListAction} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-list-name">Name</Label>
            <Input id="new-list-name" name="name" required maxLength={120} autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-list-description">Beschreibung (optional)</Label>
            <Textarea id="new-list-description" name="description" rows={3} maxLength={5000} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pendingLabel="Wird angelegt …">Anlegen</SubmitButton>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
