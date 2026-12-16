/**
 * Integrationstests v2: Rechte-Matrix (Besitzer, Nutzer-Freigabe, Begleitung, Listen, alle Nutzer,
 * Fremde), geheime Links, Listen, Begleitung, Packliste, "als gemacht eintragen", Import-Ereignisse.
 * Laufen nur mit TEST_DATABASE_URL.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Teilen, Listen, Begleitung (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    authz: typeof import("@/lib/authz");
    tours: typeof import("@/lib/db/repos/tours");
    shares: typeof import("@/lib/db/repos/shares");
    companions: typeof import("@/lib/db/repos/companions");
    lists: typeof import("@/lib/db/repos/lists");
    links: typeof import("@/lib/db/repos/share-links");
    linkLib: typeof import("@/lib/share-links");
    checklist: typeof import("@/lib/db/repos/checklist");
    importEvents: typeof import("@/lib/db/repos/import-events");
  };
  /** owner = Besitzer, shared = per Nutzer-Freigabe, comp = Begleitung, lister = Leser einer Liste, stranger = fremd. */
  const u = { owner: "", shared: "", comp: "", lister: "", stranger: "" };

  const mk = async (owner: string, title: string, fields: Record<string, unknown> = {}) =>
    (await m.tours.saveTourWithRelations(owner, null, {
      fields: { title, status: "done", date: "2026-07-01", ...fields },
      difficulties: [],
      peaks: [],
    }))!;
  const canSee = async (userId: string, tourId: string) => (await m.tours.getTourForUser(userId, tourId)) !== null;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, tours, routes, jobs, import_events restart identity cascade");
    await client.end();
    m = {
      schema: await import("@/lib/db/schema"),
      db: await import("@/lib/db"),
      authz: await import("@/lib/authz"),
      tours: await import("@/lib/db/repos/tours"),
      shares: await import("@/lib/db/repos/shares"),
      companions: await import("@/lib/db/repos/companions"),
      lists: await import("@/lib/db/repos/lists"),
      links: await import("@/lib/db/repos/share-links"),
      linkLib: await import("@/lib/share-links"),
      checklist: await import("@/lib/db/repos/checklist"),
      importEvents: await import("@/lib/db/repos/import-events"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([
        { email: "owner@test.local", displayName: "Olga" },
        { email: "shared@test.local", displayName: "Sven" },
        { email: "comp@test.local", name: "Carla" },
        { email: "lister@test.local", displayName: "Lisa" },
        { email: "stranger@test.local" },
      ])
      .returning();
    [u.owner, u.shared, u.comp, u.lister, u.stranger] = rows.map((r) => r.id) as [string, string, string, string, string];
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  describe("Rechte-Matrix", () => {
    const t = { priv: "", userShare: "", companion: "", listed: "", everyone: "" };
    let listId = "";

    beforeAll(async () => {
      t.priv = (await mk(u.owner, "Privat")).id;
      t.userShare = (await m.tours.saveTourWithRelations(u.owner, null, {
        fields: { title: "Per Nutzer geteilt", status: "idea" },
        difficulties: [],
        peaks: [],
        userShares: [u.shared, u.owner, "gibt-es-nicht"],
      }))!.id;
      t.companion = (await m.tours.saveTourWithRelations(u.owner, null, {
        fields: { title: "Mit Begleitung", status: "done", date: "2026-07-02" },
        difficulties: [],
        peaks: [],
        companions: [{ userId: u.comp }, { name: "  Hans   Huber " }, { name: "hans huber" }, { userId: u.owner }],
      }))!.id;
      t.listed = (await mk(u.owner, "In geteilter Liste")).id;
      t.everyone = (await mk(u.owner, "Fuer alle", { visibility: "all_users" })).id;
      const list = await m.lists.createList(u.owner, { name: "  Sommer  2026 ", description: "Ziele" });
      listId = list!.id;
      expect(list!.name).toBe("Sommer 2026");
      expect(await m.lists.addTourToList(u.owner, listId, t.listed)).toEqual({ ok: true });
      expect(await m.shares.setUserShares(u.owner, { kind: "list", id: listId }, [u.lister])).toBe(true);
    });

    it("lesen: Matrix ueber alle Quellen", async () => {
      const expected: Record<string, Record<keyof typeof t, boolean>> = {
        [u.owner]: { priv: true, userShare: true, companion: true, listed: true, everyone: true },
        [u.shared]: { priv: false, userShare: true, companion: false, listed: false, everyone: true },
        [u.comp]: { priv: false, userShare: false, companion: true, listed: false, everyone: true },
        [u.lister]: { priv: false, userShare: false, companion: false, listed: true, everyone: true },
        [u.stranger]: { priv: false, userShare: false, companion: false, listed: false, everyone: true },
      };
      for (const [userId, row] of Object.entries(expected)) {
        for (const [key, want] of Object.entries(row)) {
          const tourId = t[key as keyof typeof t];
          expect(await canSee(userId, tourId), `${userId}/${key}`).toBe(want);
          // pure Regel und SQL stimmen ueberein
          expect(m.authz.canReadTour(userId, (await m.tours.getTourAccessInfo(tourId))!), `pure ${userId}/${key}`).toBe(want);
        }
      }
    });

    it("fremde Tour manuell in eine geteilte Liste eingefuegt: nicht lesbar", async () => {
      const foreign = (await mk(u.stranger, "Fremde Tour")).id;
      await m.db.db.insert(m.schema.tourListItems).values({ listId, tourId: foreign, sortOrder: 99 });
      expect(await canSee(u.lister, foreign)).toBe(false);
      expect(m.authz.canReadTour(u.lister, (await m.tours.getTourAccessInfo(foreign))!)).toBe(false);
      expect(await canSee(u.stranger, foreign)).toBe(true);
      expect(await canSee(u.lister, t.listed)).toBe(true);
      expect(await m.tours.deleteTour(u.stranger, foreign)).toBe(true);
    });

    it("Karte: Besitzername ohne E-Mail-Anteil (Nutzer ohne Namen -> 'Ohne Namen')", async () => {
      const foreign = await mk(u.stranger, "Karte fremd", { visibility: "all_users" });
      const rows = await m.tours.listToursForMap(u.owner, {});
      const row = rows.find((r) => r.title === "Karte fremd");
      expect(row).toBeDefined();
      expect(row!.ownerName).toBe("Ohne Namen");
      expect(JSON.stringify(rows)).not.toContain("stranger");
      expect(await m.tours.deleteTour(u.stranger, foreign.id)).toBe(true);
    });

    it("bearbeiten/loeschen nur Besitzer, auch fuer Leser mit Zugriff", async () => {
      for (const reader of [u.shared, u.comp, u.lister, u.stranger]) {
        const res = await m.tours.getTourForUser(reader, t.everyone);
        expect(res?.canEdit).toBe(false);
        expect(await m.tours.updateTour(reader, t.userShare, { title: "x" })).toBeNull();
        expect(await m.tours.deleteTour(reader, t.companion)).toBe(false);
        expect(await m.shares.setUserShares(reader, { kind: "tour", id: t.userShare }, [reader])).toBe(false);
        expect(await m.shares.setVisibility(reader, { kind: "tour", id: t.priv }, "all_users")).toBe(false);
        expect(await m.companions.setTourCompanions(reader, t.companion, [{ name: "x" }])).toBe(false);
      }
    });

    it("Reiter: Ideen, Gemacht, Geteilt mit mir", async () => {
      const titles = async (userId: string, tab: "ideas" | "done" | "shared") =>
        (await m.tours.listVisibleTours(userId, { tab })).map((x) => x.title).sort();
      expect(await titles(u.owner, "ideas")).toEqual(["Per Nutzer geteilt"]);
      expect(await titles(u.owner, "done")).toEqual(["Fuer alle", "In geteilter Liste", "Mit Begleitung", "Privat"]);
      expect(await titles(u.owner, "shared")).toEqual([]);
      expect(await titles(u.comp, "shared")).toEqual(["Fuer alle", "Mit Begleitung"]);
      expect(await titles(u.lister, "shared")).toEqual(["Fuer alle", "In geteilter Liste"]);
      expect(await titles(u.comp, "done")).toEqual([]);
    });

    it("Freigaben: unbekannte Nutzer und Besitzer werden ignoriert; Kandidaten ohne E-Mail", async () => {
      expect(await m.shares.getUserShares(u.owner, { kind: "tour", id: t.userShare })).toEqual([{ id: u.shared, name: "Sven" }]);
      expect(await m.shares.getUserShares(u.shared, { kind: "tour", id: t.userShare })).toBeNull();
      const candidates = await m.shares.listShareCandidates(u.owner);
      expect(candidates.map((c) => c.id)).not.toContain(u.owner);
      expect(candidates.map((c) => c.name)).toEqual(["Carla", "Lisa", "Ohne Namen", "Sven"]);
      expect(JSON.stringify(candidates)).not.toContain("@");
      // Entzug wirkt sofort
      expect(await m.shares.setUserShares(u.owner, { kind: "tour", id: t.userShare }, [])).toBe(true);
      expect(await canSee(u.shared, t.userShare)).toBe(false);
      expect(await m.shares.setUserShares(u.owner, { kind: "tour", id: t.userShare }, [u.shared])).toBe(true);
      expect(await canSee(u.shared, t.userShare)).toBe(true);
    });

    it("Sichtbarkeit alle Nutzer fuer Liste gibt Zugriff auf deren Touren", async () => {
      expect(await canSee(u.stranger, t.listed)).toBe(false);
      expect(await m.shares.setVisibility(u.owner, { kind: "list", id: listId }, "all_users")).toBe(true);
      expect(await canSee(u.stranger, t.listed)).toBe(true);
      expect((await m.lists.listReadableLists(u.stranger)).map((l) => l.name)).toEqual(["Sommer 2026"]);
      expect(await m.shares.setVisibility(u.owner, { kind: "list", id: listId }, "private")).toBe(true);
      expect(await canSee(u.stranger, t.listed)).toBe(false);
      expect(await m.lists.listReadableLists(u.stranger)).toEqual([]);
    });

    it("Begleitung: bereinigt, ohne E-Mail, Selbst-Austragen entzieht Zugriff", async () => {
      const list = await m.companions.listTourCompanions(u.comp, t.companion);
      expect(list.map((c) => [c.userId, c.name])).toEqual([
        [u.comp, "Carla"],
        [null, "Hans Huber"],
      ]);
      expect(await m.companions.listTourCompanions(u.stranger, t.companion)).toEqual([]);
      expect(await m.companions.removeSelfAsCompanion(u.stranger, t.companion)).toBe(false);
      expect(await m.companions.removeSelfAsCompanion(u.comp, t.companion)).toBe(true);
      expect(await canSee(u.comp, t.companion)).toBe(false);
      expect((await m.companions.listTourCompanions(u.owner, t.companion)).map((c) => c.name)).toEqual(["Hans Huber"]);
    });

    it("Packliste: nur Besitzer aendert, Leser sehen sie", async () => {
      expect(await m.checklist.addChecklistItem(u.owner, t.everyone, "Stirnlampe")).toEqual({ ok: true });
      expect(await m.checklist.addChecklistItem(u.shared, t.everyone, "Fremd")).toMatchObject({ ok: false });
      const [item] = await m.checklist.listChecklist(u.stranger, t.everyone);
      expect(item!.text).toBe("Stirnlampe");
      expect(await m.checklist.setChecklistItemDone(u.stranger, item!.id, true)).toMatchObject({ ok: false });
      expect(await m.checklist.listChecklist(u.stranger, t.priv)).toEqual([]);
    });
  });

  describe("Begleitung: Datenbank-Regeln und Vorschlaege", () => {
    it("CHECK: genau eines von user_id/name", async () => {
      const tour = await mk(u.owner, "Check");
      const { tourCompanions, hutVisitCompanions, hutVisits } = m.schema;
      await expect(m.db.db.insert(tourCompanions).values({ tourId: tour.id })).rejects.toThrow();
      await expect(m.db.db.insert(tourCompanions).values({ tourId: tour.id, userId: u.comp, name: "Beides" })).rejects.toThrow();
      await m.db.db.insert(tourCompanions).values({ tourId: tour.id, userId: u.comp });
      await expect(m.db.db.insert(tourCompanions).values({ tourId: tour.id, userId: u.comp })).rejects.toThrow();
      const [visit] = await m.db.db.insert(hutVisits).values({ userId: u.owner, hutRef: "hutres:1" }).returning();
      await expect(m.db.db.insert(hutVisitCompanions).values({ visitId: visit!.id })).rejects.toThrow();
    });

    it("Huettenbesuch: Begleitung nur fuer den Besitzer des Besuchs", async () => {
      const { hutVisits } = m.schema;
      const [visit] = await m.db.db.insert(hutVisits).values({ userId: u.owner, hutRef: "hutres:2" }).returning();
      expect(await m.companions.setHutVisitCompanions(u.comp, visit!.id, [{ name: "x" }])).toBe(false);
      expect(await m.companions.setHutVisitCompanions(u.owner, visit!.id, [{ userId: u.comp }, { name: "Hüttenwirt Sepp" }])).toBe(true);
      const own = await m.companions.listHutVisitCompanions(u.owner, [visit!.id]);
      expect(own.get(visit!.id)!.map((c) => c.name)).toEqual(["Carla", "Hüttenwirt Sepp"]);
      expect((await m.companions.listHutVisitCompanions(u.comp, [visit!.id])).size).toBe(0);
    });

    it("Vorschlaege aus frueheren Freitext-Namen des Nutzers", async () => {
      await m.tours.saveTourWithRelations(u.owner, null, {
        fields: { title: "Noch eine", status: "done", date: "2026-07-03" },
        difficulties: [],
        peaks: [],
        companions: [{ name: "Hans Huber" }, { name: "Maria" }],
      });
      const all = await m.companions.suggestCompanionNames(u.owner);
      expect(all[0]).toBe("Hans Huber");
      expect(all).toEqual(expect.arrayContaining(["Maria", "Hüttenwirt Sepp"]));
      expect(await m.companions.suggestCompanionNames(u.owner, "mar")).toEqual(["Maria"]);
      expect(await m.companions.suggestCompanionNames(u.comp)).toEqual([]);
    });
  });

  describe("Listen", () => {
    it("nur eigene Touren, Reihenfolge, Entfernen, Loeschen", async () => {
      const a = await mk(u.owner, "L1");
      const b = await mk(u.owner, "L2");
      const foreign = await mk(u.shared, "Fremd", { visibility: "all_users" });
      const list = (await m.lists.createList(u.owner, { name: "Reihenfolge" }))!;
      expect(await m.lists.createList(u.owner, { name: "   " })).toBeNull();
      expect(await m.lists.addTourToList(u.owner, list.id, a.id)).toEqual({ ok: true });
      expect(await m.lists.addTourToList(u.owner, list.id, b.id)).toEqual({ ok: true });
      expect(await m.lists.addTourToList(u.owner, list.id, a.id)).toEqual({ ok: true }); // idempotent
      expect(await m.lists.addTourToList(u.owner, list.id, foreign.id)).toEqual({ ok: false, error: "not_own_tour" });
      expect(await m.lists.addTourToList(u.shared, list.id, foreign.id)).toEqual({ ok: false, error: "not_found" });

      let detail = await m.lists.getListForUser(u.owner, list.id);
      expect(detail!.tours.map((x) => x.title)).toEqual(["L1", "L2"]);
      expect(detail!.canEdit).toBe(true);
      expect(detail!.list.tourCount).toBe(2);
      expect(await m.lists.reorderList(u.owner, list.id, [b.id])).toBe(true);
      detail = await m.lists.getListForUser(u.owner, list.id);
      expect(detail!.tours.map((x) => x.title)).toEqual(["L2", "L1"]);
      expect(await m.lists.reorderList(u.shared, list.id, [a.id])).toBe(false);

      expect(await m.lists.getListForUser(u.stranger, list.id)).toBeNull();
      expect(await m.lists.updateList(u.stranger, list.id, { name: "x" })).toBeNull();
      expect((await m.lists.updateList(u.owner, list.id, { description: " neu " }))!.description).toBe("neu");
      expect((await m.lists.listOwnListsForTour(u.owner, a.id)).find((l) => l.id === list.id)?.contains).toBe(true);

      expect(await m.lists.removeTourFromList(u.shared, list.id, a.id)).toBe(false);
      expect(await m.lists.removeTourFromList(u.owner, list.id, a.id)).toBe(true);
      expect(await m.lists.getListTourIds(u.owner, list.id)).toEqual([b.id]);
      expect(await m.lists.deleteList(u.shared, list.id)).toBe(false);
      expect(await m.lists.deleteList(u.owner, list.id)).toBe(true);
      expect(await canSee(u.owner, b.id)).toBe(true); // Tour bleibt
    });
  });

  describe("Geheime Links", () => {
    it("speichert nur den Hash; Aufloesen, Widerruf, Ablauf, Einheits-null", async () => {
      const tour = await mk(u.owner, "Link-Tour");
      expect(await m.links.createLink(u.shared, { kind: "tour", id: tour.id })).toEqual({ ok: false, error: "not_found" });
      const res = await m.links.createLink(u.owner, { kind: "tour", id: tour.id }, { allowGpx: true });
      if (!res.ok) throw new Error("Link nicht angelegt");
      expect(res.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(res.link.options).toEqual({ showNotes: true, showPhotos: true, showCompanions: false, allowGpx: true });
      expect(res.link.targetTitle).toBe("Link-Tour");

      const [row] = await m.db.db.select().from(m.schema.shareLinks);
      expect(row!.tokenHash).toBe(createHash("sha256").update(res.token).digest("hex"));
      expect(JSON.stringify(row)).not.toContain(res.token);

      const resolved = await m.linkLib.resolveLink(res.token);
      expect(resolved).toMatchObject({ kind: "tour", tourId: tour.id, listId: null, options: { allowGpx: true } });

      // unbekannt, kaputt, abgelaufen, widerrufen: alle einheitlich null
      expect(await m.linkLib.resolveLink(m.linkLib.generateShareToken().token)).toBeNull();
      expect(await m.linkLib.resolveLink("kurz")).toBeNull();
      expect(await m.linkLib.resolveLink(undefined)).toBeNull();
      expect(await m.linkLib.resolveLink(res.token, new Date(Date.now() + 1000))).not.toBeNull();

      const exp = await m.links.createLink(u.owner, { kind: "tour", id: tour.id }, { expiresAt: new Date(Date.now() + 60_000) });
      if (!exp.ok) throw new Error("Link nicht angelegt");
      expect(await m.linkLib.resolveLink(exp.token)).not.toBeNull();
      expect(await m.linkLib.resolveLink(exp.token, new Date(Date.now() + 120_000))).toBeNull();
      expect(await m.links.createLink(u.owner, { kind: "tour", id: tour.id }, { expiresAt: new Date(Date.now() - 1) })).toEqual({ ok: false, error: "invalid_expiry" });

      expect(await m.links.revokeLink(u.shared, res.link.id)).toBe(false);
      expect(await m.linkLib.resolveLink(res.token)).not.toBeNull();
      expect(await m.links.revokeLink(u.owner, res.link.id)).toBe(true);
      expect(await m.linkLib.resolveLink(res.token)).toBeNull();

      const active = await m.links.listLinksForUser(u.owner);
      expect(active.map((l) => l.id)).toEqual([exp.link.id]);
      expect((await m.links.listLinksForUser(u.owner, { includeInactive: true })).map((l) => l.active).sort()).toEqual([false, true]);
      expect(await m.links.listLinksForUser(u.shared)).toEqual([]);
      expect((await m.links.listLinksForTarget(u.owner, { kind: "tour", id: tour.id })).length).toBe(1);

      // Link gibt keinen Session-Zugriff
      expect(await canSee(u.stranger, tour.id)).toBe(false);
    });

    it("Listen-Links und CHECK auf passendes Ziel", async () => {
      const list = (await m.lists.createList(u.owner, { name: "Link-Liste" }))!;
      const res = await m.links.createLink(u.owner, { kind: "list", id: list.id });
      if (!res.ok) throw new Error("Link nicht angelegt");
      expect(await m.linkLib.resolveLink(res.token)).toMatchObject({ kind: "list", listId: list.id, tourId: null });
      const tour = await mk(u.owner, "Ziel");
      await expect(
        m.db.db.insert(m.schema.shareLinks).values({ kind: "list", tourId: tour.id, tokenHash: "x1", createdBy: u.owner }),
      ).rejects.toThrow();
      await expect(
        m.db.db.insert(m.schema.shareLinks).values({ kind: "tour", tourId: tour.id, listId: list.id, tokenHash: "x2", createdBy: u.owner }),
      ).rejects.toThrow();
      // Loeschen der Liste entfernt ihre Links
      await m.lists.deleteList(u.owner, list.id);
      expect(await m.linkLib.resolveLink(res.token)).toBeNull();
    });
  });

  describe("Als gemacht eintragen", () => {
    it("nur Besitzer, nur Ideen; Datum, Abbruch und Begleitung", async () => {
      const idea = (await m.tours.saveTourWithRelations(u.owner, null, {
        fields: { title: "Idee", status: "idea", aborted: true },
        difficulties: [],
        peaks: [],
      }))!;
      expect(idea.aborted).toBe(false); // Ideen sind nie abgebrochen
      expect(await m.tours.markTourDone(u.shared, idea.id, { date: "2026-07-05" })).toBeNull();
      expect(await m.tours.markTourDone(u.owner, idea.id, { date: "05.07.2026" })).toBeNull();
      const done = await m.tours.markTourDone(u.owner, idea.id, { date: "2026-07-05", aborted: true, companions: [{ userId: u.comp }] });
      expect(done).toMatchObject({ status: "done", date: "2026-07-05", aborted: true });
      expect(await canSee(u.comp, idea.id)).toBe(true);
      expect(await m.tours.markTourDone(u.owner, idea.id, { date: "2026-07-06" })).toBeNull(); // keine Idee mehr
      expect((await m.tours.listVisibleTours(u.owner, { aborted: true })).map((x) => x.title)).toEqual(["Idee"]);
      expect((await m.tours.listVisibleTours(u.owner, { aborted: false })).map((x) => x.title)).not.toContain("Idee");
    });
  });

  describe("Import-Ereignisse", () => {
    it("schreibt Ereignisse und liefert Statistik je Seite", async () => {
      await m.importEvents.recordImportEvent("komoot", true);
      await m.importEvents.recordImportEvent("komoot", false, "parse_error");
      await m.importEvents.recordImportEvent("komoot", true, "wird-ignoriert");
      await m.importEvents.recordImportEvent("tourentipp", false);
      const old = new Date(Date.now() - 40 * 86_400_000);
      await m.db.db.insert(m.schema.importEvents).values({ site: "komoot", ok: false, errorCode: "alt", at: old });

      const stats = await m.importEvents.getImportStats({ days: 30 });
      expect(stats.map((s) => s.site)).toEqual(["komoot", "tourentipp"]);
      const k = stats[0]!;
      expect(k).toMatchObject({ total: 3, ok: 2, failed: 1, lastError: { code: "parse_error" } });
      expect(k.successRate).toBeCloseTo(2 / 3);
      expect(k.lastAt).toBeInstanceOf(Date);
      expect(stats[1]).toMatchObject({ total: 1, ok: 0, lastError: { code: "unknown" } });
      expect((await m.importEvents.getImportStats({ site: "komoot", days: 60 }))[0]).toMatchObject({ total: 4, failed: 2 });
      const rows = await m.db.db.select().from(m.schema.importEvents);
      expect(rows.filter((r) => r.ok).every((r) => r.errorCode === null)).toBe(true);
    });
  });
});
