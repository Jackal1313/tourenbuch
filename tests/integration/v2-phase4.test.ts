/**
 * Integrationstests Phase 4 (UI-nahe Repo-Flows): Begleitung setzen/entfernen/sich austragen,
 * Teilen-Dialog (Zustand, Sichtbarkeit + Nutzer), Liste teilen -> Tour lesbar, Listenkarte,
 * Chips an der Tour, Eigene-Touren-Suche, Huettenbesuch-Begleitung im Export.
 * Laufen nur mit TEST_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Phase 4: Begleitung, Teilen, Listen (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    tours: typeof import("@/lib/db/repos/tours");
    shares: typeof import("@/lib/db/repos/shares");
    companions: typeof import("@/lib/db/repos/companions");
    lists: typeof import("@/lib/db/repos/lists");
    huts: typeof import("@/lib/db/repos/huts");
    hutCsv: typeof import("@/lib/hut-csv");
  };
  const u = { owner: "", bea: "", carl: "" };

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
      tours: await import("@/lib/db/repos/tours"),
      shares: await import("@/lib/db/repos/shares"),
      companions: await import("@/lib/db/repos/companions"),
      lists: await import("@/lib/db/repos/lists"),
      huts: await import("@/lib/db/repos/huts"),
      hutCsv: await import("@/lib/hut-csv"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([
        { email: "owner@test.local", displayName: "Olga" },
        { email: "bea@test.local", displayName: "Bea Berger" },
        { email: "carl@test.local", name: "Carl" },
      ])
      .returning();
    [u.owner, u.bea, u.carl] = rows.map((r) => r.id) as [string, string, string];
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  describe("Begleitung (Editor-Flows)", () => {
    it("setzen, Leser sehen die Namen, Begleitung sieht die Tour, sich austragen, danach kein Zugriff", async () => {
      const t = await mk(u.owner, "Mit Bea");
      expect(await canSee(u.bea, t.id)).toBe(false);
      expect(await m.companions.setTourCompanions(u.owner, t.id, [{ userId: u.bea }, { name: "Karl Freund" }])).toBe(true);

      // Besitzer sieht App-Nutzer zuerst, dann Freitext; Anzeigename ohne E-Mail
      const own = await m.companions.listTourCompanions(u.owner, t.id);
      expect(own.map((c) => c.name)).toEqual(["Bea Berger", "Karl Freund"]);
      expect(JSON.stringify(own)).not.toContain("@");
      expect(own[0]!.userId).toBe(u.bea);
      expect(own[1]!.userId).toBeNull();

      // Bea liest die Tour und die Liste der Begleitung, sieht sie unter "Geteilt mit mir"
      expect(await canSee(u.bea, t.id)).toBe(true);
      expect((await m.companions.listTourCompanions(u.bea, t.id)).map((c) => c.name)).toEqual(["Bea Berger", "Karl Freund"]);
      const shared = await m.tours.listVisibleTours(u.bea, { tab: "shared" });
      expect(shared.map((x) => x.id)).toContain(t.id);
      // Bea darf nichts aendern
      expect(await m.companions.setTourCompanions(u.bea, t.id, [])).toBe(false);
      expect(await m.tours.getTourForEdit(u.bea, t.id)).toBeNull();
      // Carl sieht nichts
      expect(await m.companions.listTourCompanions(u.carl, t.id)).toEqual([]);

      // Bea traegt sich aus: kein Lesezugriff mehr, Freitext bleibt
      expect(await m.companions.removeSelfAsCompanion(u.bea, t.id)).toBe(true);
      expect(await canSee(u.bea, t.id)).toBe(false);
      expect((await m.companions.listTourCompanions(u.owner, t.id)).map((c) => c.name)).toEqual(["Karl Freund"]);
      // zweites Austragen: nichts mehr zu tun
      expect(await m.companions.removeSelfAsCompanion(u.bea, t.id)).toBe(false);
    });

    it("Entfernen einzelner Chips (Besitzer ersetzt die Liste) und Vorschlaege fuer Freitext-Namen", async () => {
      const t = await mk(u.owner, "Chips");
      await m.companions.setTourCompanions(u.owner, t.id, [{ userId: u.bea }, { name: "Anna" }, { name: "Berti" }]);
      await m.companions.setTourCompanions(u.owner, t.id, [{ name: "Berti" }]);
      expect((await m.companions.listTourCompanions(u.owner, t.id)).map((c) => c.name)).toEqual(["Berti"]);
      expect(await canSee(u.bea, t.id)).toBe(false);
      expect(await m.companions.suggestCompanionNames(u.owner, "ber")).toEqual(["Berti"]);
      // Vorschlaege sind persoenlich
      expect(await m.companions.suggestCompanionNames(u.bea, "ber")).toEqual([]);
      // Kandidaten: alle anderen Nutzer, ohne E-Mail
      const cands = await m.shares.listShareCandidates(u.owner);
      expect(cands.map((c) => c.name)).toEqual(["Bea Berger", "Carl"]);
      expect(JSON.stringify(cands)).not.toContain("@");
    });

    it("Tour mit Begleitung speichern (Formular-Weg) ersetzt die Begleitung nur, wenn angegeben", async () => {
      const t = await mk(u.owner, "Form", {});
      await m.tours.saveTourWithRelations(u.owner, t.id, { fields: { title: "Form", status: "done" }, difficulties: [], peaks: [], companions: [{ userId: u.bea }] });
      expect(await canSee(u.bea, t.id)).toBe(true);
      await m.tours.saveTourWithRelations(u.owner, t.id, { fields: { title: "Form 2", status: "done" }, difficulties: [], peaks: [] });
      expect(await canSee(u.bea, t.id)).toBe(true);
      await m.tours.saveTourWithRelations(u.owner, t.id, { fields: { title: "Form 3", status: "done" }, difficulties: [], peaks: [], companions: [] });
      expect(await canSee(u.bea, t.id)).toBe(false);
    });
  });

  describe("Teilen-Dialog", () => {
    it("Zustand: nur der Besitzer, mit Sichtbarkeit, gewaehlten Nutzern und Kandidaten", async () => {
      const t = await mk(u.owner, "Teilen");
      const target = { kind: "tour", id: t.id } as const;
      expect(await m.shares.getShareState(u.bea, target)).toBeNull();
      const s0 = await m.shares.getShareState(u.owner, target);
      expect(s0).toMatchObject({ visibility: "private", users: [] });
      expect(s0!.candidates.map((c) => c.name)).toEqual(["Bea Berger", "Carl"]);

      // Speichern wie die Action: Sichtbarkeit, dann Nutzer
      expect(await m.shares.setVisibility(u.owner, target, "all_users")).toBe(true);
      expect(await m.shares.setUserShares(u.owner, target, [u.bea, u.owner, "unbekannt"])).toBe(true);
      const s1 = await m.shares.getShareState(u.owner, target);
      expect(s1).toMatchObject({ visibility: "all_users" });
      expect(s1!.users.map((x) => x.name)).toEqual(["Bea Berger"]);
      expect(await canSee(u.carl, t.id)).toBe(true); // alle Nutzer

      await m.shares.setVisibility(u.owner, target, "private");
      expect(await canSee(u.carl, t.id)).toBe(false);
      expect(await canSee(u.bea, t.id)).toBe(true); // einzeln geteilt
      // Bea kann weder aendern noch teilen
      expect(await m.shares.setVisibility(u.bea, target, "all_users")).toBe(false);
      expect(await m.shares.setUserShares(u.bea, target, [u.carl])).toBe(false);
      expect(await m.tours.getTourForEdit(u.bea, t.id)).toBeNull();
    });

    it("saveShareState: Sichtbarkeit + Nutzer atomar, unbekannte/ungueltige IDs ignoriert, Fremde ohne Wirkung", async () => {
      const t = await mk(u.owner, "Atomar");
      const target = { kind: "tour", id: t.id } as const;
      expect(await m.shares.saveShareState(u.bea, target, "all_users", [u.carl])).toBe(false);
      expect(await m.shares.getShareState(u.owner, target)).toMatchObject({ visibility: "private", users: [] });
      expect(await m.shares.saveShareState(u.owner, target, "all_users", [u.carl, u.owner, "unbekannt", "x".repeat(500), ""])).toBe(true);
      const s = await m.shares.getShareState(u.owner, target);
      expect(s).toMatchObject({ visibility: "all_users" });
      expect(s!.users.map((x) => x.name)).toEqual(["Carl"]);
      const list = (await m.lists.createList(u.owner, { name: "Atomliste" }))!;
      expect(await m.shares.saveShareState(u.owner, { kind: "list", id: list.id }, "private", [u.bea])).toBe(true);
      expect(await m.shares.getShareState(u.owner, { kind: "list", id: list.id })).toMatchObject({ visibility: "private", users: [{ name: "Bea Berger" }] });
      expect(await m.shares.saveShareState(u.owner, { kind: "list", id: "kein-uuid" }, "private", [])).toBe(false);
    });

    it("Liste: Zustand und Freigabe", async () => {
      const list = (await m.lists.createList(u.owner, { name: "Teilliste" }))!;
      const target = { kind: "list", id: list.id } as const;
      expect(await m.shares.getShareState(u.bea, target)).toBeNull();
      await m.shares.setUserShares(u.owner, target, [u.carl]);
      await m.shares.setVisibility(u.owner, target, "all_users");
      expect(await m.shares.getShareState(u.owner, target)).toMatchObject({ visibility: "all_users", users: [{ name: "Carl" }] });
    });
  });

  describe("Listen", () => {
    it("Liste teilen -> Touren lesbar; Karte und Chips nur fuer Lesbares; Nicht-Besitzer lesen nur", async () => {
      const a = await mk(u.owner, "Listentour A");
      const b = await mk(u.owner, "Listentour B");
      const list = (await m.lists.createList(u.owner, { name: "Meine Auswahl", description: "Sommer" }))!;
      expect(await m.lists.addTourToList(u.owner, list.id, a.id)).toEqual({ ok: true });
      expect(await m.lists.addTourToList(u.owner, list.id, b.id)).toEqual({ ok: true });

      // Vor dem Teilen: Bea sieht nichts
      expect(await m.lists.getListForUser(u.bea, list.id)).toBeNull();
      expect(await canSee(u.bea, a.id)).toBe(false);
      expect(await m.tours.listToursForMapByIds(u.bea, [a.id, b.id])).toEqual([]);

      await m.shares.setUserShares(u.owner, { kind: "list", id: list.id }, [u.bea]);
      const asBea = await m.lists.getListForUser(u.bea, list.id);
      expect(asBea!.canEdit).toBe(false);
      expect(asBea!.tours.map((t) => t.title)).toEqual(["Listentour A", "Listentour B"]);
      expect(await canSee(u.bea, a.id)).toBe(true);
      expect((await m.tours.listToursForMapByIds(u.bea, [b.id, a.id])).map((t) => t.title)).toEqual(["Listentour B", "Listentour A"]);
      // in "Geteilt mit mir" erscheinen die Listentouren
      expect((await m.tours.listVisibleTours(u.bea, { tab: "shared" })).map((t) => t.title)).toEqual(expect.arrayContaining(["Listentour A", "Listentour B"]));
      // Uebersicht: eigene und mit mir geteilte
      expect((await m.lists.listReadableLists(u.bea, "shared")).map((l) => l.name)).toContain("Meine Auswahl");
      expect((await m.lists.listReadableLists(u.bea, "own")).map((l) => l.name)).not.toContain("Meine Auswahl");
      // Chips an der Tour: Bea sieht die Liste, Carl nicht
      expect((await m.lists.listListsForTour(u.bea, a.id)).map((l) => l.name)).toEqual(["Meine Auswahl"]);
      expect(await m.lists.listListsForTour(u.carl, a.id)).toEqual([]);

      // Bea darf nichts aendern
      expect(await m.lists.updateList(u.bea, list.id, { name: "Gehackt" })).toBeNull();
      expect(await m.lists.addTourToList(u.bea, list.id, a.id)).toMatchObject({ ok: false });
      expect(await m.lists.removeTourFromList(u.bea, list.id, a.id)).toBe(false);
      expect(await m.lists.reorderList(u.bea, list.id, [b.id, a.id])).toBe(false);
      expect(await m.lists.deleteList(u.bea, list.id)).toBe(false);

      // Freigabe widerrufen: Zugriff weg
      await m.shares.setUserShares(u.owner, { kind: "list", id: list.id }, []);
      expect(await m.lists.getListForUser(u.bea, list.id)).toBeNull();
      expect(await canSee(u.bea, a.id)).toBe(false);
    });

    it("Reihenfolge per Auf/Ab, Entfernen, nur eigene Touren, Eigene-Touren-Suche", async () => {
      const t1 = await mk(u.owner, "Alpha Suche");
      const t2 = await mk(u.owner, "Beta Suche", { status: "idea", date: null });
      const t3 = await mk(u.owner, "Gamma Suche");
      const foreign = await mk(u.bea, "Fremde Suche", { visibility: "all_users" });
      const list = (await m.lists.createList(u.owner, { name: "Reihenfolge" }))!;
      for (const t of [t1, t2, t3]) await m.lists.addTourToList(u.owner, list.id, t.id);
      expect(await m.lists.addTourToList(u.owner, list.id, foreign.id)).toEqual({ ok: false, error: "not_own_tour" });

      const order = async () => (await m.lists.getListTourIds(u.owner, list.id))!;
      expect(await order()).toEqual([t1.id, t2.id, t3.id]);
      // t3 nach oben (wie moveListTourAction): tauschen mit Vorgaenger
      const ids = await order();
      [ids[1], ids[2]] = [ids[2]!, ids[1]!];
      expect(await m.lists.reorderList(u.owner, list.id, ids)).toBe(true);
      expect(await order()).toEqual([t1.id, t3.id, t2.id]);
      expect(await m.lists.removeTourFromList(u.owner, list.id, t1.id)).toBe(true);
      expect(await order()).toEqual([t3.id, t2.id]);

      // Suche: nur eigene Touren, Ideen und gemachte
      const hits = await m.tours.searchOwnTours(u.owner, "suche");
      expect(hits.map((h) => h.title).sort()).toEqual(["Alpha Suche", "Beta Suche", "Gamma Suche"]);
      expect(hits.find((h) => h.title === "Beta Suche")!.status).toBe("idea");
      expect((await m.tours.searchOwnTours(u.owner, "alp")).map((h) => h.title)).toEqual(["Alpha Suche"]);
      expect(await m.tours.searchOwnTours(u.carl, "suche")).toEqual([]);
      // Platzhalter in der Suche werden nicht als LIKE-Muster gedeutet
      expect(await m.tours.searchOwnTours(u.owner, "%")).toEqual([]);
    });

    it("\"Zu Liste hinzufuegen\": nur eigene Listen mit Haken", async () => {
      const t = await mk(u.owner, "Popover");
      const l1 = (await m.lists.createList(u.owner, { name: "Popover A" }))!;
      await m.lists.createList(u.owner, { name: "Popover B" });
      await m.lists.createList(u.bea, { name: "Beas Liste" });
      await m.lists.addTourToList(u.owner, l1.id, t.id);
      const opts = (await m.lists.listOwnListsForTour(u.owner, t.id)).filter((l) => l.name.startsWith("Popover"));
      expect(opts.map((o) => [o.name, o.contains])).toEqual([
        ["Popover A", true],
        ["Popover B", false],
      ]);
      expect((await m.lists.listOwnListsForTour(u.owner, t.id)).some((l) => l.name === "Beas Liste")).toBe(false);
    });
  });

  describe("Huettenbesuch: Begleitung (privat)", () => {
    it("setzen, im Export als Spalte, fremde sehen nichts", async () => {
      const ref = (await import("@/lib/huts")).allCatalogHuts()[0]!.ref;
      const res = await m.huts.createVisit(u.owner, {
        hutRef: ref as never,
        date: "2026-07-10",
        kind: "overnight",
        nights: 1,
        season: "summer",
        winterraum: false,
        tourId: null,
        rating: null,
        notes: null,
      });
      expect(res.ok).toBe(true);
      const visitId = (res as { visit: { id: string } }).visit.id;
      expect(await m.companions.setHutVisitCompanions(u.owner, visitId, [{ userId: u.bea }, { name: "Wirt Sepp" }])).toBe(true);
      // Bea (Begleitung am Besuch) bekommt dadurch nichts zu sehen
      expect(await m.companions.setHutVisitCompanions(u.bea, visitId, [])).toBe(false);
      expect((await m.companions.listHutVisitCompanions(u.bea, [visitId])).size).toBe(0);
      expect(await m.huts.listVisitsForHut(u.bea, ref)).toEqual([]);

      const rows = await m.huts.listVisitsForExport(u.owner);
      expect(rows[0]!.companions).toEqual(["Bea Berger", "Wirt Sepp"]);
      const csv = m.hutCsv.hutVisitsToCsv(rows);
      expect(csv).toContain("Begleitung");
      expect(csv).toContain("Bea Berger; Wirt Sepp");
      expect(csv).not.toContain("@");
      expect(await m.huts.listVisitsForExport(u.bea)).toEqual([]);
    });
  });
});
