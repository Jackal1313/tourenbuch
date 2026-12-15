/**
 * Oeffentlicher Lesepfad fuer geheime Freigabe-Links (`/s/<token>`). Getrennt von allen
 * Session-Rechten: jede Funktion bekommt einen bereits aufgeloesten Link (`resolveLink`) und liefert
 * ausschliesslich ausdruecklich ausgewaehlte Felder (Whitelist, kein `select()` auf ganze Zeilen).
 *
 * NIE ausgeben: E-Mail-Adressen (Besitzer, Begleitung), Nutzer-IDs, Huettenbesuche, Packliste,
 * Strava-/Quell-IDs, Quell-URL, Blob-Schluessel. Notizen, Fotos, Begleitung und GPX nur laut
 * Link-Optionen. Tour-Datum nur bei gemachten Touren.
 *
 * Geltungsbereich eines Links ("Scope"): Tour-Link = genau diese Tour (des Link-Erstellers);
 * Listen-Link = Touren, die in dieser Liste stehen UND dem Listenbesitzer gehoeren.
 */
import "server-only";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { isShareLinkActive, type ResolvedShareLink, type ShareLinkOptions } from "../../share-links";
import type { DifficultyScale, LngLat, PeakRouteRole, ProfilePoint, TourStatus, TourType, HutStayKind } from "../../types";
import { getCatalogHut } from "../../huts";
import { db } from "../index";
import { tourCompanions, tourDifficulties, tourHuts, tourListItems, tourLists, tourPeaks, tourPhotos, tours, tourWeather, users } from "../schema";
import { resolveHutNames } from "./huts";
import { isUuid } from "./shares";
import { MAP_TRACK_MAX_POINTS, thinTrack, type MapTour } from "./tours";
import { publicUserNameSql } from "./users";

/** Bedingung "Tour gehoert zum Geltungsbereich des Links" (bezieht sich auf die Tabelle `tours`). */
function inScope(link: ResolvedShareLink): SQL {
  if (link.kind === "tour") {
    if (!link.tourId) return sql`false`;
    return and(eq(tours.id, link.tourId), eq(tours.ownerId, link.createdBy))!;
  }
  if (!link.listId) return sql`false`;
  return sql`exists (
    select 1 from ${tourListItems}
    join ${tourLists} on ${tourLists.id} = ${tourListItems.listId}
    where ${tourListItems.listId} = ${link.listId}
      and ${tourListItems.tourId} = ${tours.id}
      and ${tourLists.ownerId} = ${tours.ownerId}
      and ${tourLists.ownerId} = ${link.createdBy}
  )`;
}

export interface PublicPeak {
  name: string;
  ele: number | null;
  routes: { role: PeakRouteRole | null; text: string }[];
}

export interface PublicWeather {
  symbol: string | null;
  code: number | null;
  tempMin: number | null;
  tempMax: number | null;
  tempSummit: number | null;
  precipitationMm: number | null;
  snowfallCm: number | null;
  windMaxKmh: number | null;
  gustsKmh: number | null;
  cloudCoverPct: number | null;
  freezingLevelM: number | null;
  note: string | null;
}

export interface PublicTourView {
  id: string;
  title: string;
  type: TourType;
  status: TourStatus;
  aborted: boolean;
  /** Nur bei gemachten Touren. */
  date: string | null;
  endDate: string | null;
  ownerName: string;
  distanceM: number | null;
  ascentM: number | null;
  descentM: number | null;
  durationS: number | null;
  maxAltM: number | null;
  rating: number | null;
  track: LngLat[] | null;
  profile: ProfilePoint[] | null;
  peaks: PublicPeak[];
  difficulties: { scale: DifficultyScale; grade: string }[];
  huts: { name: string; kind: HutStayKind; ele: number | null }[];
  weather: PublicWeather | null;
  /** Nur mit `showNotes`. */
  notes: string | null;
  /** Nur mit `showPhotos`. */
  photos: { id: string; caption: string | null; width: number | null; height: number | null; hasThumb: boolean }[];
  /** Nur mit `showCompanions`: Namen, nie E-Mails. */
  companions: string[];
  /** GPX-Download erlaubt und Track vorhanden. */
  gpxAvailable: boolean;
}

