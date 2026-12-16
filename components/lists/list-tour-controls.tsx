"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { moveListTourAction, removeTourFromListAction } from "@/app/(app)/lists/actions";
import { Button } from "@/components/ui/button";

/** Auf/Ab und Entfernen für eine Tour in der eigenen Liste. */
export function ListTourControls({ listId, tourId, title, first, last }: { listId: string; tourId: string; title: string; first: boolean; last: boolean }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function run(fn: () => ReturnType<typeof moveListTourAction>) {
    startTransition(async () => {
      const res = await fn();
      if (res.status === "error") toast.error(res.message);
      router.refresh();
    });
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button type="button" variant="ghost" size="icon-sm" disabled={pending || first} onClick={() => run(() => moveListTourAction(listId, tourId, "up"))} aria-label={`${title} nach oben`}>
        <ArrowUpIcon aria-hidden />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" disabled={pending || last} onClick={() => run(() => moveListTourAction(listId, tourId, "down"))} aria-label={`${title} nach unten`}>
        <ArrowDownIcon aria-hidden />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" disabled={pending} onClick={() => run(() => removeTourFromListAction(listId, tourId))} aria-label={`${title} aus der Liste entfernen`}>
        <XIcon aria-hidden />
      </Button>
    </div>
  );
}
