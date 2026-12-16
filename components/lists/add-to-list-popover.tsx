"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ListPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { createListForTourAction, setTourInListAction } from "@/app/(app)/lists/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface OwnListOption {
  id: string;
  name: string;
  contains: boolean;
}

/** "Zu Liste hinzufügen" an der Tour (nur Besitzer): Haken setzen/entfernen, neue Liste anlegen. */
export function AddToListPopover({ tourId, lists: initial }: { tourId: string; lists: OwnListOption[] }) {
  const [lists, setLists] = useState(initial);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function toggle(l: OwnListOption, include: boolean) {
    setBusy(l.id);
    // sofort anzeigen, bei Fehler zuruecksetzen
    setLists((ls) => ls.map((x) => (x.id === l.id ? { ...x, contains: include } : x)));
    startTransition(async () => {
      const res = await setTourInListAction(tourId, l.id, include);
      setBusy(null);
      if (res.status === "error") {
        setLists((ls) => ls.map((x) => (x.id === l.id ? { ...x, contains: !include } : x)));
        toast.error(res.message);
        return;
      }
      toast.success(include ? `Zu „${l.name}“ hinzugefügt.` : `Aus „${l.name}“ entfernt.`);
      router.refresh();
    });
  }

  function createNew() {
    const n = name.trim();
    if (!n) return;
    startTransition(async () => {
      const res = await createListForTourAction(tourId, n);
      if (res.status === "error") {
        toast.error(res.message);
        return;
      }
      setLists((ls) => [...ls, { id: res.listId, name: n, contains: true }].sort((a, b) => a.name.localeCompare(b.name, "de")));
      setName("");
      toast.success(res.message);
      router.refresh();
    });
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <ListPlusIcon aria-hidden /> Zu Liste hinzufügen
        </Button>
      </PopoverTrigger>
      <PopoverContent className="space-y-3">
        <p className="text-sm font-medium">Meine Listen</p>
        {lists.length === 0 ? (
          <p className="text-sm text-muted-foreground">Du hast noch keine Liste. Lege unten die erste an.</p>
        ) : (
          <ul className="max-h-56 space-y-1 overflow-y-auto">
            {lists.map((l) => (
              <li key={l.id}>
                <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-1.5 text-sm hover:bg-accent/50">
                  <input
                    type="checkbox"
                    checked={l.contains}
                    disabled={pending && busy === l.id}
                    onChange={(e) => toggle(l, e.target.checked)}
                    className="size-4 accent-[var(--primary)]"
                  />
                  {l.name}
                </label>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            createNew();
          }}
        >
          <Input aria-label="Name der neuen Liste" placeholder="Neue Liste …" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" variant="outline" disabled={pending || !name.trim()}>
            Anlegen
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
