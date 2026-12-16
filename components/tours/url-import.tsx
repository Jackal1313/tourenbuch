"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangleIcon, LinkIcon, LoaderCircleIcon, SparklesIcon } from "lucide-react";
import type { ImportUrlResponse } from "@/app/api/import/url/route";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateDE, formatDuration } from "@/lib/dates";
import { SCALES } from "@/lib/difficulty";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import { importedToFormInitial } from "@/lib/importers/to-form";
import { TourForm } from "./tour-form";

/** Importierter Tour-Link: Adresse eingeben, Vorschau lesen, vorausgefuelltes Tourformular pruefen und speichern. */
export function UrlImport({
  kind = "idea",
  large = false,
  initialUrl,
}: { kind?: "idea" | "done"; large?: boolean; /** z. B. aus dem Teilen-Menue: wird vorausgefuellt und sofort importiert */ initialUrl?: string } = {}) {
  const [url, setUrl] = useState(initialUrl ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(ImportUrlResponse & { nonce: number }) | null>(null);
  const autoStarted = useRef(false);

  useEffect(() => {
    if (initialUrl && !autoStarted.current) {
      autoStarted.current = true;
      void importUrl(initialUrl);
    }
  }, [initialUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  function run(e: React.FormEvent) {
    e.preventDefault();
    void importUrl(url);
  }

  async function importUrl(raw: string) {
    if (!raw.trim() || loading) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/import/url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: raw.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Der Import ist fehlgeschlagen.");
        return;
      }
      setResult({ ...(json as ImportUrlResponse), nonce: Date.now() });
    } catch {
      setError("Der Server ist nicht erreichbar. Bitte später erneut versuchen.");
    } finally {
      setLoading(false);
    }
  }

  const t = result?.tour;
  return (
    <div className="space-y-5">
      <form onSubmit={run} className="space-y-2" noValidate>
        <Label htmlFor="import-url">Link zur Tour</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="import-url"
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.komoot.com/tour/…"
            autoComplete="off"
            aria-invalid={Boolean(error) || undefined}
            className={large ? "h-12 text-base" : undefined}
          />
          <Button type="submit" size={large ? "lg" : undefined} disabled={loading || !url.trim()}>
            {loading ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : <LinkIcon aria-hidden />}
            {loading ? "Lese Seite …" : "Übernehmen"}
          </Button>
        </div>
        {!large && (
          <p className="text-xs text-muted-foreground">Öffentliche Tourenseiten. Unbekannte Seiten liefern nur Titel, Bild und Link.</p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>

      {result && t && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <SparklesIcon className="size-5 text-alpenglow" aria-hidden /> Erkannt: {result.importerLabel}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-muted-foreground">Bitte alle übernommenen Felder prüfen: Der Import liest Webseiten automatisch und kann sich irren.</p>
              {result.duplicates.length > 0 && (
                <div role="alert" className="flex gap-2 rounded-lg border border-alpenglow/50 bg-alpenglow/10 p-3">
                  <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-alpenglow" aria-hidden />
                  <div>
                    Diesen Link hast du schon importiert:{" "}
                    {result.duplicates.map((d, i) => (
                      <span key={d.id}>
                        {i > 0 && ", "}
                        <Link href={`/tours/${d.id}`} className="underline" target="_blank">
                          {d.title}
                          {d.date ? ` (${formatDateDE(d.date)})` : ""}
                        </Link>
                      </span>
                    ))}
                    . Speichern legt eine weitere Tour an.
                  </div>
                </div>
              )}
              {result.warnings.map((w) => (
                <p key={w} className="text-muted-foreground">
                  {w}
                </p>
              ))}
              <div className="flex gap-3">
                {t.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.imageUrl} alt="" referrerPolicy="no-referrer" className="h-24 w-32 shrink-0 rounded-md object-cover" />
                )}
                <dl className="grid flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt className="text-muted-foreground">Titel</dt>
                  <dd className="font-medium">{t.title}</dd>
                  {t.description && (
                    <>
                      <dt className="text-muted-foreground">Text</dt>
                      <dd className="line-clamp-3">{t.description}</dd>
                    </>
                  )}
                  {t.type && (
                    <>
                      <dt className="text-muted-foreground">Typ</dt>
                      <dd>{TOUR_TYPE_LABELS[t.type]}</dd>
                    </>
                  )}
                  {t.date && (
                    <>
                      <dt className="text-muted-foreground">Datum</dt>
                      <dd>{formatDateDE(t.date)}</dd>
                    </>
                  )}
                  {(t.distanceM != null || t.ascentM != null || t.durationS != null) && (
                    <>
                      <dt className="text-muted-foreground">Kennzahlen</dt>
                      <dd>
                        {[
                          t.distanceM != null && `${String(Math.round(t.distanceM / 100) / 10).replace(".", ",")} km`,
                          t.ascentM != null && `${t.ascentM} Hm ↑`,
                          t.descentM != null && `${t.descentM} Hm ↓`,
                          t.durationS != null && `${formatDuration(t.durationS)} h`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </dd>
                    </>
                  )}
                  {t.difficulty && t.difficulty.length > 0 && (
                    <>
                      <dt className="text-muted-foreground">Schwierigkeit</dt>
                      <dd>{t.difficulty.map((d) => `${SCALES[d.scale].label} ${d.grade}`).join(", ")}</dd>
                    </>
                  )}
                  {result.peaks.length > 0 && (
                    <>
                      <dt className="text-muted-foreground">Gipfel</dt>
                      <dd>{result.peaks.map((p) => (p.route ? `${p.name} (${p.route})` : p.name)).join(", ")}</dd>
                    </>
                  )}
                  {t.gpx && (
                    <>
                      <dt className="text-muted-foreground">Track</dt>
                      <dd>GPX gefunden, wird wie eine hochgeladene Datei übernommen</dd>
                    </>
                  )}
                </dl>
              </div>
            </CardContent>
          </Card>
          <TourForm
            key={result.nonce}
            initial={importedToFormInitial(t, result.peaks, undefined, kind)}
            importSource={{ sourceUrl: t.sourceUrl, gpx: t.gpx, huts: result.huts }}
          />
        </>
      )}
    </div>
  );
}