/** Eine Tour im Geltungsbereich des Links; null = nicht im Geltungsbereich (=> 404). */
export async function getPublicTour(link: ResolvedShareLink, tourId: string, now: Date = new Date()): Promise<PublicTourView | null> {
  if (!isUuid(tourId) || !isShareLinkActive({ revokedAt: null, expiresAt: link.expiresAt }, now)) return null;
  const [row] = await db
    .select({
      id: tours.id,
      title: tours.title,
      type: tours.type,
      status: tours.status,
      aborted: tours.aborted,
      date: tours.date,
      endDate: tours.endDate,
      distanceM: tours.distanceM,
      ascentM: tours.ascentM,
      descentM: tours.descentM,
      durationS: tours.durationS,
      maxAltM: tours.maxAltM,
      rating: tours.rating,
      track: tours.track,
      profile: tours.profile,
      gpxKey: tours.gpxKey,
      notes: tours.notes,
      ownerName: publicUserNameSql,
    })
    .from(tours)
    .innerJoin(users, eq(users.id, tours.ownerId))
    .where(and(eq(tours.id, tourId), inScope(link)))
    .limit(1);
  if (!row) return null;
  const o: ShareLinkOptions = link.options;
  const done = row.status === "done";

  const [peakRows, diffRows, hutRows, weatherRow, photoRows, companionRows] = await Promise.all([
    db
      .select({ name: tourPeaks.name, ele: tourPeaks.ele, routeText: tourPeaks.routeText, role: tourPeaks.role, sortOrder: tourPeaks.sortOrder })
      .from(tourPeaks)
      .where(eq(tourPeaks.tourId, row.id))
      .orderBy(asc(tourPeaks.sortOrder), asc(tourPeaks.role)),
    db
      .select({ scale: tourDifficulties.scale, grade: tourDifficulties.grade })
      .from(tourDifficulties)
      .where(eq(tourDifficulties.tourId, row.id))
      .orderBy(asc(tourDifficulties.sortOrder)),
    db
      .select({ hutRef: tourHuts.hutRef, kind: tourHuts.kind })
      .from(tourHuts)
      .where(eq(tourHuts.tourId, row.id))
      .orderBy(asc(tourHuts.sortOrder)),
    done ? db.select().from(tourWeather).where(eq(tourWeather.tourId, row.id)).limit(1) : Promise.resolve([]),
    o.showPhotos
      ? db
          .select({ id: tourPhotos.id, caption: tourPhotos.caption, width: tourPhotos.width, height: tourPhotos.height, thumbKey: tourPhotos.thumbKey })
          .from(tourPhotos)
          .where(eq(tourPhotos.tourId, row.id))
          .orderBy(asc(tourPhotos.sortOrder), asc(tourPhotos.createdAt))
      : Promise.resolve([]),
    o.showCompanions
      ? db
          .select({
            name: sql<string>`coalesce(${tourCompanions.name}, ${publicUserNameSql})`,
          })
          .from(tourCompanions)
          .leftJoin(users, eq(users.id, tourCompanions.userId))
          .where(eq(tourCompanions.tourId, row.id))
          .orderBy(sql`${tourCompanions.userId} is null`, asc(tourCompanions.createdAt), asc(tourCompanions.id))
      : Promise.resolve([]),
  ]);

  // Gipfel mit gleicher sortOrder zusammenfassen
  const peakMap = new Map<number, PublicPeak>();
  for (const p of peakRows) {
    const cur = peakMap.get(p.sortOrder) ?? { name: p.name, ele: p.ele, routes: [] };
    if (p.routeText) cur.routes.push({ role: p.role, text: p.routeText });
    peakMap.set(p.sortOrder, cur);
  }

  const hutNames = hutRows.length ? await resolveHutNames(link.createdBy, hutRows.map((h) => h.hutRef)) : new Map<string, string>();
  const w = weatherRow[0];
  const track = row.track && row.track.length >= 2 ? row.track : null;

  return {
    id: row.id,
    title: row.title,
    type: row.type,
    status: row.status,
    aborted: row.aborted,
    date: done ? row.date : null,
    endDate: done ? row.endDate : null,
    ownerName: row.ownerName,
    distanceM: row.distanceM,
    ascentM: row.ascentM,
    descentM: row.descentM,
    durationS: row.durationS,
    maxAltM: row.maxAltM,
    rating: row.rating,
    track,
    profile: row.profile?.points ?? null,
    peaks: [...peakMap.values()],
    difficulties: diffRows,
    huts: hutRows.map((h) => ({ name: hutNames.get(h.hutRef) ?? "Hütte", kind: h.kind, ele: getCatalogHut(h.hutRef)?.ele ?? null })),
    weather: w
      ? {
          symbol: w.symbol,
          code: w.weatherCode,
          tempMin: w.tempMin,
          tempMax: w.tempMax,
          tempSummit: w.tempSummitTime,
          precipitationMm: w.precipitationMm,
          snowfallCm: w.snowfallCm,
          windMaxKmh: w.windMaxKmh,
          gustsKmh: w.gustsKmh,
          cloudCoverPct: w.cloudCoverPct,
          freezingLevelM: w.freezingLevelM,
          note: o.showNotes ? w.note : null,
        }
      : null,
    notes: o.showNotes ? row.notes : null,
    photos: photoRows.map((p) => ({ id: p.id, caption: p.caption, width: p.width, height: p.height, hasThumb: p.thumbKey != null })),
    companions: companionRows.map((c) => c.name),
    gpxAvailable: o.allowGpx && (Boolean(row.gpxKey) || track != null),
  };
}

