"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { berlinDate, berlinLocalToDate } from "@/lib/dates";
import { listPhotoBlobKeys } from "@/lib/db/repos/photos";
import { hutExists } from "@/lib/db/repos/huts";
import { visitNights, type TourHutWrite } from "@/lib/db/repos/tour-huts";
import { deleteTour, getTourForEdit, saveTourWithRelations, type TourWrite } from "@/lib/db/repos/tours";
import { clearWeather, saveManualWeather } from "@/lib/db/repos/weather";
import { runJobs } from "@/lib/jobs";
import { requireUser } from "@/lib/session";
import { blobKey, getBlobStore } from "@/lib/storage";
import { MAX_TRACK_BYTES, parseTourFormData, type FieldErrors } from "@/lib/tour-form";
import { processTrackFile, TrackImportError, type ProcessedTrack } from "@/lib/track-import";
import { enqueueWeatherFetch, refreshTourWeather } from "@/lib/weather-service";
import { WEATHER_SYMBOLS } from "@/lib/types";

export type TourFormState = { message: string; fieldErrors: FieldErrors } | null;

const fail = (message: string, fieldErrors: FieldErrors = {}): TourFormState => ({ message, fieldErrors });

/** Nach der Antwort faellige Jobs (u. a. Wetter) abarbeiten, damit das Wetter ohne Cron-Wartezeit erscheint. */
function runJobsSoon() {
  after(async () => {
    try {
      await runJobs({ timeBudgetMs: 15_000, batchSize: 3 });
    } catch (e) {
      console.error("[tours] Jobs nach dem Speichern fehlgeschlagen", e);
    }
  });
}

/**
 * Tour anlegen (`tourId` null) oder bearbeiten. Bei Erfolg Redirect auf die Detailseite,
 * bei Fehlern der Formular-Zustand mit Meldungen.
 */
export async function saveTourAction(tourId: string | null, formData: FormData): Promise<TourFormState> {
  const user = await requireUser();
  const parsed = parseTourFormData(formData);
  if (!parsed.ok) return fail(parsed.message, parsed.fieldErrors);
  const input = parsed.input;

  const existing = tourId ? await getTourForEdit(user.id, tourId) : null;
  if (tourId && !existing) return fail("Diese Tour wurde nicht gefunden oder du darfst sie nicht bearbeiten.");

  let processed: ProcessedTrack | null = null;
  const file = formData.get("track");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_TRACK_BYTES) return fail("Die Datei ist größer als 15 MB.", { track: "Die Datei ist größer als 15 MB." });
    try {
      processed = await processTrackFile(file.name, await file.arrayBuffer());
    } catch (e) {
      if (e instanceof TrackImportError) return fail(e.message, { track: e.message });
      console.error("[tours] Track-Verarbeitung fehlgeschlagen", e);
      return fail("Die Datei konnte nicht verarbeitet werden.", { track: "Die Datei konnte nicht verarbeitet werden." });
    }
  }
  const removeTrack = formData.get("removeTrack") === "on" && !processed;

  const trackStart = processed?.startedAtMs ? new Date(processed.startedAtMs) : null;
  const date = input.date ?? (trackStart ? berlinDate(trackStart) : null);
  const startedAt: Date | null = input.startTime && date ? berlinLocalToDate(date, input.startTime) : trackStart;
  const endDate = input.endDate && date && input.endDate >= date ? input.endDate : null;

  // Huetten: nur bekannte Eintraege; Besuche entstehen nur bei bestaetigter Auswahl und nicht fuer Ideen
  const hutWrites: TourHutWrite[] = [];
  for (const h of input.huts) {
    if (!(await hutExists(h.ref))) return fail("Eine gewählte Hütte ist unbekannt. Bitte Auswahl prüfen.", { huts: "Eine gewählte Hütte ist unbekannt." });
    hutWrites.push({
      hutRef: h.ref as TourHutWrite["hutRef"],
      kind: h.kind,
      date: h.date ?? null,
      nights: visitNights(h.kind, h.nights ?? (h.kind === "overnight" ? 1 : 0)),
      createVisit: h.createVisit && input.status === "done",
    });
  }

  const id = existing?.id ?? randomUUID();
  const store = getBlobStore();
  const fields: TourWrite["fields"] = {
    title: input.title,
    status: input.status,
    date,
    endDate,
    startedAt,
    type: input.type,
    distanceM: input.distanceM ?? processed?.distanceM ?? null,
    ascentM: input.ascentM ?? processed?.ascentM ?? null,
    descentM: input.descentM ?? processed?.descentM ?? null,
    durationS: input.durationS ?? processed?.durationS ?? null,
    maxAltM: input.maxAltM ?? processed?.maxAltM ?? null,
    notes: input.notes,
    rating: input.rating == null ? null : Math.round(input.rating),
    visibility: input.visibility,
    aborted: input.aborted,
  };
  if (processed) {
    fields.track = processed.track;
    fields.startPoint = processed.startPoint;
    fields.profile = processed.profile;
    fields.gpxKey = blobKey.gpx(id);
    if (!existing || existing.source === "manual") fields.source = "gpx";
  } else if (removeTrack) {
    fields.track = null;
    fields.startPoint = null;
    fields.profile = null;
    fields.gpxKey = null;
  }

  // URL-Import (nur beim Anlegen): Quelle `url` + Link merken, auch wenn der Import einen Track mitbrachte.
  const importUrl = String(formData.get("sourceUrl") ?? "").trim();
  if (!existing && formData.get("source") === "url" && importUrl.length <= 2000 && /^https?:\/\//i.test(importUrl)) {
    fields.source = "url";
    fields.sourceUrl = importUrl;
  }

  let blobWritten = false;
  try {
    if (processed) {
      await store.put(blobKey.gpx(id), processed.gpxGz, "application/gzip");
      blobWritten = true;
    }
    const saved = await saveTourWithRelations(
      user.id,
      existing?.id ?? null,
      {
        fields,
        difficulties: input.difficulties,
        peaks: input.peaks,
        huts: hutWrites,
        // Beim Anlegen einer Idee direkt mit App-Nutzern teilen (lesend); unbekannte IDs filtert das Repo
        userShares:
          !existing && input.status === "idea"
            ? formData
                .getAll("shareUserId")
                .filter((x): x is string => typeof x === "string")
                .slice(0, 200)
            : undefined,
        // Begleitung nur bei gemachten Touren; bei Ideen bleibt sie unveraendert
        companions: input.status === "done" ? input.companions : undefined,
      },
      id,
    );
    if (!saved) {
      if (blobWritten && !existing) await store.delete(blobKey.gpx(id)).catch(() => {});
      return fail("Die Tour konnte nicht gespeichert werden.");
    }
    if (removeTrack && existing?.gpxKey) await store.delete(existing.gpxKey).catch(() => {});
    if (saved.status === "done" && saved.date) {
      await enqueueWeatherFetch(saved);
      runJobsSoon();
    }
    revalidatePath("/tours");
    revalidatePath(`/tours/${saved.id}`);
    revalidatePath("/huts");
    redirect(`/tours/${saved.id}`);
  } catch (e) {
    if (isRedirectError(e)) throw e;
    if (blobWritten && !existing) await store.delete(blobKey.gpx(id)).catch(() => {});
    console.error("[tours] Speichern fehlgeschlagen", e);
    return fail("Die Tour konnte nicht gespeichert werden. Bitte später erneut versuchen.");
  }
}

