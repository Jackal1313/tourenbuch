/**
 * Integrationstests Phase 6: Statistik/Gipfelbuch (nur eigene gemachte Touren), Tourfotos
 * (Lesen folgt der Tour, Schreiben nur Besitzer, Limit), GPX-ZIP-Export (nur sichtbare Touren).
 * Laufen nur mit TEST_DATABASE_URL.
 */
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Phase 6 (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    tours: typeof import("@/lib/db/repos/tours");
    stats: typeof import("@/lib/db/repos/stats");
    photos: typeof import("@/lib/db/repos/photos");
    peakBook: typeof import("@/lib/peak-book");
    statsLib: typeof import("@/lib/stats");
    zip: typeof import("@/lib/gpx-zip");
    limits: typeof import("@/lib/photos");
  };
  const u = { a: "", b: "", c: "" };
  const t: Record<string, string> = {};
  const track: [number, number][] = [
    [12.0, 47.0],
    [12.01, 47.01],
    [12.02, 47.02],
  ];

  const mk = (owner: string, key: string, fields: Record<string, unknown>, peaks: import("@/lib/db/repos/tours").PeakWrite[] = [], difficulties: { scale: import("@/lib/types").DifficultyScale; grade: string }[] = []) =>
    m.tours
      .saveTourWithRelations(owner, null, { fields: { title: key, status: "done", date: "2026-07-10", type: "mountain_hike", ...fields }, difficulties, peaks })
      .then((r) => {
        t[key] = r!.id;
      });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, tours, routes, jobs restart identity cascade");
    await client.end();
    m = {
      schema: await import("@/lib/db/schema"),
      db: await import("@/lib/db"),
      tours: await import("@/lib/db/repos/tours"),
      stats: await import("@/lib/db/repos/stats"),
      photos: await import("@/lib/db/repos/photos"),
      peakBook: await import("@/lib/peak-book"),
      statsLib: await import("@/lib/stats"),
      zip: await import("@/lib/gpx-zip"),
      limits: await import("@/lib/photos"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([
        { email: "a@test.local", displayName: "Anna" },
        { email: "b@test.local", displayName: "Ben" },
        { email: "c@test.local", displayName: "Cara" },
      ])
      .returning();
    u.a = rows[0]!.id;
    u.b = rows[1]!.id;
    u.c = rows[2]!.id;

    await mk(u.a, "Glockner 2024", { date: "2024-08-01", ascentM: 1500, distanceM: 14000, track }, [{ osmId: 1, name: "Großglockner", ele: 3798, up: { name: "Stüdlgrat" } }], [{ scale: "sac_alpine", grade: "ZS" }]);
    await mk(u.a, "Glockner 2025", { date: "2025-08-01", ascentM: 1400, track }, [{ osmId: 1, name: "Großglockner", ele: 3798, up: { name: "Normalweg" } }]);
    await mk(u.a, "Idee", { status: "idea", date: "2026-09-01", track }, [{ osmId: 1, name: "Großglockner", ele: 3798, up: { name: "Hofmannsweg" } }]);
    await mk(u.a, "Ohne Track", { date: "2026-01-01" });
    await mk(u.b, "Bens private Tour", { visibility: "private", track }, [{ osmId: 1, name: "Großglockner", ele: 3798 }]);
    await mk(u.b, "Bens offene Tour", { visibility: "all_users", date: "2026-02-02", track }, [{ name: "Fremder Gipfel", ele: 2000 }]);
    await mk(u.b, "Bens Umkehr", { aborted: true, date: "2026-03-03" }, [{ name: "Nicht erreicht", ele: 3000 }]);
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  describe("Statistik und Gipfelbuch", () => {
    it("zaehlen nur eigene gemachte Touren", async () => {
      const list = await m.stats.listOwnDoneToursForStats(u.a);
      expect(list.map((x) => x.title).sort()).toEqual(["Glockner 2024", "Glockner 2025", "Ohne Track"]);
      const s = m.statsLib.computeStats(list);
      expect(s.totals).toMatchObject({ count: 3, ascentM: 2900 });
      expect(s.highest).toMatchObject({ name: "Großglockner", ele: 3798 });
      expect(s.difficulty[0]).toMatchObject({ scale: "sac_alpine", total: 1 });
      // Ben sieht von Anna nichts
      expect((await m.stats.listOwnDoneToursForStats(u.c))).toEqual([]);
    });

    it("Gipfelbuch: Gruppierung ueber Touren, Ideen, abgebrochene und fremde Touren zaehlen nicht", async () => {
      const book = m.peakBook.groupPeakBook(await m.stats.listOwnPeakBookRows(u.a));
      expect(book).toHaveLength(1);
      expect(m.peakBook.formatPeakLine(book[0]!)).toBe("Großglockner (3798 m) – 2× bestiegen: Stüdlgrat, Normalweg");
      expect(book[0]).toMatchObject({ firstDate: "2024-08-01", lastDate: "2025-08-01" });
      const bens = m.peakBook.groupPeakBook(await m.stats.listOwnPeakBookRows(u.b));
      expect(bens.map((e) => e.name).sort()).toEqual(["Fremder Gipfel", "Großglockner"]);
    });
  });

  describe("Fotos", () => {
    const photo = (id: string) => ({ id, blobKey: `tours/x/photos/${id}.webp`, thumbKey: `tours/x/photos/${id}.thumb.webp`, width: 1600, height: 1200, caption: null });
    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

    it("nur der Besitzer legt Fotos an; Limit je Tour", async () => {
      const own = t["Glockner 2024"]!;
      expect(await m.photos.addTourPhoto(u.b, own, photo(uuid(1)))).toEqual({ ok: false, error: "not_found" });
      const first = await m.photos.addTourPhoto(u.a, own, photo(uuid(1)));
      expect(first.ok).toBe(true);
      for (let i = 2; i <= m.limits.MAX_PHOTOS_PER_TOUR; i++) expect((await m.photos.addTourPhoto(u.a, own, photo(uuid(i)))).ok).toBe(true);
      expect(await m.photos.addTourPhoto(u.a, own, photo(uuid(999)))).toEqual({ ok: false, error: "limit" });
      expect(await m.photos.countTourPhotos(own)).toBe(m.limits.MAX_PHOTOS_PER_TOUR);
    });

    it("lesen folgt der Tour-Sichtbarkeit; Blob-Schluessel gibt es nur ueber getPhotoForUser", async () => {
      const own = t["Glockner 2024"]!;
      expect((await m.photos.listTourPhotos(u.a, own)).length).toBe(m.limits.MAX_PHOTOS_PER_TOUR);
      expect(await m.photos.listTourPhotos(u.b, own)).toEqual([]);
      expect(await m.photos.getPhotoForUser(u.b, uuid(1))).toBeNull();
      expect((await m.photos.getPhotoForUser(u.a, uuid(1)))?.blobKey).toContain(uuid(1));
      expect((await m.photos.listTourPhotos(u.a, own))[0]).not.toHaveProperty("blobKey");

      // geteilte Tour: Cara (alle Nutzer) sieht Bens offene Tour samt Fotos, die private nicht
      const open = t["Bens offene Tour"]!;
      const priv = t["Bens private Tour"]!;
      await m.photos.addTourPhoto(u.b, open, photo(uuid(2001)));
      await m.photos.addTourPhoto(u.b, priv, photo(uuid(2002)));
      expect((await m.photos.listTourPhotos(u.c, open)).map((p) => p.id)).toEqual([uuid(2001)]);
      expect(await m.photos.getPhotoForUser(u.c, uuid(2001))).not.toBeNull();
      expect(await m.photos.getPhotoForUser(u.c, uuid(2002))).toBeNull();
      expect(await m.photos.listTourPhotos(u.c, priv)).toEqual([]);
    });

    it("Unterschrift und Loeschen nur durch den Besitzer; Loeschen liefert Blob-Schluessel", async () => {
      const open = t["Bens offene Tour"]!;
      expect(await m.photos.updatePhotoCaption(u.c, uuid(2001), "Fremd")).toBe(false);
      expect(await m.photos.updatePhotoCaption(u.b, uuid(2001), "Gipfelfoto")).toBe(true);
      expect((await m.photos.listTourPhotos(u.b, open))[0]!.caption).toBe("Gipfelfoto");
      expect(await m.photos.deleteTourPhoto(u.c, uuid(2001))).toBeNull();
      expect(await m.photos.deleteTourPhoto(u.b, uuid(2001))).toEqual({ blobKey: `tours/x/photos/${uuid(2001)}.webp`, thumbKey: `tours/x/photos/${uuid(2001)}.thumb.webp` });
      expect(await m.photos.listTourPhotos(u.b, open)).toEqual([]);
    });

    it("Blob-Schluessel einer Tour lassen sich vor dem Loeschen sammeln; Tour loeschen entfernt Zeilen", async () => {
      const own = t["Glockner 2024"]!;
      const keys = await m.photos.listPhotoBlobKeys(own);
      expect(keys).toHaveLength(m.limits.MAX_PHOTOS_PER_TOUR * 2);
      expect(await m.tours.deleteTour(u.a, own)).toBe(true);
      expect(await m.photos.countTourPhotos(own)).toBe(0);
    });
  });

  describe("GPX-ZIP-Export", () => {
    it("liefert nur sichtbare Touren mit Track/GPX; fremde private fehlen", async () => {
      const asC = await m.tours.listToursForGpxExport(u.c);
      expect(asC.map((x) => x.title)).toEqual(["Bens offene Tour"]);
      const asA = await m.tours.listToursForGpxExport(u.a);
      expect(asA.map((x) => x.title).sort()).toEqual(["Bens offene Tour", "Glockner 2025", "Idee"]);
      expect(asA.some((x) => x.title === "Ohne Track")).toBe(false);
      expect(asA.some((x) => x.title === "Bens private Tour")).toBe(false);
    });

    it("Filter wie beim CSV-Export (Person, Jahr) und ZIP-Dateinamen", async () => {
      const own = await m.tours.listToursForGpxExport(u.a, { tab: "done", year: 2025 });
      expect(own.map((x) => x.title)).toEqual(["Glockner 2025"]);
      const { names } = m.zip.buildGpxZip(own.map((x) => ({ date: x.date, title: x.title, gpx: "<gpx/>" })));
      expect(names).toEqual(["2025-08-01-Glockner-2025.gpx"]);
      const files = unzipSync(m.zip.buildGpxZip([{ date: "2025-08-01", title: "A", gpx: "<gpx>1</gpx>" }]).zip);
      expect(strFromU8(Object.values(files)[0]!)).toBe("<gpx>1</gpx>");
    });
  });
});
