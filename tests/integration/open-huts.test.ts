/**
 * Integrationstests der Uebersicht "Huetten ohne Besuch": nur eigene, gemachte, nicht ausgeblendete Touren
 * mit Huetten ohne eigenen Besuch. Laufen nur mit TEST_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Huetten ohne Besuch, Uebersicht (Integration)", () => {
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
  let eqId: (col: unknown, v: string) => import("drizzle-orm").SQL;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, tours, routes, jobs, huts_custom, hut_overrides, strava_inbox restart identity cascade");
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

  const w = (ref: typeof hut1, kind: "stop" | "overnight" = "stop", createVisit = false) => ({ hutRef: ref, kind, date: null, nights: 0, createVisit });

  it("listet gemachte Touren mit Huetten ohne Besuch, nur fuer den Besitzer", async () => {
    const id = await mkTour(u.a, { title: "Offen" }, [w(hut1), w(hut2)]);
    const list = await m.th.listToursWithOpenHuts(u.a);
    const t = list.find((x) => x.id === id);
    expect(t?.title).toBe("Offen");
    expect(t?.huts.map((h) => h.ref)).toEqual([hut1, hut2]);
    expect((await m.th.listToursWithOpenHuts(u.b)).find((x) => x.id === id)).toBeUndefined();
  });

  it("nur Huetten ohne Besuch; mit allen Besuchen verschwindet die Tour", async () => {
    const id = await mkTour(u.a, { title: "Teilweise" }, [w(hut1, "stop", true), w(hut2)]);
    const t = (await m.th.listToursWithOpenHuts(u.a)).find((x) => x.id === id);
    expect(t?.huts.map((h) => h.ref)).toEqual([hut2]);
    await m.th.confirmTourHutVisits(u.a, id, [{ ref: hut2, date: null }]);
    expect((await m.th.listToursWithOpenHuts(u.a)).find((x) => x.id === id)).toBeUndefined();
  });

  it("Ideen, ausgeblendete Touren und Touren ohne Huetten fehlen", async () => {
    const idea = await mkTour(u.a, { status: "idea" }, [w(hut1)]);
    const hidden = await mkTour(u.a, {}, [w(hut1)]);
    await m.th.dismissHutSuggestions(u.a, hidden);
    const noTrack = await mkTour(u.a, { track: null });
    const ids = (await m.th.listToursWithOpenHuts(u.a)).map((x) => x.id);
    expect(ids).not.toContain(idea);
    expect(ids).not.toContain(hidden);
    expect(ids).not.toContain(noTrack);
  });

  it("Track-Huetten werden beim Speichern abgelegt und erscheinen als Modus track", async () => {
    const id = await mkTour(u.a, { title: "Nur Track" });
    const stored = await m.db.db.select().from(m.schema.tourTrackHuts).where(eqId(m.schema.tourTrackHuts.tourId, id));
    expect(stored.map((r) => r.hutRef)).toEqual([hut1]); // hut2 liegt ~220 m abseits
    const [row] = await m.db.db.select({ at: m.schema.tours.trackHutsAt }).from(m.schema.tours).where(eqId(m.schema.tours.id, id));
    expect(row?.at).not.toBeNull();
    const t = (await m.th.listToursWithOpenHuts(u.a)).find((x) => x.id === id);
    expect(t).toMatchObject({ mode: "track", title: "Nur Track", huts: [{ ref: hut1, name: "Testalm Eins" }] });
    expect((await m.th.listToursWithOpenHuts(u.b)).find((x) => x.id === id)).toBeUndefined();
    // Karte auf der Tourseite nutzt dieselben gespeicherten Huetten
    expect((await m.th.getHutSuggestions(u.a, id))?.items.map((i) => i.ref)).toEqual([hut1]);
  });

  it("Track-Fall faellt weg, sobald die Tour Huetten hat oder ausgeblendet wird; Track-Aenderung rechnet neu", async () => {
    const withHut = await mkTour(u.a, {}, [w(hut2)]);
    expect((await m.th.listToursWithOpenHuts(u.a)).find((x) => x.id === withHut)?.mode).toBe("confirm");
    const hidden = await mkTour(u.a);
    await m.th.dismissHutSuggestions(u.a, hidden);
    expect((await m.th.listToursWithOpenHuts(u.a)).map((x) => x.id)).not.toContain(hidden);

    const id = await mkTour(u.a);
    await m.tours.updateTour(u.a, id, { track: [[20, 20], [20.001, 20]] });
    expect(await m.db.db.select().from(m.schema.tourTrackHuts).where(eqId(m.schema.tourTrackHuts.tourId, id))).toHaveLength(0);
    expect((await m.th.listToursWithOpenHuts(u.a)).map((x) => x.id)).not.toContain(id);
  });

  it("refreshTrackHuts (Nachlauf) ersetzt vorhandene Zeilen und setzt den Zeitstempel", async () => {
    const id = await mkTour(u.a);
    await m.db.db.update(m.schema.tours).set({ trackHutsAt: null }).where(eqId(m.schema.tours.id, id));
    await m.db.db.delete(m.schema.tourTrackHuts).where(eqId(m.schema.tourTrackHuts.tourId, id));
    expect(await m.th.refreshTrackHuts(u.a, id, TRACK)).toBe(1);
    expect(await m.th.refreshTrackHuts(u.a, id, TRACK)).toBe(1); // idempotent
    expect(await m.db.db.select().from(m.schema.tourTrackHuts).where(eqId(m.schema.tourTrackHuts.tourId, id))).toHaveLength(1);
  });

  it("neueste Tour zuerst", async () => {
    const old = await mkTour(u.a, { date: "2020-01-01" }, [w(hut1)]);
    const recent = await mkTour(u.a, { date: "2030-01-01" }, [w(hut1)]);
    const ids = (await m.th.listToursWithOpenHuts(u.a)).map((x) => x.id);
    expect(ids.indexOf(recent)).toBeLessThan(ids.indexOf(old));
  });

  it("Tour loeschen: Besuche bleiben (Standard) oder werden auf Wunsch mitgeloescht, nur die eigenen", async () => {
    const keep = await mkTour(u.a, {}, [w(hut1, "stop", true)]);
    expect(await m.th.countOwnTourHutVisits(u.a, keep)).toBe(1);
    expect(await m.th.countOwnTourHutVisits(u.b, keep)).toBe(0);
    expect(await m.tours.deleteTour(u.a, keep)).toBe(true);
    const left = (await m.huts.listOwnVisits(u.a)).filter((v) => v.tourId === null && v.hutRef === hut1);
    expect(left.length).toBeGreaterThan(0);

    const before = (await m.huts.listOwnVisits(u.a)).length;
    const drop = await mkTour(u.a, {}, [w(hut1, "stop", true), w(hut2, "overnight", true)]);
    expect((await m.huts.listOwnVisits(u.a)).length).toBe(before + 2);
    expect(await m.tours.deleteTour(u.b, drop, { deleteHutVisits: true })).toBe(false); // Fremde: nichts passiert
    expect((await m.huts.listOwnVisits(u.a)).length).toBe(before + 2);
    expect(await m.tours.deleteTour(u.a, drop, { deleteHutVisits: true })).toBe(true);
    expect((await m.huts.listOwnVisits(u.a)).length).toBe(before);
  });
});