export interface PublicListTour {
  id: string;
  title: string;
  type: TourType;
  status: TourStatus;
  aborted: boolean;
  /** Nur bei gemachten Touren. */
  date: string | null;
  distanceM: number | null;
  ascentM: number | null;
  durationS: number | null;
  peaks: { name: string; ele: number | null }[];
  difficulties: { scale: DifficultyScale; grade: string }[];
}

export interface PublicListView {
  name: string;
  description: string | null;
  ownerName: string;
  tours: PublicListTour[];
  mapTours: MapTour[];
}

/** Liste eines Listen-Links samt Touren des Listenbesitzers; null bei Tour-Links oder fehlender Liste. */
export async function getPublicList(link: ResolvedShareLink, now: Date = new Date()): Promise<PublicListView | null> {
  if (link.kind !== "list" || !link.listId || !isShareLinkActive({ revokedAt: null, expiresAt: link.expiresAt }, now)) return null;
  const [list] = await db
    .select({ name: tourLists.name, description: tourLists.description, ownerName: publicUserNameSql })
    .from(tourLists)
    .innerJoin(users, eq(users.id, tourLists.ownerId))
    .where(and(eq(tourLists.id, link.listId), eq(tourLists.ownerId, link.createdBy)))
    .limit(1);
  if (!list) return null;

  const rows = await db
    .select({
      id: tours.id,
      title: tours.title,
      type: tours.type,
      status: tours.status,
      aborted: tours.aborted,
      date: tours.date,
      distanceM: tours.distanceM,
      ascentM: tours.ascentM,
      durationS: tours.durationS,
      track: tours.track,
      startPoint: tours.startPoint,
    })
    .from(tourListItems)
    .innerJoin(tours, eq(tours.id, tourListItems.tourId))
    .where(and(eq(tourListItems.listId, link.listId), eq(tours.ownerId, link.createdBy)))
    .orderBy(asc(tourListItems.sortOrder), asc(tourListItems.addedAt));
  const ids = rows.map((r) => r.id);
  const [peakRows, diffRows] = ids.length
    ? await Promise.all([
        db
          .select({ tourId: tourPeaks.tourId, name: tourPeaks.name, ele: tourPeaks.ele })
          .from(tourPeaks)
          .where(inArray(tourPeaks.tourId, ids))
          .orderBy(asc(tourPeaks.sortOrder)),
        db
          .select({ tourId: tourDifficulties.tourId, scale: tourDifficulties.scale, grade: tourDifficulties.grade })
          .from(tourDifficulties)
          .where(inArray(tourDifficulties.tourId, ids))
          .orderBy(asc(tourDifficulties.sortOrder)),
      ])
    : [[], []];

  const peaksBy = new Map<string, { name: string; ele: number | null }[]>();
  for (const p of peakRows) {
    const l = peaksBy.get(p.tourId) ?? [];
    if (!l.some((x) => x.name === p.name)) l.push({ name: p.name, ele: p.ele });
    peaksBy.set(p.tourId, l);
  }
  const diffBy = new Map<string, { scale: DifficultyScale; grade: string }[]>();
  for (const d of diffRows) diffBy.set(d.tourId, [...(diffBy.get(d.tourId) ?? []), { scale: d.scale, grade: d.grade }]);

  return {
    name: list.name,
    description: list.description,
    ownerName: list.ownerName,
    tours: rows.map((r) => ({
      id: r.id,
      title: r.title,
      type: r.type,
      status: r.status,
      aborted: r.aborted,
      date: r.status === "done" ? r.date : null,
      distanceM: r.distanceM,
      ascentM: r.ascentM,
      durationS: r.durationS,
      peaks: peaksBy.get(r.id) ?? [],
      difficulties: diffBy.get(r.id) ?? [],
    })),
    mapTours: rows.map((r) => {
      const track = r.track && r.track.length >= 2 ? thinTrack(r.track, MAP_TRACK_MAX_POINTS) : [];
      return {
        id: r.id,
        title: r.title,
        status: r.status,
        aborted: r.aborted,
        date: r.status === "done" ? r.date : null,
        type: r.type,
        ownerName: list.ownerName,
        isOwner: false,
        track,
        start: r.startPoint ?? track[0] ?? null,
      };
    }),
  };
}

