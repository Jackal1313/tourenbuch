import type { Metadata } from "next";
import Link from "next/link";
import { ListIcon, UsersIcon } from "lucide-react";
import { NewListDialog } from "@/components/lists/new-list-dialog";
import { listReadableLists, type ListSummary } from "@/lib/db/repos/lists";
import { TOUR_VISIBILITY_LABELS } from "@/lib/labels";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Listen" };

function ListCard({ list }: { list: ListSummary }) {
  return (
    <Link
      href={`/lists/${list.id}`}
      className="block rounded-xl border bg-card p-4 text-card-foreground transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 truncate font-heading text-lg font-semibold">{list.name}</h3>
        <span className="shrink-0 rounded-full border px-2 text-xs text-muted-foreground">{TOUR_VISIBILITY_LABELS[list.visibility]}</span>
      </div>
      {list.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{list.description}</p>}
      <p className="mt-2 text-sm text-muted-foreground">
        {list.tourCount} {list.tourCount === 1 ? "Tour" : "Touren"}
        {!list.isOwner && <> · von {list.ownerName}</>}
      </p>
    </Link>
  );
}

export default async function ListsPage() {
  const user = await requireUser();
  const [own, shared] = await Promise.all([listReadableLists(user.id, "own"), listReadableLists(user.id, "shared")]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Listen</h1>
        <NewListDialog />
      </div>

      <section aria-labelledby="own-lists" className="space-y-3">
        <h2 id="own-lists" className="text-lg font-semibold">
          Meine Listen
        </h2>
        {own.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center">
            <ListIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
            <p className="mt-3 font-medium">Noch keine Liste.</p>
            <p className="mt-1 text-sm text-muted-foreground">Sammle Touren zu einem Thema und teile die Liste mit anderen.</p>
          </div>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {own.map((l) => (
              <li key={l.id}>
                <ListCard list={l} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="shared-lists" className="space-y-3">
        <h2 id="shared-lists" className="text-lg font-semibold">
          Mit mir geteilt
        </h2>
        {shared.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center">
            <UsersIcon className="mx-auto size-8 text-muted-foreground" aria-hidden />
            <p className="mt-3 font-medium">Noch keine Liste mit dir geteilt.</p>
          </div>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {shared.map((l) => (
              <li key={l.id}>
                <ListCard list={l} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
