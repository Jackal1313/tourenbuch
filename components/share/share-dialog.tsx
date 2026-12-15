"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircleIcon, Share2Icon } from "lucide-react";
import { toast } from "sonner";
import { getShareStateAction, saveShareAction } from "@/app/(app)/share-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ShareState, ShareTarget } from "@/lib/db/repos/shares";
import { TOUR_VISIBILITY_LABELS } from "@/lib/labels";
import type { TourVisibility } from "@/lib/types";

const VISIBILITY_HINT: Record<TourVisibility, string> = {
  private: "Nur du und die unten gewählten Nutzer können sie sehen.",
  all_users: "Jeder angemeldete Nutzer kann sie lesen.",
};

/**
 * Teilen-Dialog fuer eine eigene Tour oder Liste (`ShareTarget`): Sichtbarkeit (privat / alle Nutzer)
 * und einzelne App-Nutzer. Geteilt wird immer nur lesend. Nur der Besitzer zeigt den Dialog an.
 *
 * `children` = Platzhalter-Slot fuer weitere Abschnitte unter den Nutzer-Freigaben; Phase 5 haengt hier
 * den Abschnitt "Geheimer Link" ein. Ohne `children` bleibt der Slot leer.
 */
export function ShareDialog({
  target,
  title,
  size = "default",
  children,
}: {
  target: ShareTarget;
  /** Name der Tour/Liste fuer die Ueberschrift. */
  title: string;
  size?: "default" | "sm";
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ShareState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<TourVisibility>("private");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getShareStateAction({ kind: target.kind, id: target.id })
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(res.message);
          return;
        }
        setState(res.state);
        setVisibility(res.state.visibility);
        setSelected(new Set(res.state.users.map((u) => u.id)));
      })
      .catch(() => !cancelled && setLoadError("Die Freigaben konnten nicht geladen werden."));
    return () => {
      cancelled = true;
    };
  }, [open, target.kind, target.id]);

  function onOpenChange(next: boolean) {
    if (next) {
      // Beim Oeffnen frisch laden (Zustand zuruecksetzen, der Effekt holt die Freigaben)
      setState(null);
      setLoadError(null);
      setError(null);
    }
    setOpen(next);
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await saveShareAction({ target: { kind: target.kind, id: target.id }, visibility, userIds: [...selected] });
      if (res.status === "error") {
        setError(res.message);
        return;
      }
      toast.success(res.status === "ok" ? res.message : "Freigabe gespeichert.");
      setOpen(false);
      router.refresh();
    });
  }

  const candidates = (state?.candidates ?? []).filter((c) => !filter.trim() || c.name.toLocaleLowerCase("de").includes(filter.trim().toLocaleLowerCase("de")));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size={size}>
          <Share2Icon aria-hidden /> Teilen
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>„{title}“ teilen</DialogTitle>
          <DialogDescription>Andere sehen {target.kind === "tour" ? "die Tour" : "die Liste"} nur lesend, sie können nichts ändern.</DialogDescription>
        </DialogHeader>

        {loadError ? (
          <p role="alert" className="text-sm text-destructive">
            {loadError}
          </p>
        ) : !state ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden /> Freigaben werden geladen …
          </p>
        ) : (
          <div className="space-y-5">
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Sichtbarkeit</legend>
              {(["private", "all_users"] as const).map((v) => (
                <label key={v} className="flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-accent/40">
                  <input
                    type="radio"
                    name={`visibility-${target.id}`}
                    value={v}
                    checked={visibility === v}
                    onChange={() => setVisibility(v)}
                    className="mt-0.5 size-4 accent-[var(--primary)]"
                  />
                  <span>
                    <span className="font-medium">{TOUR_VISIBILITY_LABELS[v]}</span>
                    <span className="block text-xs text-muted-foreground">{VISIBILITY_HINT[v]}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Einzelne Nutzer</legend>
              {state.candidates.length === 0 ? (
                <p className="text-sm text-muted-foreground">Es gibt noch keine weiteren Nutzer.</p>
              ) : (
                <>
                  {state.candidates.length > 8 && <Input aria-label="Nutzer suchen" placeholder="Nutzer suchen …" value={filter} onChange={(e) => setFilter(e.target.value)} />}
                  <ul className="max-h-48 space-y-1 overflow-y-auto">
                    {candidates.map((c) => (
                      <li key={c.id}>
                        <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-accent/50">
                          <input
                            type="checkbox"
                            checked={selected.has(c.id)}
                            onChange={(e) =>
                              setSelected((cur) => {
                                const next = new Set(cur);
                                if (e.target.checked) next.add(c.id);
                                else next.delete(c.id);
                                return next;
                              })
                            }
                            className="size-4 accent-[var(--primary)]"
                          />
                          {c.name}
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </fieldset>

            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>Teilen ist immer nur lesend.</li>
              {target.kind === "tour" ? (
                <li>Begleitung hat automatisch Lesezugriff auf die Tour.</li>
              ) : (
                <li>Wer die Liste lesen darf, darf auch alle enthaltenen Touren lesen.</li>
              )}
              {target.kind === "tour" && <li>Dein Hüttenbuch bleibt privat, auch bei geteilten Touren.</li>}
            </ul>

            {/* Platzhalter-Slot (Phase 5): Abschnitt "Geheimer Link" */}
            {children}

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Schließen
          </Button>
          <Button type="button" onClick={save} disabled={!state || pending}>
            {pending ? "Wird gespeichert …" : "Speichern"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
