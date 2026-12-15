/**
 * Integrationstests Phase 5b: Huettenbesuche (Privatsphaere, Tour-Freigabe), eigene Huetten,
 * Korrekturen, Tour-Verknuepfung mit bestaetigten Besuchen, Export. Laufen nur mit TEST_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Huettenbuch (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    huts: typeof import("@/lib/db/repos/huts");
    tourHuts: typeof import("@/lib/db/repos/tour-huts");
    tours: typeof import("@/lib/db/repos/tours");
    groups: typeof import("@/lib/db/repos/groups");
    catalog: typeof import("@/lib/huts");
    visits: typeof import("@/lib/hut-visits");
  };
  const u = { a: "", b: "", c: "" };
  let studl = "" as import("@/lib/types").HutRef;
  let other = "" as import("@/lib/types").HutRef;

  const visit = (hutRef: string, o: Record<string, unknown> = {}) =>
    m.visits.normalizeVisit(m.visits.visitFormSchema.parse({ hutRef, kind: "overnight", date: "2026-07-10", winterraum: false, ...o }));
  const mkTour = (owner: string, title: string, fields: Record<string, unknown>, huts?: import("@/lib/db/repos/tour-huts").TourHutWrite[], shareGroupIds?: string[]) =>
    m.tours.saveTourWithRelations(owner, null, { fields: { title, status: "done", date: "2026-07-10", type: "mountain_hike", ...fields }, difficulties: [], peaks: [], huts, shareGroupIds });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, groups, tours, routes, jobs, huts_custom, hut_overrides restart identity cascade");
    await client.end();
    m = {
      schema: await import("@/lib/db/schema"),
      db: await import("@/lib/db"),
      huts: await import("@/lib/db/repos/huts"),
      tourHuts: await import("@/lib/db/repos/tour-huts"),
      tours: await import("@/lib/db/repos/tours"),
      groups: await import("@/lib/db/repos/groups"),
      catalog: await import("@/lib/huts"),
      visits: await import("@/lib/hut-visits"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([
        { email: "a@test.local", displayName: "Anna" },
        { email: "b@test.local", displayName: "Ben" },
        { email: "c@test.local", displayName: "Cara", isAdmin: true },
      ])
      .returning();
    u.a = rows[0]!.id;
    u.b = rows[1]!.id;
    u.c = rows[2]!.id;
    studl = m.catalog.searchCatalogHuts("Stüdlhütte", 1)[0]!.ref;
    other = m.catalog.searchCatalogHuts("Erzherzog-Johann", 1)[0]!.ref;
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  describe("Eigene Huetten", () => {
    let id = "";
    const input = { name: "Moaralm", lat: 47.1, lon: 12.2, ele: 1650, type: "alm" as const, mountainRange: "Venedigergruppe", website: null, notes: null };

    it("fuer alle sichtbar; aendern nur Ersteller oder Admin", async () => {
      const row = await m.huts.createCustomHut(u.a, input);
      id = row.id;
      const views = await m.huts.listHutViews(u.a);
      expect(views.find((v) => v.ref === `custom:${id}`)).toMatchObject({ src: "custom", name: "Moaralm", customType: "alm", range: "Venedigergruppe" });
      expect(await m.huts.updateCustomHut({ id: u.b }, id, { ...input, name: "Gekapert" })).toBeNull();
      expect((await m.huts.updateCustomHut({ id: u.a }, id, { ...input, ele: 1700 }))!.ele).toBe(1700);
      expect((await m.huts.updateCustomHut({ id: u.c, isAdmin: true }, id, { ...input, name: "Moar-Alm" }))!.name).toBe("Moar-Alm");
      expect((await m.huts.getHutView(u.b, `custom:${id}`))!.name).toBe("Moar-Alm");
    });

    it("Suche und Namensabgleich finden eigene Eintraege; Track-Vorschlag <= 100 m", async () => {
      expect((await m.huts.searchHutViews(u.b, "moar")).map((h) => h.ref)).toContain(`custom:${id}`);
      expect((await m.huts.matchImportedHutNames(u.b, ["Moar-Alm"]))[0]!.hut?.ref).toBe(`custom:${id}`);
      const near = await m.huts.customHutViewsNearTrack(u.b, [{ lat: 47.1003, lon: 12.2 }, { lat: 47.1006, lon: 12.2 }], 100);
      expect(near.map((h) => h.ref)).toEqual([`custom:${id}`]);
      expect(await m.huts.customHutViewsNearTrack(u.b, [{ lat: 47.2, lon: 12.2 }, { lat: 47.2005, lon: 12.2 }], 100)).toEqual([]);
    });

    it("Loeschen: nicht fuer Fremde, nicht mit Besuchen, sonst ja", async () => {
      expect(await m.huts.deleteCustomHut({ id: u.b }, id)).toBe("forbidden");
      const v = await m.huts.createVisit(u.a, visit(`custom:${id}`));
      expect(v.ok).toBe(true);
      expect(await m.huts.deleteCustomHut({ id: u.a }, id)).toBe("has_visits");
      await m.huts.deleteVisit(u.a, v.ok ? v.visit.id : "");
      expect(await m.huts.deleteCustomHut({ id: u.a }, id)).toBe("ok");
      expect(await m.huts.deleteCustomHut({ id: u.a }, id)).toBe("not_found");
    });
  });

  describe("Besuche: Privatsphaere", () => {
    let g1 = "";
    let own = "";

    it("legt Besuche an, lehnt unbekannte Huetten ab", async () => {
      const res = await m.huts.createVisit(u.b, visit(studl, { nights: "2", rating: "5", notes: "Super Hüttenwirt" }));
      expect(res).toMatchObject({ ok: true, visit: { userId: u.b, hutRef: studl, nights: 2, kind: "overnight", season: "summer", rating: 5 } });
      own = res.ok ? res.visit.id : "";
      expect(await m.huts.createVisit(u.b, visit("hutres:99999999"))).toEqual({ ok: false, error: "unknown_hut" });
      expect(await m.huts.createVisit(u.b, visit("custom:123e4567-e89b-12d3-a456-426614174000"))).toEqual({ ok: false, error: "unknown_hut" });
    });

    it("Besuch ist privat", async () => {
      expect((await m.huts.listVisitsForHut(u.b, studl)).map((v) => v.id)).toContain(own);
      expect(await m.huts.listVisitsForHut(u.a, studl)).toEqual([]);
      expect(await m.huts.listVisitsForHut(u.c, studl)).toEqual([]);
      expect(await m.huts.listOwnVisits(u.a)).toEqual([]);
    });

    it("Besuche sind strikt privat, auch an sichtbaren Touren", async () => {
      g1 = (await m.groups.createGroup(u.b, "Gruppe")).id;
      await m.groups.addMemberByEmail(u.b, g1, "a@test.local");
      const confirm = (ref: string): import("@/lib/db/repos/tour-huts").TourHutWrite => ({ hutRef: ref as never, kind: "overnight", date: null, nights: 1, createVisit: true });

      const priv = await mkTour(u.b, "Private Tour", { visibility: "private" }, [confirm(other)]);
      const shared = await mkTour(u.b, "Gruppentour", { visibility: "groups" }, [confirm(other)], [g1]);
      const everyone = await mkTour(u.b, "Offene Tour", { visibility: "all_users", date: "2026-07-11" }, [confirm(other)]);
      expect(priv && shared && everyone).toBeTruthy();

      const asB = await m.huts.listVisitsForHut(u.b, other);
      expect(asB.map((v) => v.tourTitle).sort()).toEqual(["Gruppentour", "Offene Tour", "Private Tour"]);
      // A sieht die Touren (Gruppe/alle), aber keinen Besuch von B
      expect(await m.huts.listVisitsForHut(u.a, other)).toEqual([]);
      expect(await m.huts.listVisitsForHut(u.c, other)).toEqual([]);
      expect(await m.huts.listVisitsForHut(u.a, studl)).toEqual([]);
      expect((await m.tours.listVisibleTours(u.a)).map((t) => t.title)).toEqual(expect.arrayContaining(["Gruppentour", "Offene Tour"]));
      expect(await m.huts.listOwnVisits(u.a)).toEqual([]);
    });

    it("Huetten einer Tour sieht nur, wer die Tour sehen darf", async () => {
      const tour = (await m.tours.listVisibleTours(u.b)).find((t) => t.title === "Private Tour")!;
      expect((await m.tourHuts.listTourHuts(u.b, tour.id)).map((h) => h.hutRef)).toEqual([other]);
      expect(await m.tourHuts.listTourHuts(u.a, tour.id)).toEqual([]);
      expect(await m.tourHuts.listTourHuts(u.a, "kein-uuid")).toEqual([]);
    });

    it("aendern und loeschen nur der Besitzer; Huette bleibt beim Aendern fest", async () => {
      expect(await m.huts.updateVisit(u.a, own, visit(studl, { notes: "fremd" }))).toEqual({ ok: false, error: "not_found" });
      expect(await m.huts.deleteVisit(u.a, own)).toBe(false);
      const upd = await m.huts.updateVisit(u.b, own, visit(other, { nights: "3", notes: "neu" }));
      expect(upd).toMatchObject({ ok: true, visit: { hutRef: studl, nights: 3, notes: "neu" } });
      expect(await m.huts.getOwnVisit(u.a, own)).toBeNull();
      expect(await m.huts.getOwnVisit(u.b, "kein-uuid")).toBeNull();
    });

    it("Besuch nur mit lesbarer Tour verknuepfen", async () => {
      const priv = (await m.tours.listVisibleTours(u.b)).find((t) => t.title === "Private Tour")!;
      expect(await m.huts.createVisit(u.a, visit(studl, { tourId: priv.id }))).toEqual({ ok: false, error: "tour_forbidden" });
      const open = (await m.tours.listVisibleTours(u.a)).find((t) => t.title === "Offene Tour")!;
      expect((await m.huts.createVisit(u.a, visit(studl, { tourId: open.id }))).ok).toBe(true);
      // der von A verknuepfte Besuch bleibt privat: B sieht ihn trotz gemeinsamer offener Tour nicht
      expect((await m.huts.listVisitsForHut(u.b, studl)).some((v) => v.userId === u.a)).toBe(false);
      expect((await m.huts.listVisitsForHut(u.a, studl)).map((v) => v.userId)).toEqual([u.a]);
    });
  });

  describe("Tour verknuepfen: Besuche erst nach Bestaetigung", () => {
    const w = (hutRef: string, o: Partial<import("@/lib/db/repos/tour-huts").TourHutWrite> = {}): import("@/lib/db/repos/tour-huts").TourHutWrite => ({
      hutRef: hutRef as never,
      kind: "overnight",
      date: null,
      nights: 1,
      createVisit: false,
      ...o,
    });
    let tourId = "";
    const myVisits = async (ref?: string) => (await m.huts.listOwnVisits(u.c)).filter((v) => v.tourId === tourId && (!ref || v.hutRef === ref));

    it("ohne Bestaetigung nur Tour-Huette, kein Besuch", async () => {
      const t = await mkTour(u.c, "Mehrtagestour", { date: "2027-02-10", endDate: "2027-02-12", type: "ski_tour" }, [w(studl, { kind: "stop", nights: 0 }), w(other)]);
      tourId = t!.id;
      expect((await m.tourHuts.listTourHuts(u.c, tourId)).map((h) => [h.hutRef, h.kind])).toEqual([[studl, "stop"], [other, "overnight"]]);
      expect(await myVisits()).toEqual([]);
    });

    it("bestaetigt: Besuch mit Tourdatum, Naechten und Winter-Saison (Skitour)", async () => {
      await m.tours.saveTourWithRelations(u.c, tourId, {
        fields: { title: "Mehrtagestour", date: "2027-02-10", endDate: "2027-02-12", type: "ski_tour" },
        difficulties: [],
        peaks: [],
        huts: [w(studl, { kind: "stop", nights: 0, createVisit: true }), w(other, { nights: 2, date: "2027-02-11", createVisit: true })],
      });
      expect(await myVisits(studl)).toMatchObject([{ date: "2027-02-10", nights: 0, kind: "stop", season: "winter" }]);
      expect(await myVisits(other)).toMatchObject([{ date: "2027-02-11", nights: 2, kind: "overnight", season: "winter" }]);
    });

    it("erneutes Speichern aktualisiert statt zu verdoppeln und behaelt Bewertung/Notizen/Saison", async () => {
      const v = (await myVisits(other))[0]!;
      await m.huts.updateVisit(u.c, v.id, visit(other, { date: "2027-02-11", nights: "2", rating: "4", notes: "toll", season: "summer", tourId }));
      await m.tours.saveTourWithRelations(u.c, tourId, {
        fields: { title: "Mehrtagestour" },
        difficulties: [],
        peaks: [],
        huts: [w(studl, { kind: "stop", nights: 0, createVisit: true }), w(other, { nights: 3, date: "2027-02-11", createVisit: true })],
      });
      const all = await myVisits();
      expect(all).toHaveLength(2);
      expect((await myVisits(other))[0]).toMatchObject({ id: v.id, nights: 3, rating: 4, notes: "toll", season: "summer" });
    });

    it("Huette entfernt: Besuch ohne Inhalt wird geloescht, mit Notiz nur von der Tour geloest", async () => {
      await m.tours.saveTourWithRelations(u.c, tourId, {
        fields: { title: "Mehrtagestour" },
        difficulties: [],
        peaks: [],
        huts: [],
      });
      expect(await myVisits()).toEqual([]);
      const all = await m.huts.listOwnVisits(u.c);
      expect(all.find((v) => v.hutRef === studl)).toBeUndefined();
      expect(all.find((v) => v.hutRef === other)).toMatchObject({ tourId: null, notes: "toll" });
    });

    it("Huetten ohne `huts` im Aufruf bleiben unveraendert; Tour loeschen laesst Besuche bestehen", async () => {
      await m.tours.saveTourWithRelations(u.c, tourId, { fields: { title: "Mehrtagestour" }, difficulties: [], peaks: [], huts: [w(studl, { createVisit: true })] });
      await m.tours.saveTourWithRelations(u.c, tourId, { fields: { title: "Umbenannt" }, difficulties: [], peaks: [] });
      expect(await m.tourHuts.listTourHuts(u.c, tourId)).toHaveLength(1);
      expect(await myVisits(studl)).toHaveLength(1);
      expect(await m.tours.deleteTour(u.c, tourId)).toBe(true);
      const left = (await m.huts.listOwnVisits(u.c)).filter((v) => v.hutRef === studl);
      expect(left).toHaveLength(1);
      expect(left[0]!.tourId).toBeNull();
    });

    it("Formular-Startwerte spiegeln vorhandene Besuche", async () => {
      const t = await mkTour(u.c, "Formular", { date: "2026-08-01" }, [w(studl, { createVisit: true, date: "2026-08-02", nights: 2 }), w(other)]);
      const drafts = await m.tourHuts.listTourHutDrafts(u.c, t!.id);
      expect(drafts).toMatchObject([
        { hutRef: studl, date: "2026-08-02", nights: 2, createVisit: true },
        { hutRef: other, createVisit: false, nights: 1 },
      ]);
    });
  });

  describe("Korrekturen (Overrides)", () => {
    it("setzen, anwenden, ueberschreiben, entfernen; ungueltige Werte und unbekannte Huetten abgelehnt", async () => {
      const base = await m.huts.getHutView(u.a, studl);
      expect(await m.huts.setOverride(u.a, studl, "phone", "+43 4876 8209")).toBe(true);
      expect(await m.huts.setOverride(u.b, studl, "notes", "Winterraum offen")).toBe(true);
      expect(await m.huts.setOverride(u.a, studl, "ele", "2810")).toBe(true);
      expect(await m.huts.setOverride(u.a, studl, "ele", "hoch")).toBe(false);
      expect(await m.huts.setOverride(u.a, "hutres:99999999", "phone", "1")).toBe(false);
      const v = await m.huts.getHutView(u.a, studl);
      expect(v).toMatchObject({ phone: "+43 4876 8209", ele: 2810 });
      expect(v!.notes).toBeUndefined();
      expect(v!.overridden!.sort()).toEqual(["ele", "phone"]);
      expect(v!.lat).toBe(base!.lat);
      // Katalog-Eintrag selbst bleibt unveraendert
      expect(m.catalog.getCatalogHut(studl)!.ele).toBe(base!.ele);
      // ueberschreiben (kein Duplikat)
      await m.huts.setOverride(u.a, studl, "phone", "+43 111");
      expect((await m.huts.listOverridesForHut(u.a, studl)).filter((o) => o.field === "phone")).toHaveLength(1);
      expect((await m.huts.getHutView(u.a, studl))!.phone).toBe("+43 111");
      // Namenskorrektur wirkt in Listen (nur fuer A)
      await m.huts.setOverride(u.a, studl, "name", "Stüdlhütte (neu)");
      expect((await m.huts.resolveHutNames(u.a, [studl])).get(studl)).toBe("Stüdlhütte (neu)");
      expect((await m.huts.listHutViews(u.a)).find((x) => x.ref === studl)!.name).toBe("Stüdlhütte (neu)");
      // entfernen
      expect(await m.huts.setOverride(u.a, studl, "phone", "")).toBe(true);
      expect((await m.huts.getHutView(u.a, studl))!.phone).toBe(base!.phone);
    });

    it("Korrektur von A wirkt nicht fuer B (Detail, Liste, Namen, Suche, Laden)", async () => {
      const base = m.catalog.getCatalogHut(studl)!;
      const asB = await m.huts.getHutView(u.b, studl);
      expect(asB).toMatchObject({ name: base.name, ele: base.ele });
      expect(asB!.overridden).toEqual(["notes"]); // nur Bens eigene Notiz
      expect(asB!.notes).toBe("Winterraum offen");
      expect((await m.huts.listHutViews(u.b)).find((x) => x.ref === studl)!.name).toBe(base.name);
      expect((await m.huts.resolveHutNames(u.b, [studl])).get(studl)).toBe(base.name);
      expect((await m.huts.searchHutViews(u.b, "Stüdlhütte", 5)).find((x) => x.ref === studl)!.ele).toBe(base.ele);
      expect([...(await m.huts.loadOverrides(u.b)).get(studl)!.keys()]).toEqual(["notes"]);
      expect(await m.huts.listOverridesForHut(u.b, studl)).toHaveLength(1);
      // dritter Nutzer sieht gar keine Korrekturen
      expect((await m.huts.getHutView(u.c, studl))!.overridden).toBeUndefined();
      // B kann Korrektur von A weder ueberschreiben noch entfernen
      await m.huts.setOverride(u.b, studl, "ele", "1000");
      await m.huts.setOverride(u.b, studl, "ele", "");
      expect((await m.huts.getHutView(u.a, studl))!.ele).toBe(2810);
    });

    it("ueberleben einen Neuaufbau des Katalogs (haengen nur an der Referenz)", async () => {
      // Der Katalog wird aus Datei neu gebaut; Korrekturen liegen in der DB und greifen ueber die stabile Referenz.
      const { fromRaw, toRaw } = await import("@/lib/huts-merge");
      // Katalog-Eintrag durch die Dateiserialisierung schicken (wie beim Neuaufbau): Referenz bleibt gleich.
      const rebuilt = [fromRaw(toRaw(m.catalog.searchCatalogHuts("Stüdlhütte", 1)[0]!))];
      expect(rebuilt[0]!.ref).toBe(studl);
      const { applyOverrides } = await import("@/lib/hut-utils");
      const overrides = (await m.huts.loadOverrides(u.a, [studl])).get(studl);
      expect(applyOverrides(rebuilt[0]! as never, overrides)).toMatchObject({ ele: 2810 });
    });
  });

  describe("Huettenbuch und Export", () => {
    it("Kennzahlen und Namen der Lieblingshuette", async () => {
      const book = await m.huts.getHutBook(u.b);
      expect(book.stats.visits).toBeGreaterThanOrEqual(4);
      expect(book.stats.favorite).toBeTruthy();
      expect(book.names.get(book.stats.favorite!.hutRef)).toBeTruthy();
      expect((await m.huts.getHutBook(u.a)).stats.visits).toBe(1);
    });

    it("Export enthaelt nur eigene Besuche, mit Namen, Gebirge und Tourtitel", async () => {
      const rowsB = await m.huts.listVisitsForExport(u.b);
      expect(rowsB.every((r) => r.visit.userId === u.b)).toBe(true);
      expect(rowsB.map((r) => r.tourTitle).filter(Boolean).sort()).toEqual(["Gruppentour", "Offene Tour", "Private Tour"]);
      // Korrekturen im Export: nur die des Exportierenden (B hat keine Namens-/Hoehenkorrektur)
      expect(rowsB.find((r) => r.visit.hutRef === studl)).toMatchObject({ hutName: m.catalog.getCatalogHut(studl)!.name, ele: m.catalog.getCatalogHut(studl)!.ele });
      const rowsA = await m.huts.listVisitsForExport(u.a);
      expect(rowsA).toHaveLength(1);
      expect(rowsA[0]!.tourTitle).toBe("Offene Tour");
      expect(rowsA[0]).toMatchObject({ hutName: "Stüdlhütte (neu)", ele: 2810 });
      const { hutVisitsToCsv } = await import("@/lib/hut-csv");
      const csv = hutVisitsToCsv(rowsB);
      expect(csv.startsWith("﻿")).toBe(true);
      expect(csv).not.toContain("Anna");
    });
  });
});
