"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2Icon } from "lucide-react";
import { toast } from "sonner";
import { markDoneAction } from "@/app/(app)/tours/mark-done-actions";
import { CompanionEditor, useCompanionOptions } from "@/components/tours/companion-editor";
import { Button } from "@/components/ui/button";
import { DateInputDE } from "@/components/ui/de-date-time-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { chipsToInput, type CompanionChip } from "@/lib/companions";

/** Idee als gemacht eintragen: Datum (nicht in der Zukunft), "abgebrochen" und Begleitung. */
export function MarkDoneDialog({
  tourId,
  tourTitle,
  today,
  defaultDate,
  size = "default",
  variant = "default",
}: {
  tourId: string;
  tourTitle: string;
  /** Heute (Berlin, ISO) als Voreinstellung. */
  today: string;
  defaultDate?: string | null;
  size?: "default" | "sm";
  variant?: "default" | "outline";
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [companions, setCompanions] = useState<CompanionChip[]>([]);
  const options = useCompanionOptions(open);
  const [pending, start] = useTransition();
  const router = useRouter();
  const initial = defaultDate && defaultDate <= today ? defaultDate : today;

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const date = String(fd.get("date") ?? "");
    const aborted = fd.get("aborted") === "on";
    setError(null);
    start(async () => {
      const res = await markDoneAction(tourId, { date, aborted, companions: chipsToInput(companions) });
      if (res.status === "error") {
        setError(res.message);
        return;
      }
      toast.success(res.status === "ok" ? res.message : "Als gemacht eingetragen.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size={size} variant={variant}>
          <CheckCircle2Icon aria-hidden /> Als gemacht eintragen
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Als gemacht eintragen</DialogTitle>
          <DialogDescription>
            „{tourTitle}“ wird zur gemachten Tour. Das Wetter am Tourtag wird automatisch geholt. Fotos kannst du danach ergänzen.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={`md-date-${tourId}`}>Datum</Label>
            <DateInputDE id={`md-date-${tourId}`} name="date" defaultValue={initial} required />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" name="aborted" className="size-4 accent-[var(--primary)]" />
            Abgebrochen (z. B. Umkehr vor dem Gipfel)
          </label>
          <div className="space-y-1.5">
            <Label>Begleitung</Label>
            <CompanionEditor value={companions} onChange={setCompanions} options={options} idPrefix={`md-companion-${tourId}`} disabled={pending} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Wird gespeichert …" : "Eintragen"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
