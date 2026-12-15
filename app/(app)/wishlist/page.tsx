import type { Metadata } from "next";
import { CalendarPlusIcon, ExternalLinkIcon, MountainIcon, SparklesIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { WishlistForm } from "@/components/planning/wishlist-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listWishes } from "@/lib/db/repos/wishlist";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import { requireUser } from "@/lib/session";
import { convertWishAction, deleteWishAction } from "./actions";

export const metadata: Metadata = { title: "Wunschliste" };

const PRIORITY = { 1: "Hohe Priorität", 2: "Mittlere Priorität", 3: "Niedrige Priorität" } as const;

export default async function WishlistPage() {
  const user = await requireUser();
  const wishes = await listWishes(user.id);
  const open = wishes.filter((w) => !w.tourId);
  const converted = wishes.filter((w) => w.tourId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Wunschliste</h1>
        <p className="mt-1 text-sm text-muted-foreground">Gipfel, Routen und Ideen, die du irgendwann machen möchtest. Nur für dich sichtbar.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Neuer Wunsch</CardTitle>
        </CardHeader>
        <CardContent>
          <WishlistForm />
        </CardContent>
      </Card>

      {open.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <SparklesIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Noch keine Wünsche.</p>
        </div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {open.map((w) => (
            <li key={w.id} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-lg font-semibold">{w.title}</h2>
                {w.priority && w.priority in PRIORITY && <Badge variant="secondary">{PRIORITY[w.priority as 1 | 2 | 3]}</Badge>}
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                {w.peakName && (
                  <span className="inline-flex items-center gap-1">
                    <MountainIcon className="size-3.5" aria-hidden /> {w.peakName}
                  </span>
                )}
                {w.routeText && <span>Route: {w.routeText}</span>}
                {w.type && <span>{TOUR_TYPE_LABELS[w.type] ?? w.type}</span>}
                {w.sourceUrl && (
                  <a href={w.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline">
                    Link <ExternalLinkIcon className="size-3" aria-hidden />
                  </a>
                )}
              </p>
              {w.notes && <p className="mt-2 text-sm whitespace-pre-line">{w.notes}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <form action={convertWishAction}>
                  <input type="hidden" name="id" value={w.id} />
                  <Button type="submit">
                    <CalendarPlusIcon aria-hidden /> Als Tour planen
                  </Button>
                </form>
                <ConfirmActionButton
                  action={deleteWishAction}
                  fields={{ id: w.id }}
                  label="Löschen"
                  variant="ghost"
                  icon={<Trash2Icon aria-hidden />}
                  title="Wunsch löschen?"
                  description={`„${w.title}“ wird von deiner Wunschliste entfernt.`}
                  confirmLabel="Löschen"
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {converted.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Schon geplant</h2>
          <ul className="divide-y rounded-lg border">
            {converted.map((w) => (
              <li key={w.id} className="flex min-h-11 items-center justify-between gap-3 px-3 py-1.5">
                <span className="truncate">{w.title}</span>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/tours/${w.tourId}`}>Zur Tour</Link>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