function isRedirectError(e: unknown): boolean {
  return typeof e === "object" && e !== null && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");
}

export async function deleteTourAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const tour = await getTourForEdit(user.id, id);
  if (!tour) redirect("/tours");
  const photoKeys = await listPhotoBlobKeys(tour.id);
  const ok = await deleteTour(user.id, tour.id, { deleteHutVisits: formData.get("deleteHutVisits") === "on" });
  if (ok) {
    const store = getBlobStore();
    for (const key of [...(tour.gpxKey ? [tour.gpxKey] : []), ...photoKeys]) await store.delete(key).catch(() => {});
  }
  revalidatePath("/tours");
  redirect("/tours");
}

// ---------------------------------------------------------------------------
// Wetter
// ---------------------------------------------------------------------------

const optNum = (min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v.trim().replace(",", ".")) : undefined),
    z.number().min(min).max(max).optional(),
  );

const manualWeatherSchema = z.object({
  symbol: z.preprocess((v) => (v === "" ? undefined : v), z.enum(WEATHER_SYMBOLS).optional()),
  tempMin: optNum(-70, 60),
  tempMax: optNum(-70, 60),
  windMaxKmh: optNum(0, 400),
  note: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : undefined), z.string().max(1000).optional()),
});

export type WeatherFormState = { ok: boolean; message: string } | null;

export async function saveManualWeatherAction(tourId: string, _prev: WeatherFormState, formData: FormData): Promise<WeatherFormState> {
  const user = await requireUser();
  const parsed = manualWeatherSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: "Bitte die Werte prüfen (Temperatur −70…60 °C, Wind 0…400 km/h)." };
  const v = parsed.data;
  if (!v.symbol && v.tempMin == null && v.tempMax == null && v.windMaxKmh == null && !v.note) {
    return { ok: false, message: "Bitte mindestens einen Wert eingeben." };
  }
  if (v.tempMin != null && v.tempMax != null && v.tempMin > v.tempMax) {
    return { ok: false, message: "Die Mindesttemperatur liegt über der Höchsttemperatur." };
  }
  const ok = await saveManualWeather(user.id, tourId, {
    symbol: v.symbol ?? null,
    tempMin: v.tempMin ?? null,
    tempMax: v.tempMax ?? null,
    windMaxKmh: v.windMaxKmh ?? null,
    note: v.note ?? null,
  });
  if (!ok) return { ok: false, message: "Tour nicht gefunden." };
  revalidatePath(`/tours/${tourId}`);
  revalidatePath("/tours");
  return { ok: true, message: "Wetter gespeichert." };
}

/** Wetter automatisch (neu) abrufen; verwirft vorher manuelle Eingaben nur, wenn `reset` gesetzt ist. */
export async function fetchWeatherAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const tour = await getTourForEdit(user.id, id);
  if (!tour) return;
  if (formData.get("reset") === "1") await clearWeather(user.id, tour.id);
  try {
    await refreshTourWeather(tour.id);
  } catch (e) {
    console.error("[weather] Abruf fehlgeschlagen", e);
    await enqueueWeatherFetch(tour);
  }
  revalidatePath(`/tours/${tour.id}`);
  revalidatePath("/tours");
}
