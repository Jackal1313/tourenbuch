/**
 * URL-Import: `POST { url }` -> `ImportedTour` + Importer-Kennung + Gipfeltreffer + Duplikate.
 * Speichert nichts; das Ergebnis fuellt das Tourformular vor.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { matchImportedHutNames } from "@/lib/db/repos/huts";
import { recordImportEvent } from "@/lib/db/repos/import-events";
import { findOwnToursBySourceUrl } from "@/lib/db/repos/tours";
import { ImportError, importFromUrl, toUrl, type ImportErrorCode } from "@/lib/importers";
import { eventFromError, eventFromResult, type ImportEventData } from "@/lib/importers/events";
import { matchPeaks, type MatchedPeak } from "@/lib/importers/match-peaks";
import { hitAll } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import type { ImportedTour } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export interface ImportUrlResponse {
  importerId: string;
  importerLabel: string;
  tour: ImportedTour;
  /** Gipfel mit OSM-Treffer (`osmId`/`ele`) bzw. nur Name. */
  peaks: MatchedPeak[];
  /** Huetten laut Quelle; `ref` gesetzt, wenn eindeutig auf den Katalog abgebildet (nur Vorschlag). */
  huts: { name: string; ref: string | null; hutName: string | null; ele: number | null }[];
  warnings: string[];
  /** Eigene Touren mit gleicher Quell-URL. */
  duplicates: { id: string; title: string; date: string | null }[];
}

const STATUS: Record<ImportErrorCode, number> = {
  invalid_url: 400,
  blocked: 400,
  blocked_by_site: 502,
  unsupported: 422,
  parse_failed: 422,
  unreachable: 502,
  http_error: 502,
  too_large: 502,
};

const bodySchema = z.object({ url: z.string().trim().min(1).max(2000) });

/** URL-Varianten fuer den Duplikatvergleich (mit/ohne Slash am Ende, ohne #Anker). */
function urlVariants(...urls: string[]): string[] {
  const set = new Set<string>();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      u.hash = "";
      const href = u.href;
      set.add(href);
      set.add(href.endsWith("/") ? href.slice(0, -1) : `${href}/`);
    } catch {
      /* ignorieren */
    }
  }
  return [...set];
}

/** Parser-Ueberwachung: nur Seitenkennung und Fehlercode, nie die URL. Fehler hier brechen den Import nicht ab. */
async function track(ev: ImportEventData | null) {
  if (!ev) return;
  try {
    await recordImportEvent(ev.site, ev.ok, ev.errorCode);
  } catch (e) {
    console.error("[import-url] Ereignis nicht gespeichert", e);
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Bitte eine Internetadresse angeben." }, { status: 400 });
  }

  if (!(await hitAll([{ key: `import-url:${user.id}`, limit: 30, windowSec: 3600 }]))) {
    return NextResponse.json({ error: "Zu viele Importe in kurzer Zeit. Bitte in einer Stunde erneut versuchen." }, { status: 429 });
  }

  let recorded = false;
  try {
    const input = toUrl(body.url);
    const result = await importFromUrl(input);
        await track(eventFromResult(result));
    recorded = true;
    const duplicates = await findOwnToursBySourceUrl(user.id, urlVariants(input.href, result.tour.sourceUrl));
    const res: ImportUrlResponse = {
      importerId: result.importerId,
      importerLabel: result.importerLabel,
      tour: result.tour,
      peaks: matchPeaks(result.tour.peaks),
      huts: (await matchImportedHutNames(user.id, (result.tour.huts ?? []).map((h) => h.name))).map((m) => ({
        name: m.name,
        ref: m.hut?.ref ?? null,
        hutName: m.hut?.name ?? null,
        ele: m.hut?.ele ?? null,
      })),
      warnings: result.warnings,
      duplicates,
    };
    return NextResponse.json(res);
  } catch (e) {
    if (e instanceof ImportError) {
      let url: URL | null = null;
      try {
        url = toUrl(body.url);
      } catch {
        /* ungueltige Adresse: kein Ereignis */
      }
      await track(eventFromError(url, e));
      return NextResponse.json({ error: e.message, code: e.code }, { status: STATUS[e.code] });
    }
    console.error("[import-url]", e);
    if (!recorded) await track({ site: "other", ok: false, errorCode: "internal" });
    return NextResponse.json({ error: "Der Import ist fehlgeschlagen. Bitte später erneut versuchen." }, { status: 500 });
  }
}
