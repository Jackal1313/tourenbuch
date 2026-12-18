import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon, CheckCircle2Icon } from "lucide-react";
import { DismissedStays } from "@/components/huts/dismissed-stays";
import { StaySuggestions } from "@/components/huts/stay-suggestions";
import { Button } from "@/components/ui/button";
import { listDismissedStaySuggestions, listStaySuggestions } from "@/lib/db/repos/hut-stays";
import { listToursWithOpenHuts } from "@/lib/db/repos/tour-huts";
import { formatDateDE } from "@/lib/dates";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Hütten-Vorschläge" };

export default async function OpenHutsPage() {
  const user = await requireUser();
  const [suggestions, dismissed, tours] = await Promise.all([
    listStaySuggestions(user.id),
    listDismissedStaySuggestions(user.id),
    listToursWithOpenHuts(user.id, { includeTrack: false }),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Hütten-Vorschläge</h1>
        <Button asChild variant="outline">
          <Link href="/huts">
            <ArrowLeftIcon aria-hidden /> Hütten
          </Link>
        </Button>
      </div>

      {suggestions.length === 0 && tours.length === 0 && (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <CheckCircle2Icon className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium">Alles eingetragen.</p>
          <p className="mt-1 text-sm text-muted-foreground">Keine Vorschläge und keine Tour mit offenen Hütten.</p>
        </div>
      )}

      <section className="space-y-3" aria-labelledby="stay-suggestions-heading">
        <div className="space-y-1">
          <h2 id="stay-suggestions-heading" className="text-lg font-semibold">
            Aus dem Track
          </h2>
          <p className="text-sm text-muted-foreground">
            Vorschläge aus den GPX-Tracks gemachter Touren: Start oder Ende an einer Hütte gilt als Übernachtung (Start: am Vortag), eine längere Pause an einer Hütte als Einkehr. Folge-Touren an derselben Hütte ergeben nur eine Übernachtung. Nichts wird ohne deine Bestätigung eingetragen.
          </p>
        </div>
        {suggestions.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Keine Vorschläge aus den Tracks.</p>
        ) : (
          <StaySuggestions suggestions={suggestions} />
        )}
        {dismissed.length > 0 && <DismissedStays suggestions={dismissed} />}
      </section>

      {tours.length > 0 && (
        <section className="space-y-3" aria-labelledby="open-huts-heading">
          <div className="space-y-1">
            <h2 id="open-huts-heading" className="text-lg font-semibold">
              In der Tour, ohne Besuch
            </h2>
            <p className="text-sm text-muted-foreground">
              Gemachte Touren mit Hütten, bei denen du noch nicht eingetragen hast, ob du eingekehrt bist oder übernachtet hast. Öffne die Tour und bestätige die Hütten.
            </p>
          </div>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {tours.length} {tours.length === 1 ? "Tour" : "Touren"}
          </p>
          <ul className="grid gap-2.5 lg:grid-cols-2">
            {tours.map((t) => (
              <li key={t.id}>
                <Link href={`/tours/${t.id}`} className="block space-y-2 rounded-xl border bg-card p-4 transition-colors hover:bg-accent">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{t.title}</span>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{formatDateDE(t.date)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">In der Tour, ohne Besuch</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {t.huts.map((h) => (
                      <li key={h.ref} className="rounded-full border px-2.5 py-0.5 text-sm">
                        {h.name}
                        {h.ele ? <span className="text-muted-foreground tabular-nums"> · {h.ele} m</span> : null}
                      </li>
                    ))}
                  </ul>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
