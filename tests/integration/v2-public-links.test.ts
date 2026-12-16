/**
 * Integrationstests Phase 5: oeffentlicher Lesepfad fuer geheime Links (`lib/db/repos/public-share.ts`,
 * `lib/public-link-guard.ts`). Laufen nur mit TEST_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Oeffentliche Links (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    tours: typeof import("@/lib/db/repos/tours");
    lists: typeof import("@/lib/db/repos/lists");
    links: typeof import("@/lib/db/repos/share-links");
    linkLib: typeof import("@/lib/share-links");
    pub: typeof import("@/lib/db/repos/public-share");
    guard: typeof import("@/lib/public-link-guard");
    companions: typeof import("@/lib/db/repos/companions");
  };
  const u = { owner: "", other: "", bea: "" };
  const EMAILS = ["owner-geheim@test.local", "other-geheim@test.local", "bea-geheim@test.local"];

  const mk = async (owner: string, title: string, fields: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
    (await m.tours.saveTourWithRelations(owner, null, {
      fields: { title, status: "done", date: "2026-07-01", ...fields },
      difficulties: [],
      peaks: [],
      ...extra,
    } as never))!;
  const link = async (owner: string, target: { kind: "tour" | "list"; id: string }, opts: Record<string, unknown> = {}) => {
    const res = await m.links.createLink(owner, target, opts);
    if (!res.ok) throw new Error("Link nicht angelegt");
    const resolved = await m.linkLib.resolveLink(res.token);
    if (!resolved) throw new Error("Link nicht aufloesbar");
    return { ...res, resolved };
  };
  let n = 0;
  const addPhoto = async (tourId: string) => {
    n++;
    const [p] = await m.db.db
      .insert(m.schema.tourPhotos)
      .values({ tourId, blobKey: `x/${n}.webp`, thumbKey: `x/${n}.thumb.webp`, width: 10, height: 10, caption: `Foto ${n}` })
      .returning();
    return p!.id;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, tours, routes, jobs, import_events, rate_limits restart identity cascade");
    await client.end();
    m = {
      schema: await import("@/lib/db/schema"),
      db: await import("@/lib/db"),
      tours: await import("@/lib/db/repos/tours"),
      lists: await import("@/lib/db/repos/lists"),
      links: await import("@/lib/db/repos/share-links"),
      linkLib: await import("@/lib/share-links"),
      pub: await import("@/lib/db/repos/public-share"),
      guard: await import("@/lib/public-link-guard"),
      companions: await import("@/lib/db/repos/companions"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([
        { email: EMAILS[0]!, displayName: "Olga", name: "Olga Echt" },
        { email: EMAILS[1]!, displayName: "Otto" },
        { email: EMAILS[2]!, displayName: "Bea" },
      ])
      .returning();
    [u.owner, u.other, u.bea] = rows.map((r) => r.id) as [string, string, string];
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  describe("Tour-Link", () => {
    it("zeigt Grunddaten, Besitzername ohne E-Mail, Datum nur bei gemachten Touren", async () => {
      const done = await mk(u.owner, "Gemacht", { distanceM: 12000, notes: "Geheime Notiz" }, { peaks: [{ name: "Gipfelchen", ele: 2000, osmId: null }] });
      const { resolved } = await link(u.owner, { kind: "tour", id: done.id });
      const v = await m.pub.getPublicTour(resolved, done.id);
      expect(v).not.toBeNull();
      expect(v!.title).toBe("Gemacht");
      expect(v!.date).toBe("2026-07-01");
      expect(v!.ownerName).toBe("Olga");
      expect(v!.distanceM).toBe(12000);
      expect(v!.peaks.map((p) => p.name)).toEqual(["Gipfelchen"]);

      const idea = await mk(u.owner, "Idee", { status: "idea", date: "2026-09-09" });
      const { resolved: r2 } = await link(u.owner, { kind: "tour", id: idea.id });
      const vi = await m.pub.getPublicTour(r2, idea.id);
      expect(vi!.status).toBe("idea");
      expect(vi!.date).toBeNull();
      expect(vi!.endDate).toBeNull();
    });

    it("Sichtbarkeits-Optionen: Notizen, Fotos, Begleitung, GPX nur wenn an", async () => {
      const t = await mk(u.owner, "Optionen", { notes: "Nur mit Option" }, { companions: [{ userId: u.bea }, { name: "Freitext Fritz" }] });
      const photoId = await addPhoto(t.id);
      await m.db.db.insert(m.schema.tourWeather).values({ tourId: t.id, source: "manual", note: "Wetternotiz", tempMax: 12 });
      await m.db.db.update(m.schema.tours).set({ gpxKey: "x/y.gpx.gz" }).where((await import("drizzle-orm")).eq(m.schema.tours.id, t.id));

      const off = (await link(u.owner, { kind: "tour", id: t.id }, { showNotes: false, showPhotos: false, showCompanions: false, allowGpx: false })).resolved;
      const vOff = (await m.pub.getPublicTour(off, t.id))!;
      expect(vOff.notes).toBeNull();
      expect(vOff.photos).toEqual([]);
      expect(vOff.companions).toEqual([]);
      expect(vOff.gpxAvailable).toBe(false);
      expect(vOff.weather?.note).toBeNull();
      expect(vOff.weather?.tempMax).toBe(12);
      expect(await m.pub.getPublicPhoto(off, photoId)).toBeNull();
      expect(await m.pub.getPublicGpxTour(off, t.id)).toBeNull();

      const on = (await link(u.owner, { kind: "tour", id: t.id }, { showNotes: true, showPhotos: true, showCompanions: true, allowGpx: true })).resolved;
      const vOn = (await m.pub.getPublicTour(on, t.id))!;
      expect(vOn.notes).toBe("Nur mit Option");
      expect(vOn.photos.map((p) => p.id)).toEqual([photoId]);
      expect(vOn.companions.sort()).toEqual(["Bea", "Freitext Fritz"]);
      expect(vOn.gpxAvailable).toBe(true);
      expect(vOn.weather?.note).toBe("Wetternotiz");
      expect(await m.pub.getPublicPhoto(on, photoId)).toEqual({ blobKey: expect.any(String), thumbKey: expect.any(String) });
      expect((await m.pub.getPublicGpxTour(on, t.id))?.title).toBe("Optionen");
    });

    it("Foto, GPX und Tour einer fremden Tour ueber den Link -> null (404)", async () => {
      const mine = await mk(u.owner, "Meine");
      const foreign = await mk(u.other, "Fremde", { notes: "fremd" });
      const foreignPhoto = await addPhoto(foreign.id);
      const { resolved } = await link(u.owner, { kind: "tour", id: mine.id }, { showPhotos: true, allowGpx: true });
      expect(await m.pub.getPublicPhoto(resolved, foreignPhoto)).toBeNull();
      expect(await m.pub.getPublicTour(resolved, foreign.id)).toBeNull();
      expect(await m.pub.getPublicGpxTour(resolved, foreign.id)).toBeNull();
      expect(await m.pub.getPublicTour(resolved, "kein-uuid")).toBeNull();
      expect(await m.pub.getPublicList(resolved)).toBeNull();
    });

    it("abgelaufen und widerrufen -> kein Link, keine Daten", async () => {
      const t = await mk(u.owner, "Ablauf");
      const res = await link(u.owner, { kind: "tour", id: t.id }, { expiresAt: new Date(Date.now() + 60_000) });
      expect(await m.pub.getPublicTour(res.resolved, t.id)).not.toBeNull();
      // Auch bei bereits aufgeloestem Link: nach Ablauf liefert die Datenschicht nichts
      expect(await m.pub.getPublicTour(res.resolved, t.id, new Date(Date.now() + 120_000))).toBeNull();
      expect(await m.linkLib.resolveLink(res.token, new Date(Date.now() + 120_000))).toBeNull();
      expect(await m.links.revokeLink(u.owner, res.link.id)).toBe(true);
      expect(await m.linkLib.resolveLink(res.token)).toBeNull();
    });
  });

  describe("Listen-Link", () => {
    it("zeigt Liste und nur Touren des Listenbesitzers, die in der Liste stehen", async () => {
      const a = await mk(u.owner, "Liste A");
      const b = await mk(u.owner, "Liste B");
      const outside = await mk(u.owner, "Nicht in Liste", { notes: "draussen" });
      const foreign = await mk(u.other, "Fremde Tour in Liste");
      const list = (await m.lists.createList(u.owner, { name: "Meine Liste", description: "Beschreibung" }))!;
      expect((await m.lists.addTourToList(u.owner, list.id, a.id)).ok).toBe(true);
      expect((await m.lists.addTourToList(u.owner, list.id, b.id)).ok).toBe(true);
      // fremde Tour am Repo vorbei (Altdaten/Manipulation): darf nie ausgegeben werden
      await m.db.db.insert(m.schema.tourListItems).values({ listId: list.id, tourId: foreign.id, sortOrder: 99 });
      const photoOutside = await addPhoto(outside.id);
      const photoA = await addPhoto(a.id);
      const photoForeign = await addPhoto(foreign.id);

      const { resolved } = await link(u.owner, { kind: "list", id: list.id });
      const pl = (await m.pub.getPublicList(resolved))!;
      expect(pl.name).toBe("Meine Liste");
      expect(pl.description).toBe("Beschreibung");
      expect(pl.ownerName).toBe("Olga");
      expect(pl.tours.map((t) => t.title)).toEqual(["Liste A", "Liste B"]);
      expect(pl.mapTours.map((t) => t.title)).toEqual(["Liste A", "Liste B"]);

      expect(await m.pub.getPublicTour(resolved, a.id)).not.toBeNull();
      expect(await m.pub.getPublicTour(resolved, outside.id)).toBeNull();
      expect(await m.pub.getPublicTour(resolved, foreign.id)).toBeNull();
      expect(await m.pub.getPublicPhoto(resolved, photoA)).not.toBeNull();
      expect(await m.pub.getPublicPhoto(resolved, photoOutside)).toBeNull();
      expect(await m.pub.getPublicPhoto(resolved, photoForeign)).toBeNull();

      // Tour aus der Liste entfernen -> sofort nicht mehr erreichbar
      expect(await m.lists.removeTourFromList(u.owner, list.id, a.id)).toBe(true);
      expect(await m.pub.getPublicTour(resolved, a.id)).toBeNull();
    });

    it("Listen-Link ohne GPX-Option liefert kein GPX; Tour-Link-Aufloesung ist getrennt", async () => {
      const a = await mk(u.owner, "GPX-Liste");
      const list = (await m.lists.createList(u.owner, { name: "GPX Liste" }))!;
      await m.lists.addTourToList(u.owner, list.id, a.id);
      const noGpx = (await link(u.owner, { kind: "list", id: list.id })).resolved;
      expect(await m.pub.getPublicGpxTour(noGpx, a.id)).toBeNull();
      const gpx = (await link(u.owner, { kind: "list", id: list.id }, { allowGpx: true })).resolved;
      expect((await m.pub.getPublicGpxTour(gpx, a.id))?.title).toBe("GPX-Liste");
    });
  });

  describe("Informationsabfluss", () => {
    it("die gesamte Ausgabe enthaelt nie E-Mail-Adressen, Nutzer-IDs oder Blob-Schluessel", async () => {
      const t = await mk(
        u.owner,
        "Abfluss",
        { notes: "Notiz", externalId: "strava-4711", sourceUrl: "https://example.test/geheim" },
        { companions: [{ userId: u.bea }, { userId: u.other }], peaks: [{ name: "Gipfel", ele: 1000, osmId: null }] },
      );
      await addPhoto(t.id);
      const list = (await m.lists.createList(u.owner, { name: "Abfluss-Liste" }))!;
      await m.lists.addTourToList(u.owner, list.id, t.id);
      const all = { showNotes: true, showPhotos: true, showCompanions: true, allowGpx: true };
      const tl = (await link(u.owner, { kind: "tour", id: t.id }, all)).resolved;
      const ll = (await link(u.owner, { kind: "list", id: list.id }, all)).resolved;
      const dump = JSON.stringify([await m.pub.getPublicTour(tl, t.id), await m.pub.getPublicTour(ll, t.id), await m.pub.getPublicList(ll)]);
      for (const e of EMAILS) expect(dump).not.toContain(e);
      expect(dump).not.toContain("@");
      for (const id of Object.values(u)) expect(dump).not.toContain(id);
      expect(dump).not.toContain("strava-4711");
      expect(dump).not.toContain("example.test");
      expect(dump).not.toContain("x/");
      expect(dump).not.toMatch(/blobKey|thumbKey|gpxKey|externalId|sourceUrl|ownerId|createdBy/);
      expect(dump).toContain("Bea");
    });
  });

  describe("Rate-Limit", () => {
    it("60 Aufrufe pro Minute je IP, dann gesperrt; andere IP unberuehrt", async () => {
      const ip = "203.0.113.10";
      for (let i = 0; i < m.guard.PUBLIC_PAGE_LIMIT; i++) expect(await m.guard.checkPublicRequest(ip, "page")).toEqual({ ok: true });
      const blocked = await m.guard.checkPublicRequest(ip, "page");
      expect(blocked).toEqual({ ok: false, retryAfterSec: m.guard.PUBLIC_PAGE_WINDOW_SEC });
      expect(await m.guard.checkPublicRequest("203.0.113.11", "page")).toEqual({ ok: true });
      // Fotos haben einen eigenen Topf
      expect(await m.guard.checkPublicRequest(ip, "photo")).toEqual({ ok: true });
    });

    it("20 fehlgeschlagene Tokens pro Stunde, danach 429 auch fuer gueltige Aufrufe", async () => {
      const ip = "203.0.113.20";
      for (let i = 0; i < m.guard.PUBLIC_FAIL_LIMIT; i++) {
        expect(await m.guard.checkPublicRequest(ip, "page")).toEqual({ ok: true });
        await m.guard.recordFailedToken(ip);
      }
      expect(await m.guard.checkPublicRequest(ip, "page")).toEqual({ ok: false, retryAfterSec: m.guard.PUBLIC_FAIL_WINDOW_SEC });
      expect(await m.guard.checkPublicRequest(ip, "photo")).toEqual({ ok: false, retryAfterSec: m.guard.PUBLIC_FAIL_WINDOW_SEC });
    });

    it("unbekannte IP: kein Fehlversuch-Lockout (sonst sperrt es alle), 60/min-Limit gilt weiter", async () => {
      for (let i = 0; i < m.guard.PUBLIC_FAIL_LIMIT + 5; i++) await m.guard.recordFailedToken("unknown");
      expect(await m.guard.checkPublicRequest("unknown", "photo")).toEqual({ ok: true });
      for (let i = 0; i < m.guard.PUBLIC_PAGE_LIMIT; i++) await m.guard.checkPublicRequest("unknown", "page");
      expect(await m.guard.checkPublicRequest("unknown", "page")).toEqual({ ok: false, retryAfterSec: m.guard.PUBLIC_PAGE_WINDOW_SEC });
    });
  });
});
