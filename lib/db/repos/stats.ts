/**
 * Lesezugriffe fuer Statistik und Gipfelbuch. Beides betrifft nur die EIGENEN, gemachten Touren
 * (`owner_id = userId`, `status = 'done'`); fremde (geteilte) Touren und Ideen zaehlen nicht.
 * Abgebrochene Touren zaehlen in der Statistik, aber nicht im Gipfelbuch (Gipfel nicht erreicht).
 */
import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { PeakBookRow } from "../../peak-book";
import type { StatTour } from "../../stats";
import { db } from "../index";
import { tourDifficulties, tourPeaks, tours } from "../schema";

const ownDone = (userId: string) => and(eq(tours.ownerId, userId), eq(tours.status, "done"));

export async function listOwnDoneToursForStats(userId: string): Promise<StatTour[]> {
  const rows = await db
    .select({
      id: tours.id,
      title: tours.title,
      date: tours.date,
      type: tours.type,
      distanceM: tours.distanceM,
      ascentM: tours.ascentM,
      durationS: tours.durationS,
      maxAltM: tours.maxAltM,
    })
    .from(tours)
    .where(ownDone(userId));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [diffs, peaks] = await Promise.all([
    db
      .select({ tourId: tourDifficulties.tourId, scale: tourDifficulties.scale, grade: tourDifficulties.grade })
      .from(tourDifficulties)
      .where(inArray(tourDifficulties.tourId, ids))
      .orderBy(asc(tourDifficulties.sortOrder)),
    db
      .select({ tourId: tourPeaks.tourId, name: tourPeaks.name, ele: tourPeaks.ele })
      .from(tourPeaks)
      .where(inArray(tourPeaks.tourId, ids)),
  ]);
  return rows.map((r) => ({
    ...r,
    difficulties: diffs.filter((d) => d.tourId === r.id).map((d) => ({ scale: d.scale, grade: d.grade })),
    peaks: peaks.filter((p) => p.tourId === r.id).map((p) => ({ name: p.name, ele: p.ele })),
  }));
}

/** Gipfel eigener Ideen (Status `idea`): fuer den Hinweis "Idee vorhanden" im Gipfelbuch. */
export async function listOwnIdeaPeaks(userId: string): Promise<{ tourId: string; osmId: number | null; name: string }[]> {
  return db
    .select({ tourId: tours.id, osmId: tourPeaks.osmId, name: tourPeaks.name })
    .from(tourPeaks)
    .innerJoin(tours, eq(tours.id, tourPeaks.tourId))
    .where(and(eq(tours.ownerId, userId), eq(tours.status, "idea")));
}

/** Gipfelzeilen aller eigenen gemachten, nicht abgebrochenen Touren (Eingabe fuer `groupPeakBook`). */
export async function listOwnPeakBookRows(userId: string): Promise<PeakBookRow[]> {
  return db
    .select({
      tourId: tours.id,
      tourTitle: tours.title,
      date: tours.date,
      osmId: tourPeaks.osmId,
      name: tourPeaks.name,
      ele: tourPeaks.ele,
      routeText: tourPeaks.routeText,
      role: tourPeaks.role,
    })
    .from(tourPeaks)
    .innerJoin(tours, eq(tours.id, tourPeaks.tourId))
    .where(and(ownDone(userId), eq(tours.aborted, false)))
    .orderBy(asc(tourPeaks.sortOrder));
}
