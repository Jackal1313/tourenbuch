/**
 * Vorschau einer GPX/FIT-Datei fuer das Tourformular: Kennzahlen + Gipfel-/Huettenvorschlaege.
 * Speichert nichts; die endgueltige Verarbeitung passiert beim Speichern der Tour (Server Action).
 */
import { NextResponse } from "next/server";
import { customHutViewsNearTrack } from "@/lib/db/repos/huts";
import { BodyTooLargeError, declaredTooLarge, readFormDataLimited } from "@/lib/http-body";
import { getCurrentUser } from "@/lib/session";
import { berlinDate, berlinTime } from "@/lib/dates";
import { MAX_TRACK_BYTES } from "@/lib/tour-form";
import { processTrackFile, TrackImportError } from "@/lib/track-import";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Grenze fuer den ganzen multipart-Body: Datei + Overhead fuer Header/Boundary. */
const MAX_BODY_BYTES = MAX_TRACK_BYTES + 64 * 1024;
const tooLarge = () => NextResponse.json({ error: "Die Datei ist größer als 15 MB." }, { status: 413 });

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (declaredTooLarge(req, MAX_BODY_BYTES)) return tooLarge();
  let file: File | null = null;
  try {
    // gestreamt gezaehlt: harte Grenze unabhaengig von content-length
    const form = await readFormDataLimited(req, MAX_BODY_BYTES);
    const f = form.get("file");
    if (f instanceof File) file = f;
  } catch (e) {
    if (e instanceof BodyTooLargeError) return tooLarge();
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }
  if (!file) return NextResponse.json({ error: "Keine Datei übermittelt." }, { status: 400 });
  if (file.size > MAX_TRACK_BYTES) return tooLarge();
  try {
    const t = await processTrackFile(file.name, await file.arrayBuffer());
    const customHuts = await customHutViewsNearTrack(user.id, t.track.map(([lon, lat]) => ({ lat, lon })));
    const started = t.startedAtMs ? new Date(t.startedAtMs) : null;
    return NextResponse.json({
      title: t.title,
      date: started ? berlinDate(started) : null,
      startTime: started ? berlinTime(started) : null,
      distanceKm: Math.round(t.distanceM / 10) / 100,
      ascentM: t.ascentM,
      descentM: t.descentM,
      durationS: t.durationS,
      maxAltM: t.maxAltM,
      peaks: t.suggestedPeaks.map((p) => ({ osmId: p.id, name: p.nameDe ?? p.name, ele: p.ele })),
      huts: [...t.suggestedHuts, ...customHuts].map((h) => ({ ref: h.ref, name: h.name, ele: h.ele })),
      pointCount: t.track.length,
    });
  } catch (e) {
    if (e instanceof TrackImportError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error("[parse-track]", e);
    return NextResponse.json({ error: "Die Datei konnte nicht verarbeitet werden." }, { status: 500 });
  }
}
