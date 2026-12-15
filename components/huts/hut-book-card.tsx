import { BedDoubleIcon, HeartIcon, HouseIcon, MoonIcon } from "lucide-react";
import Link from "next/link";
import type { HutBookStats } from "@/lib/hut-visits";
import { refToSlug } from "@/lib/hut-utils";

function Tile({ icon: Icon, label, value, hint }: { icon: typeof HouseIcon; label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden /> {label}
      </dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Hüttenbuch-Kennzahlen: Hütten, Besuche, Nächte, Lieblingshütte. */
export function HutBookCard({ stats, names }: { stats: HutBookStats; names: Record<string, string> }) {
  const fav = stats.favorite;
  return (
    <section aria-labelledby="hutbook-title" className="space-y-2">
      <h2 id="hutbook-title" className="text-lg font-semibold">
        Hüttenbuch
      </h2>
      {stats.visits === 0 ? (
        <p className="text-sm text-muted-foreground">Noch keine Besuche. Trage bei einer Hütte deinen ersten Besuch ein oder verknüpfe Hütten mit einer Tour.</p>
      ) : (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile icon={HouseIcon} label="Hütten" value={stats.huts} hint={`${stats.overnightHuts} mit Übernachtung, ${stats.stopHuts} mit Einkehr`} />
          <Tile icon={BedDoubleIcon} label="Besuche" value={stats.visits} hint={`${stats.summerVisits} Sommer, ${stats.winterVisits} Winter`} />
          <Tile icon={MoonIcon} label="Nächte" value={stats.nights} />
          <Tile
            icon={HeartIcon}
            label="Lieblingshütte"
            value={
              fav ? (
                <Link href={`/huts/${refToSlug(fav.hutRef)}`} className="text-base underline-offset-2 hover:underline">
                  {names[fav.hutRef] ?? fav.hutRef}
                </Link>
              ) : (
                "–"
              )
            }
            hint={fav ? `${fav.visits}× besucht${fav.avgRating != null ? `, ⌀ ${fav.avgRating.toFixed(1).replace(".", ",")} Sterne` : ""}` : undefined}
          />
        </dl>
      )}
    </section>
  );
}
