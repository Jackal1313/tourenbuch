import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Trash2Icon } from "lucide-react";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { EditListDialog } from "@/components/lists/edit-list-form";
import { ListTourControls } from "@/components/lists/list-tour-controls";
import { ListTourPicker } from "@/components/lists/list-tour-picker";
import { SecretLinkSection } from "@/components/share/secret-link-section";
import { ShareDialog } from "@/components/share/share-dialog";
import { OverviewMapLoader } from "@/components/tours/overview-map-loader";
import { StatusBadge } from "@/components/tours/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateDE } from "@/lib/dates";
import { getListForUser } from "@/lib/db/repos/lists";
import { listToursForMapByIds } from "@/lib/db/repos/tours";
import { TOUR_TYPE_LABELS, TOUR_VISIBILITY_LABELS } from "@/lib/labels";
import { requireUser } from "@/lib/session";
import { deleteListAction } from "../actions";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const user = await requireUser();
  const detail = await getListForUser(user.id, (await params).id);
  return { title: detail?.list.name ?? "Liste" };
}

export default async function ListDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const detail = await getListForUser(user.id, id);
  if (!detail) notFound();
  const { list, canEdit, tours } = detail;
  // Karte: nur Touren, die der Betrachter lesen darf (getListForUser liefert bereits nur lesbare)
  const mapTours = await listToursForMapByIds(
    user.id,
    tours.map((t) => t.id),
  );

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Link href="/lists" className="underline-offset-2 hover:underline">
            Listen
          </Link>
          <span aria-hidden>·</span>
          <span>{TOUR_VISIBILITY_LABELS[list.visibility]}</span>
          {!canEdit && <span>· von {list.ownerName}</span>}
          <span>
            · {tours.length} {tours.length === 1 ? "Tour" : "Touren"}
          </span>
        </div>
        <h1 className="text-3xl font-semibold">{list.name}</h1>
        {list.description && <p className="max-w-prose whitespace-pre-line text-muted-foreground">{list.description}</p>}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <EditListDialog listId={list.id} name={list.name} description={list.description} />
            <ShareDialog target={{ kind: "list", id: list.id }} title={list.name}>
              <SecretLinkSection target={{ kind: "list", id: list.id }} />
            </ShareDialog>
            <ConfirmActionButton
              action={deleteListAction}
              fields={{ id: list.id }}
              label="Löschen"
              icon={<Trash2Icon aria-hidden />}
              title="Liste löschen?"
              description={`„${list.name}“ wird gelöscht. Die Touren in der Liste bleiben erhalten.`}
              confirmLabel="Liste löschen"
            />
          </div>
        )}
      </div>

      {mapTours.some((t) => t.track.length >= 2 || t.start) && (
        <section aria-label="Karte der Listentouren">
          <OverviewMapLoader tours={mapTours} />
        </section>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Touren</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {tours.length === 0 ? (
            <p className="text-sm text-muted-foreground">{canEdit ? "Noch keine Tour in dieser Liste. Füge unten Touren hinzu." : "Diese Liste ist noch leer."}</p>
          ) : (
            <ol className="divide-y rounded-lg border" aria-label="Touren der Liste">
              {tours.map((t, i) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2" data-testid="list-tour">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{i + 1}.</span>
                    <div className="min-w-0">
                      <Link href={`/tours/${t.id}`} className="block truncate font-medium underline-offset-2 hover:underline">
                        {t.title}
                      </Link>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <StatusBadge status={t.status} aborted={t.aborted} />
                        <span>{t.date ? formatDateDE(t.date) : "ohne Datum"}</span>
                        <span>{TOUR_TYPE_LABELS[t.type] ?? t.type}</span>
                        {!t.isOwner && <span>von {t.ownerName}</span>}
                      </p>
                    </div>
                  </div>
                  {canEdit && <ListTourControls listId={list.id} tourId={t.id} title={t.title} first={i === 0} last={i === tours.length - 1} />}
                </li>
              ))}
            </ol>
          )}

          {canEdit && (
            <div className="space-y-2">
              <h2 className="text-sm font-medium">Touren hinzufügen</h2>
              <ListTourPicker listId={list.id} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