/** Foto im Geltungsbereich des Links (nur mit `showPhotos`); liefert nur die Blob-Schluessel. */
export async function getPublicPhoto(link: ResolvedShareLink, photoId: string, now: Date = new Date()): Promise<{ blobKey: string; thumbKey: string | null } | null> {
  if (!link.options.showPhotos || !isUuid(photoId) || !isShareLinkActive({ revokedAt: null, expiresAt: link.expiresAt }, now)) return null;
  const [row] = await db
    .select({ blobKey: tourPhotos.blobKey, thumbKey: tourPhotos.thumbKey })
    .from(tourPhotos)
    .innerJoin(tours, eq(tours.id, tourPhotos.tourId))
    .where(and(eq(tourPhotos.id, photoId), inScope(link)))
    .limit(1);
  return row ?? null;
}

/** Tour fuer den GPX-Download (nur mit `allowGpx`). */
export async function getPublicGpxTour(
  link: ResolvedShareLink,
  tourId: string,
  now: Date = new Date(),
): Promise<{ title: string; gpxKey: string | null; track: LngLat[] | null } | null> {
  if (!link.options.allowGpx || !isUuid(tourId) || !isShareLinkActive({ revokedAt: null, expiresAt: link.expiresAt }, now)) return null;
  const [row] = await db
    .select({ title: tours.title, gpxKey: tours.gpxKey, track: tours.track })
    .from(tours)
    .where(and(eq(tours.id, tourId), inScope(link)))
    .limit(1);
  return row ?? null;
}
