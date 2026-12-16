"use client";

import { useState } from "react";
import { PencilIcon } from "lucide-react";
import { updateListAction } from "@/app/(app)/lists/actions";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Name und Beschreibung einer eigenen Liste ändern (Dialog). */
export function EditListDialog({ listId, name, description }: { listId: string; name: string; description: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <PencilIcon aria-hidden /> Bearbeiten
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Liste bearbeiten</DialogTitle>
          <DialogDescription>Name und Beschreibung der Liste.</DialogDescription>
        </DialogHeader>
        <ActionForm action={updateListAction} className="space-y-4" resetOnSuccess={false} onSuccess={() => setOpen(false)}>
          <input type="hidden" name="id" value={listId} />
          <div className="space-y-1.5">
            <Label htmlFor="edit-list-name">Name</Label>
            <Input id="edit-list-name" name="name" defaultValue={name} required maxLength={120} autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-list-description">Beschreibung</Label>
            <Textarea id="edit-list-description" name="description" rows={4} defaultValue={description ?? ""} maxLength={5000} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pendingLabel="Wird gespeichert …">Speichern</SubmitButton>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
