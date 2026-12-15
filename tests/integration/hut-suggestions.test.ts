/**
 * Integrationstests Huettenvorschlaege auf der Tourdetailseite: nur Besitzer, nur ohne tour_huts,
 * Ablehnung bleibt, Uebernahme legt tour_huts/Besuche korrekt an, Besuchsbestaetigung nach "gemacht".
 * Laufen nur mit TEST_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Huettenvorschlaege (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    huts: typeof import("@/lib/db/repos/huts");
    th: typeof import("@/lib/db/repos/tour-huts");
    tours: typeof import("@/lib/db/repos/tours");
    strava: typeof import("@/lib/db/repos/strava");
  };
  const u = { a: "", b: "" };
  let hut1 = "" as import("@/lib/types").HutRef;
  let hut2 = "" as import("@/lib/types").HutRef;
  const TRACK: import("@/lib/types").LngLat[] = [
    [10, 10],
    [10.0006, 10],
    [10.0012, 10],
  ];

  const mkTour = async (owner: string, fields: Record<string, unknown> = {}, huts?: import("@/lib/db/repos/tour-huts").TourHutWrite[]) => {
    const t = await m.tours.saveTourWithRelations(owner, null, {
      fields: { title: "Tour", status: "done", date: "2026-07-10", type: "mountain_hike", track: TRACK, ...fields },
      difficulties: [],
      peaks: [],
      huts,
    });
    return t!.id;
  };
  const tourHutRows = (tourId: string) => m.db.db.select().from(m.schema.tourHuts).where(eqId(m.schema.tourHuts.tourId, tourId));
  const visitRows = (tourId: string) => m.db.db.select().from(m.schema.hutVisits).where(eqId(m.schema.hutVisits.tourId, tourId));
  let eqId: (col: unknown, v: string) => import("drizzle-orm").SQL;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, groups, tours, routes, jobs, huts_custom, hut_overrides, strava_inbox restart identity cascade");
    await client.end();
    const orm = await import("drizzle-orm");
    eqId = (col, v) => orm.eq(col as never, v);
    m = {
      schema: await import("@/lib/db/schema"),
      db: await import("@/lib/db"),
      huts: await import("@/lib/db/repos/huts"),
      th: await import("@/lib/db/repos/tour-huts"),
      tours: await import("@/lib/db/repos/tours"),
      strava: await import("@/lib/db/repos/strava"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([
        { email: "a@test.local", displayName: "Anna" },
        { email: "b@test.local", displayName: "Ben" },
      ])
      .returning();
    u.a = rows[0]!.id;
    u.b = rows[1]!.id;
    const c1 = await m.huts.createCustomHut(u.a, { name: "Testalm Eins", lat: 10, lon: 10.0003, ele: 1500, type: "alm", mountainRange: null, website: null, notes: null });
    const c2 = await m.huts.createCustomHut(u.a, { name: "Testalm Zwei", lat: 10.002, lon: 10.001, ele: 1600, type: "hut", mountainRange: null, website: null, notes: null });
    hut1 = `custom:${c1.id}` as typeof hut1;
    hut2 = `custom:${c2.id}` as typeof hut2;
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  it("Vorschlag nur fuer den Besitzer, nur mit Track, sortiert am Track", async () => {
    const id = await mkTour(u.a);
    const s = await m.th.getHutSuggestions(u.a, id);
    expect(s?.mode).toBe("track");
    expect(s?.tourDate).toBe("2026-07-10");
    expect(s?.items.map((i) => i.ref)).toContain(hut1);
    expect(s?.items.map((i) => i.ref)).not.toContain(hut2); // ~220 m abseits
    expect(await m.th.getHutSuggestions(u.b, id)).toBeNull();
    const noTrack = await mkTour(u.a, { track: null });
    expect(await m.th.getHutSuggestions(u.a, noTrack)).toBeNull();
  });

  it("Fremde koennen nichts uebernehmen oder ablehnen", async () => {
    const id = await mkTour(u.a);
    expect(await m.th.acceptTrackHutSuggestions(u.b, id, [{ ref: hut1, kind: "stop", date: null }])).toEqual({ ok: false, error: "not_found" });
    expect(await m.th.dismissHutSuggestions(u.b, id)).toBe(false);
    expect(await tourHutRows(id)).toHaveLength(0);
    expect((await m.th.getHutSuggestions(u.a, id))?.mode).toBe("track");
  });

  it("Uebernahme: tour_huts + Besuch bei gemachter Tour, nur vorgeschlagene Huetten", async () => {
    const id = await mkTour(u.a);
    expect(await m.th.acceptTrackHutSuggestions(u.a, id, [])).toEqual({ ok: false, error: "nothing_selected" });
    expect(await m.th.acceptTrackHutSuggestions(u.a, id, [{ ref: "hutres:99999999", kind: "stop", date: null }])).toEqual({ ok: false, error: "invalid" });
    const res = await m.th.acceptTrackHutSuggestions(u.a, id, [{ ref: hut1, kind: "overnight", date: "2026-07-11" }]);
    expect(res).toEqual({ ok: true, huts: 1, visits: 1 });
    expect(await tourHutRows(id)).toMatchObject([{ hutRef: hut1, kind: "overnight" }]);
    expect(await visitRows(id)).toMatchObject([{ userId: u.a, hutRef: hut1, kind: "overnight", nights: 1, date: "2026-07-11", season: "summer" }]);
    // danach keine Vorschlaege mehr, zweite Uebernahme nicht moeglich
    expect(await m.th.getHutSuggestions(u.a, id)).toBeNull();
    expect(await m.th.acceptTrackHutSuggestions(u.a, id, [{ ref: hut1, kind: "stop", date: null }])).toEqual({ ok: false, error: "not_available" });
  });

  it("Standarddatum = Tourdatum, Einkehr = 0 Naechte", async () => {
    const id = await mkTour(u.a);
    await m.th.acceptTrackHutSuggestions(u.a, id, [{ ref: hut1, kind: "stop", date: "kaputt" }]);
    expect(await visitRows(id)).toMatchObject([{ kind: "stop", nights: 0, date: "2026-07-10" }]);
  });

  it("geplante Tour: tour_huts, aber keine Besuche; nach 'gemacht' Besuchsbestaetigung per Klick", async () => {
    const id = await mkTour(u.a, { status: "planned", date: "2026-07-01" });
    const res = await m.th.acceptTrackHutSuggestions(u.a, id, [{ ref: hut1, kind: "overnight", date: null }]);
    expect(res).toEqual({ ok: true, huts: 1, visits: 0 });
    expect(await visitRows(id)).toHaveLength(0);
    expect(await m.th.getHutSuggestions(u.a, id)).toBeNull(); // geplant: noch nichts zu bestaetigen
    expect(await m.th.confirmTourHutVisits(u.a, id, [{ ref: hut1, date: null }])).toEqual({ ok: false, error: "not_available" });

    expect(await m.tours.markTourDone(u.a, id, { date: "2026-07-02" })).not.toBeNull();
    expect(await visitRows(id)).toHaveLength(0); // markTourDone legt nie still Besuche an
    const s = await m.th.getHutSuggestions(u.a, id);
    expect(s).toMatchObject({ mode: "confirm", tourDate: "2026-07-02", items: [{ ref: hut1, kind: "overnight" }] });
    expect(await m.th.getHutSuggestions(u.b, id)).toBeNull();
    expect(await m.th.confirmTourHutVisits(u.b, id, [{ ref: hut1, date: null }])).toEqual({ ok: false, error: "not_found" });
    expect(await m.th.confirmTourHutVisits(u.a, id, [{ ref: hut2, date: null }])).toEqual({ ok: false, error: "invalid" });

    expect(await m.th.confirmTourHutVisits(u.a, id, [{ ref: hut1, date: null }])).toEqual({ ok: true, huts: 0, visits: 1 });
    expect(await visitRows(id)).toMatchObject([{ hutRef: hut1, kind: "overnight", nights: 1, date: "2026-07-02" }]);
    expect(await m.th.getHutSuggestions(u.a, id)).toBeNull();
    // keine Doppelbesuche
    expect(await m.th.confirmTourHutVisits(u.a, id, [{ ref: hut1, date: null }])).toEqual({ ok: false, error: "not_available" });
  });

  it("Ablehnung ('Keine davon') bleibt dauerhaft", async () => {
    const id = await mkTour(u.a);
    expect(await m.th.dismissHutSuggestions(u.a, id)).toBe(true);
    expect(await m.th.getHutSuggestions(u.a, id)).toBeNull();
    expect(await m.th.acceptTrackHutSuggestions(u.a, id, [{ ref: hut1, kind: "stop", date: null }])).toEqual({ ok: false, error: "not_available" });
    expect(await tourHutRows(id)).toHaveLength(0);
  });

  it("Tour mit vorhandenen tour_huts bekommt keine Track-Vorschlaege", async () => {
    const id = await mkTour(u.a, {}, [{ hutRef: hut2, kind: "stop", date: null, nights: 0, createVisit: false }]);
    const s = await m.th.getHutSuggestions(u.a, id);
    expect(s?.mode).toBe("confirm"); // nur Besuchsbestaetigung, keine Track-Liste
    expect(s?.items.map((i) => i.ref)).toEqual([hut2]);
  });

  it("Strava-Hinweis: nur eigene Inbox-Zeile der Tour", async () => {
    const id = await mkTour(u.a);
    await m.db.db.insert(m.schema.stravaInbox).values({
      userId: u.a,
      activityId: 4242,
      name: "Lauf",
      type: "Hike",
      startDate: new Date("2026-07-10T06:00:00Z"),
      state: "imported",
      tourId: id,
      remoteDeletedAt: new Date("2026-07-12T06:00:00Z"),
    });
    expect((await m.strava.getInboxForTour(u.a, id))?.remoteDeletedAt).toBeInstanceOf(Date);
    expect(await m.strava.getInboxForTour(u.b, id)).toBeNull();
  });
});
