"use client";

import { useState } from "react";
import { Trash2Icon } from "lucide-react";
import { deleteTourAction } from "@/app/(app)/tours/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function DeleteTourButton({ tourId, title }: { tourId: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive">
          <Trash2Icon aria-hidden /> Löschen
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tour löschen?</DialogTitle>
          <DialogDescription>
            „{title}“ wird mit Track, Gipfeln und Wetter endgültig gelöscht. Das kann nicht rückgängig gemacht werden.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Abbrechen
          </Button>
          <form action={deleteTourAction}>
            <input type="hidden" name="id" value={tourId} />
            <Button type="submit" variant="destructive">
              Endgültig löschen
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
