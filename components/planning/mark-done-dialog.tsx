"use client";

import { DateInputDE } from "@/components/ui/de-date-time-input";
import { useState } from "react";
import { CheckCircle2Icon } from "lucide-react";
import { markDoneAction } from "@/app/(app)/tours/planning-actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface MarkDoneDefaults {
  date: string;
  distanceKm: string;
  ascentM: string;
  descentM: string;
  duration: string;
  maxAltM: string;
  /** Heute (Berlin) als Obergrenze fuer das Datum. */
  today: string;
}

/** Geplante Tour als gemacht markieren: tatsaechliche Werte eintragen (leer = Plan-Wert behalten). */
export function MarkDoneDialog({ tourId, defaults }: { tourId: string; defaults: MarkDoneDefaults }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <CheckCircle2Icon aria-hidden /> Als gemacht markieren
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tour als gemacht markieren</DialogTitle>
          <DialogDescription>
            Trage ein, was tatsächlich war. Leere Felder behalten den Plan-Wert. Die Plan-Werte bleiben als Vergleich erhalten, das Wetter am Tourtag wird automatisch geholt.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={markDoneAction} resetOnSuccess={false} className="space-y-4">
          {(pending) => (
            <>
              <input type="hidden" name="tourId" value={tourId} />
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="md-date">Datum</Label>
                  <DateInputDE id="md-date" name="date" defaultValue={defaults.date} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="md-km">Strecke (km)</Label>
                  <Input id="md-km" name="distanceKm" inputMode="decimal" placeholder={defaults.distanceKm} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="md-dur">Dauer (h:mm)</Label>
                  <Input id="md-dur" name="duration" inputMode="numeric" placeholder={defaults.duration} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="md-up">Aufstieg (m)</Label>
                  <Input id="md-up" name="ascentM" inputMode="numeric" placeholder={defaults.ascentM} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="md-down">Abstieg (m)</Label>
                  <Input id="md-down" name="descentM" inputMode="numeric" placeholder={defaults.descentM} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="md-max">Max. Höhe (m)</Label>
                  <Input id="md-max" name="maxAltM" inputMode="numeric" placeholder={defaults.maxAltM} />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Abbrechen
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? "Wird gespeichert …" : "Als gemacht markieren"}
                </Button>
              </DialogFooter>
            </>
          )}
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
