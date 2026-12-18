/**
 * Integrationstests der Einkehr-/Uebernachtungsvorschlaege aus dem Track: Nacht aus Tourende + Folgetourstart,
 * Idempotenz beim Uebernehmen, Ausblenden, Trennung der Nutzer, Einkehr aus dem Original-GPX mit Zeitstempeln.
 * Laufen nur mit TEST_DATABASE_URL.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { gzipSync, strToU8 } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Huetten-Aufenthalte aus dem Track (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    huts: typeof import("@/lib/db/repos/huts");
    stays: typeof import("@/lib/db/repos/hut-stays");
    th: typeof import("@/lib/db/repos/tour-huts");
    tours: typeof import("@/lib/db/repos/tours");
    storage: typeof import("@/lib/storage");
    orm: typeof import("drizzle-orm");
  };
  const u = { a: "", b: "" };
  let hutOvernight = "" as import("@/lib/types").HutRef;
  let hutStop = "" as import("@/lib/types").HutRef;

  const mkTour = async (owner: string, fields: Record<string, unknown>, id?: string) => {
    const t = await m.tours.saveTourWithRelations(
      owner,
      null,
      { fields: { title: "Tour", status: "done", type: "mountain_hike", ...fields }, difficulties: [], peaks: [] },
      id,
    );
    return t!.id;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_SECRET = "integration-secret-0123456789abcdef";
    process.env.STORAGE_DRIVER = "fs";
    process.env.STORAGE_FS_DIR = mkdtempSync(path.join(tmpdir(), "tb-stays-"));
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, tours, routes, jobs, huts_custom, hut_overrides, strava_inbox restart identity cascade");
    await client.end();
    m = {
      schema: await import("@/lib/db/schema"),
      db: await import("@/lib/db"),
      huts: await import("@/lib/db/repos/huts"),
      stays: await import("@/lib/db/repos/hut-stays"),
      th: await import("@/lib/db/repos/tour-huts"),
      tours: await import("@/lib/db/repos/tours"),
      storage: await import("@/lib/storage"),
      orm: await import("drizzle-orm"),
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
    const h1 = await m.huts.createCustomHut(u.a, { name: "Nachthuette", lat: 10, lon: 10, ele: 2000, type: "hut", mountainRange: null, website: null, notes: null });
    const h2 = await m.huts.createCustomHut(u.a, { name: "Mittagsalm", lat: 20, lon: 20, ele: 1500, type: "alm", mountainRange: null, website: null, notes: null });
    hutOvernight = `custom:${h1.id}` as typeof hutOvernight;
    hutStop = `custom:${h2.id}` as typeof hutStop;
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  it("Tourende und Folgetourstart an derselben Huette ergeben genau eine Uebernachtung", async () => {
    const a = await mkTour(u.a, { title: "Aufstieg", date: "2026-07-10", track: [[10.02, 10], [10.01, 10], [10.0005, 10]] });
    const b = await mkTour(u.a, { title: "Abstieg", date: "2026-07-11", track: [[10.0005, 10], [10.01, 10], [10.02, 10]] });
    const list = await m.stays.listStaySuggestions(u.a);
    const night = list.filter((s) => s.hutRef === hutOvernight);
    expect(night).toHaveLength(1);
    expect(night[0]).toMatchObject({ kind: "overnight", date: "2026-07-10", nights: 1, hutName: "Nachthuette", hutEle: null });
    expect(night[0]!.tours.map((t) => t.id).sort()).toEqual([a, b].sort());
    // Nutzer b sieht nichts
    expect(await m.stays.listStaySuggestions(u.b)).toEqual([]);
  });

  it("Uebernehmen ist idempotent, legt Besuch und Tourhuette an und blendet den Vorschlag aus", async () => {
    const [s] = (await m.stays.listStaySuggestions(u.a)).filter((x) => x.hutRef === hutOvernight);
    const pick = { key: s!.key, kind: s!.kind, date: null, nights: null };
    expect(await m.stays.acceptStaySuggestions(u.b, [pick])).toEqual({ ok: false, error: "not_available" });
    expect(await m.stays.acceptStaySuggestions(u.a, [])).toEqual({ ok: false, error: "nothing_selected" });
    expect(await m.stays.acceptStaySuggestions(u.a, [{ ...pick, key: "overnight|custom:x|2026-01-01" }])).toEqual({ ok: false, error: "invalid" });
    expect(await m.stays.acceptStaySuggestions(u.a, [pick])).toEqual({ ok: true, visits: 1 });
    const visits = (await m.huts.listOwnVisits(u.a)).filter((v) => v.hutRef === hutOvernight);
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ date: "2026-07-10", kind: "overnight", nights: 1, tourId: s!.tourId });
    const th = await m.db.db.select().from(m.schema.tourHuts).where(m.orm.eq(m.schema.tourHuts.tourId, s!.tourId));
    expect(th.map((x) => x.hutRef)).toEqual([hutOvernight]);
    // erneut (veraltete Seite): kein Vorschlag mehr, nichts doppelt
    expect((await m.stays.listStaySuggestions(u.a)).filter((x) => x.hutRef === hutOvernight)).toEqual([]);
    expect(await m.stays.acceptStaySuggestions(u.a, [pick])).toMatchObject({ ok: false });
    expect((await m.huts.listOwnVisits(u.a)).filter((v) => v.hutRef === hutOvernight)).toHaveLength(1);
  });

  it("Einkehr aus dem Original-GPX mit Zeitstempeln; Ausblenden entfernt den Vorschlag dauerhaft", async () => {
    const t0 = Date.UTC(2026, 6, 15, 8, 0, 0);
    const pts: { lat: number; lon: number; t: number }[] = [];
    let min = 0;
    const add = (d: number) => pts.push({ lat: 20 + d, lon: 20, t: t0 + min++ * 60_000 });
    for (let i = 0; i <= 20; i++) add(0.02 - (0.0197 * i) / 20); // Anstieg bis ~33 m
    for (let i = 0; i < 31; i++) add(0.0003); // 31 min Pause
    for (let i = 1; i <= 20; i++) add(0.0003 + (0.0197 * i) / 20);
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${pts
      .map((p) => `<trkpt lat="${p.lat}" lon="${p.lon}"><time>${new Date(p.t).toISOString()}</time></trkpt>`)
      .join("")}</trkseg></trk></gpx>`;
    const id = randomUUID();
    const key = m.storage.blobKey.gpx(id);
    await m.storage.getBlobStore().put(key, gzipSync(strToU8(gpx)), "application/gzip");
    await mkTour(
      u.a,
      { title: "Mit Pause", date: "2026-07-15", track: pts.filter((_, i) => i % 5 === 0).map((p) => [p.lon, p.lat]), gpxKey: key },
      id,
    );
    const [row] = await m.db.db.select().from(m.schema.tourTrackHuts).where(m.orm.eq(m.schema.tourTrackHuts.tourId, id));
    expect(row).toMatchObject({ hutRef: hutStop, atStart: false, atEnd: false });
    expect(row!.dwellS).toBeGreaterThanOrEqual(30 * 60);
    expect(row!.firstAt).toBeInstanceOf(Date);

    const [s] = (await m.stays.listStaySuggestions(u.a)).filter((x) => x.hutRef === hutStop);
    expect(s).toMatchObject({ kind: "stop", date: "2026-07-15", nights: 0, tourId: id });
    expect(await m.stays.dismissStaySuggestions(u.b, [s!.key])).toBe(0);
    expect(await m.stays.dismissStaySuggestions(u.a, [s!.key])).toBe(1);
    expect(await m.stays.dismissStaySuggestions(u.a, [s!.key])).toBe(0); // nichts mehr offen
    expect((await m.stays.listStaySuggestions(u.a)).filter((x) => x.hutRef === hutStop)).toEqual([]);
    expect(await m.db.db.select().from(m.schema.hutStayDismissals)).toHaveLength(1);
    // Neuberechnung (Nachlauf) bringt ihn nicht zurueck
    await m.th.refreshTrackHuts(u.a, id, [[20, 20.02], [20, 20]]);
    expect((await m.stays.listStaySuggestions(u.a)).filter((x) => x.hutRef === hutStop)).toEqual([]);
  });

  it("Abgelehnte Vorschlaege sind einsehbar und lassen sich wiederherstellen (nur eigene)", async () => {
    const [s] = (await m.stays.listDismissedStaySuggestions(u.a)).filter((x) => x.hutRef === hutStop);
    expect(s).toMatchObject({ kind: "stop", date: "2026-07-15", hutName: "Mittagsalm" });
    expect(await m.stays.listDismissedStaySuggestions(u.b)).toEqual([]);
    // fremder Nutzer aendert nichts
    expect(await m.stays.restoreStaySuggestions(u.b, [s!.key])).toBe(0);
    expect(await m.db.db.select().from(m.schema.hutStayDismissals)).toHaveLength(1);
    expect(await m.stays.restoreStaySuggestions(u.a, ["stop|custom:x|2026-01-01"])).toBe(0);
    // wiederherstellen: wieder offen, nicht mehr abgelehnt
    expect(await m.stays.restoreStaySuggestions(u.a, [s!.key])).toBe(1);
    expect((await m.stays.listDismissedStaySuggestions(u.a)).filter((x) => x.hutRef === hutStop)).toEqual([]);
    expect((await m.stays.listStaySuggestions(u.a)).filter((x) => x.hutRef === hutStop)).toHaveLength(1);
    expect(await m.db.db.select().from(m.schema.hutStayDismissals)).toHaveLength(0);
    expect(await m.stays.restoreStaySuggestions(u.a, [s!.key])).toBe(0); // nichts mehr abgelehnt
    // erneut ablehnen: umgekehrt
    expect(await m.stays.dismissStaySuggestions(u.a, [s!.key])).toBe(1);
    expect((await m.stays.listDismissedStaySuggestions(u.a)).filter((x) => x.hutRef === hutStop)).toHaveLength(1);
    expect((await m.stays.listStaySuggestions(u.a)).filter((x) => x.hutRef === hutStop)).toEqual([]);
  });

  it("ohne Zeitstempel (nur vereinfachter Track) gibt es keine Einkehr", async () => {
    const id = await mkTour(u.a, { title: "Ohne Zeit", date: "2026-08-01", track: [[20.02, 20], [20.0003, 20], [20.0003, 20.0001], [20.02, 20]] });
    const [row] = await m.db.db.select().from(m.schema.tourTrackHuts).where(m.orm.eq(m.schema.tourTrackHuts.tourId, id));
    expect(row?.dwellS ?? null).toBeNull();
    expect((await m.stays.listStaySuggestions(u.a)).filter((x) => x.tourId === id)).toEqual([]);
  });
  it("Huette nur 120 m vom Track-Ende: Uebernachtungsvorschlag ja, track-Modus nein", async () => {
    const h = await m.huts.createCustomHut(u.a, { name: "Fernhuette", lat: 40, lon: 40, ele: 1800, type: "hut", mountainRange: null, website: null, notes: null });
    const ref = `custom:${h.id}` as import("@/lib/types").HutRef;
    const dLat = 0.00108; // ~120 m
    const a = await mkTour(u.a, { title: "Weit hin", date: "2026-09-10", track: [[40, 40.02], [40, 40.01], [40, 40 + dLat]] });
    const b = await mkTour(u.a, { title: "Weit zurueck", date: "2026-09-11", track: [[40, 40 + dLat], [40, 40.01], [40, 40.02]] });
    const [row] = await m.db.db.select().from(m.schema.tourTrackHuts).where(m.orm.eq(m.schema.tourTrackHuts.tourId, a));
    expect(row).toMatchObject({ hutRef: ref, atEnd: true });
    expect(row!.distM).toBeGreaterThan(100);
    const night = (await m.stays.listStaySuggestions(u.a)).filter((s) => s.hutRef === ref);
    expect(night).toHaveLength(1);
    expect(night[0]).toMatchObject({ kind: "overnight", date: "2026-09-10" });
    expect(night[0]!.tours.map((t) => t.id).sort()).toEqual([a, b].sort());
    // track-Modus zeigt nur Huetten <= 100 m
    expect(await m.th.getHutSuggestions(u.a, a)).toBeNull();
    const open = await m.th.listToursWithOpenHuts(u.a);
    expect(open.filter((t) => t.id === a || t.id === b)).toEqual([]);
  });
  it("track-Modus belegt Art und Datum aus den gespeicherten Fakten vor (nichts uebernommen)", async () => {
    const h = await m.huts.createCustomHut(u.a, { name: "Endhuette", lat: 50, lon: 50, ele: 1700, type: "hut", mountainRange: null, website: null, notes: null });
    const ref = `custom:${h.id}` as import("@/lib/types").HutRef;
    const end = await mkTour(u.a, { title: "Ende", date: "2026-10-10", endDate: "2026-10-11", track: [[50, 50.02], [50, 50.01], [50, 50.0005]] });
    const s = await m.th.getHutSuggestions(u.a, end);
    expect(s?.mode).toBe("track");
    expect(s?.items.find((i) => i.ref === ref)).toMatchObject({ defaultKind: "overnight", defaultDate: "2026-10-11", hint: "Tour endet an der Hütte." });
    expect(await m.db.db.select().from(m.schema.tourHuts).where(m.orm.eq(m.schema.tourHuts.tourId, end))).toHaveLength(0);
    const start = await mkTour(u.a, { title: "Start", date: "2026-10-20", track: [[50, 50.0005], [50, 50.01], [50, 50.02]] });
    const s2 = await m.th.getHutSuggestions(u.a, start);
    expect(s2?.items.find((i) => i.ref === ref)).toMatchObject({ defaultKind: "overnight", defaultDate: "2026-10-19" });
  });
});
