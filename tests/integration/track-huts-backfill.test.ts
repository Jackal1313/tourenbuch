/**
 * Integrationstests: refreshTrackHuts strict (Blob-Lesefehler wirft, Zeilen bleiben) bzw. Fallback ohne strict,
 * und der Job `track-huts-backfill` (Paginierung, Fehlertour zaehlt, Folgejob wird eingereiht).
 * Laufen nur mit TEST_DATABASE_URL.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { strToU8 } from "fflate";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Huetten-am-Track-Nachlauf (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    huts: typeof import("@/lib/db/repos/huts");
    th: typeof import("@/lib/db/repos/tour-huts");
    tours: typeof import("@/lib/db/repos/tours");
    storage: typeof import("@/lib/storage");
    job: typeof import("@/lib/jobs/handlers/track-huts");
    registry: typeof import("@/lib/jobs/registry");
    orm: typeof import("drizzle-orm");
  };
  let owner = "";
  const TRACK: [number, number][] = [[10.02, 10], [10.01, 10], [10.0005, 10]]; // endet an der Huette

  const mkTour = async (fields: Record<string, unknown>, id?: string) => {
    const t = await m.tours.saveTourWithRelations(
      owner,
      null,
      { fields: { title: "Tour", status: "done", type: "mountain_hike", track: TRACK, ...fields }, difficulties: [], peaks: [] },
      id,
    );
    return t!.id;
  };
  const rowsOf = (id: string) => m.db.db.select().from(m.schema.tourTrackHuts).where(m.orm.eq(m.schema.tourTrackHuts.tourId, id));
  const stampOf = async (id: string) =>
    (await m.db.db.select({ at: m.schema.tours.trackHutsAt }).from(m.schema.tours).where(m.orm.eq(m.schema.tours.id, id)))[0]!.at;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_SECRET = "integration-secret-0123456789abcdef";
    process.env.STORAGE_DRIVER = "fs";
    process.env.STORAGE_FS_DIR = mkdtempSync(path.join(tmpdir(), "tb-backfill-"));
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
      th: await import("@/lib/db/repos/tour-huts"),
      tours: await import("@/lib/db/repos/tours"),
      storage: await import("@/lib/storage"),
      job: await import("@/lib/jobs/handlers/track-huts"),
      registry: await import("@/lib/jobs/registry"),
      orm: await import("drizzle-orm"),
    };
    const [u] = await m.db.db.insert(m.schema.users).values({ email: "a@test.local", displayName: "Anna" }).returning();
    owner = u!.id;
    await m.huts.createCustomHut(owner, { name: "Nachthuette", lat: 10, lon: 10, ele: 2000, type: "hut", mountainRange: null, website: null, notes: null });
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  async function tourWithBrokenGpx() {
    const id = randomUUID();
    const key = m.storage.blobKey.gpx(id);
    await m.storage.getBlobStore().put(key, strToU8("kein gzip"), "application/gzip");
    return mkTour({ gpxKey: key }, id);
  }

  it("strict: Ladefehler wirft, Zeilen und Zeitstempel bleiben; ohne strict Fallback mit Warnung", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const id = await tourWithBrokenGpx(); // Speichern faellt auf den vereinfachten Track zurueck
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(id), expect.anything());
    const before = await rowsOf(id);
    expect(before).toHaveLength(1);
    const stamp = await stampOf(id);

    await expect(m.th.refreshTrackHuts(owner, id, TRACK, undefined, { strict: true })).rejects.toThrow();
    expect(await rowsOf(id)).toEqual(before);
    expect(await stampOf(id)).toEqual(stamp);

    // Blob-Lesefehler (z. B. S3/TLS) ebenso
    vi.spyOn(m.storage.getBlobStore(), "get").mockRejectedValue(new Error("EPROTO"));
    await expect(m.th.refreshTrackHuts(owner, id, TRACK, undefined, { strict: true })).rejects.toThrow("EPROTO");
    expect(await rowsOf(id)).toEqual(before);

    // ohne strict: Fallback, kein Wurf
    expect(await m.th.refreshTrackHuts(owner, id, TRACK)).toBe(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(id), "EPROTO");
  });

  it("strict: fehlender Blob oder fehlender gpxKey ist kein Fehler", async () => {
    const noKey = await mkTour({});
    expect(await m.th.refreshTrackHuts(owner, noKey, TRACK, undefined, { strict: true })).toBe(1);
    const id = randomUUID();
    const missing = await mkTour({ gpxKey: m.storage.blobKey.gpx(id) }, id);
    expect(await m.th.refreshTrackHuts(owner, missing, TRACK, undefined, { strict: true })).toBe(1);
  });

  it("Job: paginiert ueber mehrere Seiten, Fehlertour zaehlt, Folgejob wird eingereiht", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await m.db.db.delete(m.schema.tours);
    const broken = await tourWithBrokenGpx();
    for (let i = 0; i < 11; i++) await mkTour({ title: `T${i}` });
    await m.db.db.update(m.schema.tours).set({ trackHutsAt: null });
    await m.db.db.delete(m.schema.tourTrackHuts);
    await m.db.db.delete(m.schema.jobs);

    const handler = m.registry.getJobHandler("track-huts-backfill")!;
    expect(handler).toBeTypeOf("function");
    const ctx = { jobId: "x", attempt: 1, maxAttempts: 3 };
    const openJobs = () => m.db.db.select().from(m.schema.jobs).where(m.orm.eq(m.schema.jobs.type, "track-huts-backfill"));

    await handler({}, ctx);
    const queued = await openJobs();
    expect(queued).toHaveLength(1);
    const next = queued[0]!.payload as { afterId?: string; totals: { processed: number } };
    expect(next.totals.processed).toBe(m.job.TRACK_HUTS_BACKFILL_PAGE_SIZE);
    expect(next.afterId).toBeTruthy();

    await handler(next as never, ctx); // letzte Seite: 2 Touren, kein Folgejob mehr
    expect(await openJobs()).toHaveLength(1);
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("12 Touren"));
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("1 Fehler"));
    expect(err).toHaveBeenCalledWith(expect.stringContaining(broken), expect.anything());

    // Fehlertour bleibt offen (Zeitstempel leer), alle anderen sind durch
    expect(await stampOf(broken)).toBeNull();
    const open = await m.db.db.select({ id: m.schema.tours.id }).from(m.schema.tours).where(m.orm.isNull(m.schema.tours.trackHutsAt));
    expect(open.map((r) => r.id)).toEqual([broken]);
  });

  it("Seite ohne all nimmt nur offene Touren, mit all alle", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onlyOpen = await m.job.processTrackHutsBackfillPage({});
    expect(onlyOpen).toMatchObject({ processed: 1, failed: 1, more: false });
    const all = await m.job.processTrackHutsBackfillPage({ all: true, limit: 5 });
    expect(all).toMatchObject({ processed: 5, failed: expect.any(Number), more: true });
  });
});
