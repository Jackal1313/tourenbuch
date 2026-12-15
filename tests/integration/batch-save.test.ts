/**
 * Integrationstest Sammel-Speichern: je Zeile eine Tour, Teil-Fehler brechen den Rest nicht ab,
 * Original-GPX wird abgelegt, Dublettenabfrage. Laeuft nur mit TEST_DATABASE_URL.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

const fixture = (name: string) => {
  const buf = readFileSync(`tests/fixtures/gpx/${name}`);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
};

describe.skipIf(!TEST_DB)("Sammel-Speichern (Integration)", () => {
  let m: {
    db: typeof import("@/lib/db");
    schema: typeof import("@/lib/db/schema");
    save: typeof import("@/lib/batch-save");
    storage: typeof import("@/lib/storage");
    orm: typeof import("drizzle-orm");
  };
  const ids = { a: "", b: "" };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_SECRET = "integration-secret-0123456789abcdef";
    process.env.STORAGE_DRIVER = "fs";
    process.env.STORAGE_FS_DIR = mkdtempSync(path.join(tmpdir(), "tb-batch-"));
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, tours, routes, jobs restart identity cascade");
    await client.end();

    m = {
      db: await import("@/lib/db"),
      schema: await import("@/lib/db/schema"),
      save: await import("@/lib/batch-save"),
      storage: await import("@/lib/storage"),
      orm: await import("drizzle-orm"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([{ email: "a@test.local" }, { email: "b@test.local" }])
      .returning();
    ids.a = rows[0]!.id;
    ids.b = rows[1]!.id;
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  const row = (title: string, over: Record<string, unknown> = {}) => ({ title, date: "2026-07-12", type: "mountain_hike", peaks: [], huts: [], ...over });

  it("legt je Zeile eine gemachte Tour an, mit Track, Original-GPX und Wetter-Job", async () => {
    const out = await m.save.saveBatchTours(ids.a, "done", [
      { fileName: "zugspitze-summit.gpx", data: fixture("zugspitze-summit.gpx"), row: row("Zugspitze", { peaks: [{ osmId: 1, name: "Zugspitze", ele: 2962 }] }) },
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("Alpine Kletterei", { date: "2026-05-12", type: "alpine" }) },
      { fileName: "no-metadata.gpx", data: fixture("no-metadata.gpx"), row: row("Ohne Metadaten", { date: "2026-06-01" }) },
    ]);
    expect(out.results.map((r) => r.ok)).toEqual([true, true, true]);
    expect(out.weatherQueued).toBe(true);
    const ok = out.results.filter((r) => r.ok);
    const { eq } = m.orm;
    const rows = await m.db.db.select().from(m.schema.tours).where(eq(m.schema.tours.ownerId, ids.a));
    expect(rows).toHaveLength(3);
    for (const t of rows) {
      expect(t).toMatchObject({ status: "done", source: "gpx", visibility: "private", aborted: false });
      expect(t.gpxKey).toBeTruthy();
      expect(t.track?.length).toBeGreaterThan(1);
      expect(t.distanceM).toBeGreaterThan(0);
      expect(await m.storage.getBlobStore().get(t.gpxKey!)).not.toBeNull();
    }
    const zug = rows.find((t) => t.title === "Zugspitze")!;
    expect(zug.date).toBe("2026-07-12");
    const peaks = await m.db.db.select().from(m.schema.tourPeaks).where(eq(m.schema.tourPeaks.tourId, zug.id));
    expect(peaks.map((p) => p.name)).toEqual(["Zugspitze"]);
    expect(ok.map((r) => r.title)).toEqual(["Zugspitze", "Alpine Kletterei", "Ohne Metadaten"]);
  });

  it("Teil-Fehler: kaputte Datei, fehlendes Datum und leerer Titel brechen den Rest nicht ab", async () => {
    const before = (await m.db.db.select().from(m.schema.tours)).length;
    const out = await m.save.saveBatchTours(ids.a, "done", [
      { fileName: "kaputt.gpx", data: new TextEncoder().encode("<gpx>nix</gpx>").buffer as ArrayBuffer, row: row("Kaputt") },
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("Ohne Datum", { date: null }) },
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("   ") },
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("Gut", { date: "2026-08-01" }) },
    ]);
    expect(out.results.map((r) => r.ok)).toEqual([false, false, false, true]);
    expect(out.results[0]).toMatchObject({ ok: false, error: expect.any(String) });
    expect(out.results[1]).toMatchObject({ ok: false, error: expect.stringContaining("Datum") });
    expect(out.results.map((r) => r.index)).toEqual([0, 1, 2, 3]);
    expect((await m.db.db.select().from(m.schema.tours)).length).toBe(before + 1);
  });

  it("Begleitung je Zeile: nur bei gemachten Touren, App-Nutzer und Namen; Besitzer und Unbekannte fallen weg", async () => {
    const { eq } = m.orm;
    const out = await m.save.saveBatchTours(ids.a, "done", [
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("Mit Begleitung", { date: "2026-09-01", companions: [{ userId: ids.b }, { name: "Karl" }, { userId: ids.a }, { userId: "gibt-es-nicht" }] }) },
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("Ohne Begleitung", { date: "2026-09-02" }) },
    ]);
    expect(out.results.map((r) => r.ok)).toEqual([true, true]);
    const [t1, t2] = out.results.map((r) => (r as { tourId: string }).tourId);
    const comp = async (tourId: string) =>
      (await m.db.db.select().from(m.schema.tourCompanions).where(eq(m.schema.tourCompanions.tourId, tourId))).map((c) => c.userId ?? c.name).sort();
    expect(await comp(t1!)).toEqual([ids.b, "Karl"].sort());
    expect(await comp(t2!)).toEqual([]);

    const idea = await m.save.saveBatchTours(ids.a, "idea", [
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("Idee mit Begleitung", { date: null, companions: [{ name: "Karl" }] }) },
    ]);
    expect(await comp((idea.results[0] as { tourId: string }).tourId)).toEqual([]);
  });

  it("Idee ohne Datum: kein Wetter-Job, status idea", async () => {
    const out = await m.save.saveBatchTours(ids.a, "idea", [
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("Idee GPX", { date: null }) },
    ]);
    expect(out.results[0]).toMatchObject({ ok: true });
    expect(out.weatherQueued).toBe(false);
    const { eq } = m.orm;
    const [t] = await m.db.db.select().from(m.schema.tours).where(eq(m.schema.tours.id, (out.results[0] as { tourId: string }).tourId));
    expect(t).toMatchObject({ status: "idea", date: null, source: "gpx" });
  });

  it("unbekannte Huette: Zeile scheitert, ohne Tour", async () => {
    const before = (await m.db.db.select().from(m.schema.tours)).length;
    const out = await m.save.saveBatchTours(ids.a, "done", [
      { fileName: "alpine-climb.gpx", data: fixture("alpine-climb.gpx"), row: row("Mit Huette", { huts: [{ ref: "osm:n99999999999" }] }) },
    ]);
    expect(out.results[0]).toMatchObject({ ok: false });
    expect((await m.db.db.select().from(m.schema.tours)).length).toBe(before);
  });

  it("findOwnDuplicates: gleiches Datum + Distanz +-5 %, nur eigene Touren", async () => {
    const { eq, and } = m.orm;
    const [t] = await m.db.db
      .select()
      .from(m.schema.tours)
      .where(and(eq(m.schema.tours.ownerId, ids.a), eq(m.schema.tours.title, "Zugspitze")));
    const d = t!.distanceM!;
    const res = await m.save.findOwnDuplicates(ids.a, [
      { key: "gleich", date: "2026-07-12", distanceM: Math.round(d * 1.03) },
      { key: "zu-weit", date: "2026-07-12", distanceM: Math.round(d * 1.2) },
      { key: "anderer-tag", date: "2026-07-13", distanceM: d },
    ]);
    expect(Object.keys(res)).toEqual(["gleich"]);
    expect(res.gleich![0]).toMatchObject({ id: t!.id, title: "Zugspitze" });
    // andere Nutzerin sieht fremde Touren nicht
    expect(await m.save.findOwnDuplicates(ids.b, [{ key: "gleich", date: "2026-07-12", distanceM: d }])).toEqual({});
  });
});
