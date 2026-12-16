"use client";

import { useState } from "react";
import { Trash2Icon } from "lucide-react";
import { deleteTourAction } from "@/app/(app)/tours/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function DeleteTourButton({ tourId, title, hutVisitCount = 0 }: { tourId: string; title: string; hutVisitCount?: number }) {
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
          <form action={deleteTourAction} className="flex flex-col gap-3 sm:items-end">
            <input type="hidden" name="id" value={tourId} />
            {hutVisitCount > 0 && (
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input type="checkbox" name="deleteHutVisits" className="mt-0.5 size-4 accent-[var(--primary)]" />
                <span>
                  {hutVisitCount === 1 ? "Den Hüttenbesuch" : `Die ${hutVisitCount} Hüttenbesuche`} dieser Tour ebenfalls aus dem Hüttenbuch löschen
                  <span className="block text-muted-foreground">Ohne Haken bleiben sie im Hüttenbuch, nur ohne Tour.</span>
                </span>
              </label>
            )}
            <Button type="submit" variant="destructive">
              Endgültig löschen
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
