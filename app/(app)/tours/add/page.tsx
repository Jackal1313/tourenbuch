import type { Metadata } from "next";
import Link from "next/link";
import { AddStravaCard } from "@/components/tours/add-strava-card";
import { BatchUpload } from "@/components/tours/batch-upload";
import { UrlImport } from "@/components/tours/url-import";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseBatchKind } from "@/lib/batch-import";
import { supportedSites } from "@/lib/importers";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Tour hinzufügen" };

type SearchValue = string | string[] | undefined;

/** Erste http(s)-Adresse aus den Share-/Query-Parametern (`url`, sonst `text`, sonst `title`). */
function sharedUrl(params: { url?: SearchValue; text?: SearchValue; title?: SearchValue }): string | null {
  for (const v of [params.url, params.text, params.title]) {
    const s = Array.isArray(v) ? v[0] : v;
    const m = s?.match(/https?:\/\/[^\s<>"']+/i);
    if (m) return m[0];
  }
  return null;
}

export default async function AddTourPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string | string[]; url?: SearchValue; text?: SearchValue; title?: SearchValue }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const initialUrl = sharedUrl(params);
  // Ein geteilter Link ist immer eine Tourenidee
  const kind = initialUrl ? "idea" : parseBatchKind(params.kind);
  const sites = supportedSites();

  const tab = (value: "idea" | "done", label: string) => (
    <Link
      href={`/tours/add?kind=${value}`}
      aria-current={kind === value ? "page" : undefined}
      className={cn(
        "flex-1 rounded-lg px-4 py-2 text-center text-sm font-medium transition-colors",
        kind === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold">Tour hinzufügen</h1>
        <p className="text-sm text-muted-foreground">Idee oder schon gemacht?</p>
        <nav aria-label="Art der Tour" className="flex gap-1 rounded-xl border bg-card p-1">
          {tab("idea", "Tourenidee")}
          {tab("done", "Schon gemacht")}
        </nav>
      </div>

      {kind === "idea" ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>1. Link zu einer Tourenseite</CardTitle>
              <CardDescription>Der schnellste Weg: Adresse einfügen, Angaben prüfen, als Idee speichern.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <UrlImport key={initialUrl ?? ""} kind="idea" large initialUrl={initialUrl ?? undefined} />
              <div className="space-y-1 text-sm" data-testid="supported-sites">
                <p className="font-medium">Unterstützte Seiten (voller Import):</p>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                  {sites.map((s) => (
                    <li key={s.id}>{s.label}</li>
                  ))}
                </ul>
                <p className="pt-1 text-xs text-muted-foreground">
                  Andere Seiten liefern nur Titel, Bild und Link. hikr.org, alpenvereinaktiv und Outdooractive blockieren automatische Abrufe (bei Sperre erscheint ein Hinweis): dort die GPX-Datei herunterladen und unter 2. hochladen.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>2. GPX/FIT hochladen (auch mehrere)</CardTitle>
              <CardDescription>Jede Datei wird eine eigene Tourenidee. Ein Datum ist nicht nötig.</CardDescription>
            </CardHeader>
            <CardContent>
              <BatchUpload kind="idea" />
            </CardContent>
          </Card>

          <p className="text-sm text-muted-foreground">
            3.{" "}
            <Link href="/tours/new?status=idea" className="underline">
              Von Hand eintragen (Notfall)
            </Link>
          </p>
        </>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">1. Strava</h2>
            <AddStravaCard userId={user.id} />
          </section>

          <Card>
            <CardHeader>
              <CardTitle>2. GPX/FIT hochladen, mehrere gleichzeitig</CardTitle>
              <CardDescription>Datum und Kennzahlen kommen aus der Datei. Jede Datei wird eine eigene gemachte Tour.</CardDescription>
            </CardHeader>
            <CardContent>
              <BatchUpload kind="done" />
            </CardContent>
          </Card>

          <p className="text-sm text-muted-foreground">
            3.{" "}
            <Link href="/tours/new?status=done" className="underline">
              Von Hand eintragen
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
