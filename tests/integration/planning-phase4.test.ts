/**
 * Integrationstests Phase 4: Gruppen, Teilen, Teilnehmer, Packliste, Wunschliste,
 * "als gemacht markieren" (Plan vs. Ist), Karte, .ics-Abfragen. Laufen nur mit TEST_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Gruppen, Teilen und Planung (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    tours: typeof import("@/lib/db/repos/tours");
    groups: typeof import("@/lib/db/repos/groups");
    participants: typeof import("@/lib/db/repos/participants");
    checklist: typeof import("@/lib/db/repos/checklist");
    wishlist: typeof import("@/lib/db/repos/wishlist");
  };
  const u = { a: "", b: "", c: "" };

  const visible = async (userId: string) => (await m.tours.listVisibleTours(userId)).map((t) => t.title).sort();
  const mk = (owner: string, title: string, fields: Record<string, unknown> = {}, shareGroupIds?: string[]) =>
    m.tours.saveTourWithRelations(owner, null, {
      fields: { title, status: "planned", date: "2026-08-15", ...fields },
      difficulties: [],
      peaks: [],
      shareGroupIds,
    });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, groups, tours, routes, jobs restart identity cascade");
    await client.end();
    m = {
      schema: await import("@/lib/db/schema"),
      db: await import("@/lib/db"),
      tours: await import("@/lib/db/repos/tours"),
      groups: await import("@/lib/db/repos/groups"),
      participants: await import("@/lib/db/repos/participants"),
      checklist: await import("@/lib/db/repos/checklist"),
      wishlist: await import("@/lib/db/repos/wishlist"),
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
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  describe("Gruppen", () => {
    let gid = "";

    it("Ersteller wird Owner; Gruppe nur fuer Mitglieder sichtbar", async () => {
      gid = (await m.groups.createGroup(u.a, "  Bergfreunde ", "Sonntags")).id;
      const mine = await m.groups.listGroupsForUser(u.a);
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ name: "Bergfreunde", description: "Sonntags", myRole: "owner" });
      expect(mine[0]!.members.map((x) => [x.name, x.role])).toEqual([["Anna", "owner"]]);
      expect(await m.groups.listGroupsForUser(u.b)).toEqual([]);
    });

    it("Mitglieder nur per E-Mail und nur bestehende Nutzer; nur der Owner verwaltet", async () => {
      expect(await m.groups.addMemberByEmail(u.a, gid, "unbekannt@test.local")).toMatchObject({ ok: false });
      expect(await m.groups.addMemberByEmail(u.b, gid, "c@test.local")).toMatchObject({ ok: false }); // Nicht-Mitglied
      expect(await m.groups.addMemberByEmail(u.a, gid, " B@Test.local ")).toEqual({ ok: true });
      expect(await m.groups.addMemberByEmail(u.a, gid, "b@test.local")).toMatchObject({ ok: false }); // schon Mitglied
      expect(await m.groups.addMemberByEmail(u.b, gid, "c@test.local")).toMatchObject({ ok: false }); // Mitglied, nicht Owner
      expect((await m.groups.listGroupsForUser(u.b))[0]).toMatchObject({ myRole: "member" });
      expect(await m.groups.renameGroup(u.b, gid, "Gekapert")).toMatchObject({ ok: false });
      expect(await m.groups.renameGroup(u.a, gid, "Alpenfreunde")).toEqual({ ok: true });
      expect((await m.groups.listGroupsForUser(u.a))[0]!.name).toBe("Alpenfreunde");
      expect(await m.groups.removeMember(u.b, gid, u.a)).toMatchObject({ ok: false });
      expect(await m.groups.removeMember(u.a, gid, u.a)).toMatchObject({ ok: false }); // Owner nicht entfernbar
    });

    it("Owner kann nicht verlassen, Mitglied schon; Owner loescht, Fremde nicht", async () => {
      expect(await m.groups.leaveGroup(u.a, gid)).toMatchObject({ ok: false });
      expect(await m.groups.leaveGroup(u.c, gid)).toMatchObject({ ok: false });
      expect(await m.groups.leaveGroup(u.b, gid)).toEqual({ ok: true });
      expect(await m.groups.listGroupsForUser(u.b)).toEqual([]);
      expect(await m.groups.deleteGroup(u.b, gid)).toMatchObject({ ok: false });
      expect(await m.groups.deleteGroup(u.a, gid)).toEqual({ ok: true });
      expect(await m.groups.listGroupsForUser(u.a)).toEqual([]);
    });
  });

  describe("Teilen", () => {
    let g1 = "";
    let g2 = "";

    it("A sieht private Tour von B nicht; Gruppenfreigabe greift nur fuer Mitglieder", async () => {
      g1 = (await m.groups.createGroup(u.b, "Gruppe 1")).id;
      g2 = (await m.groups.createGroup(u.c, "Gruppe 2")).id; // B ist hier nicht Mitglied
      await m.groups.addMemberByEmail(u.b, g1, "a@test.local");
      await m.groups.addMemberByEmail(u.c, g2, "a@test.local");

      const priv = await mk(u.b, "Privat");
      const shared = await mk(u.b, "Gruppentour", { visibility: "groups" }, [g1, g2]);
      const sharedOther = await mk(u.b, "Nur fremde Gruppe", { visibility: "groups" }, [g2]);
      const everyone = await mk(u.b, "Fuer alle", { visibility: "all_users" });
      const hidden = await mk(u.b, "Gruppe ohne Auswahl", { visibility: "groups" }, []);

      expect(await visible(u.b)).toEqual(["Fuer alle", "Gruppe ohne Auswahl", "Gruppentour", "Nur fremde Gruppe", "Privat"]);
      // A: Mitglied von g1 (Gruppe von B) und g2 (fremde Gruppe)
      expect(await visible(u.a)).toEqual(["Fuer alle", "Gruppentour"]);
      expect(await m.tours.getTourForUser(u.a, priv!.id)).toBeNull();
      expect(await m.tours.getTourForUser(u.a, hidden!.id)).toBeNull();
      expect(await m.tours.getTourForUser(u.a, sharedOther!.id)).toBeNull();
      expect((await m.tours.getTourForUser(u.a, shared!.id))!.canEdit).toBe(false);
      expect((await m.tours.getTourForUser(u.a, everyone!.id))!.isOwner).toBe(false);
      // C: nicht in g1 -> sieht nur "alle"
      expect(await visible(u.c)).toEqual(["Fuer alle"]);

      // Freigabe nur in eigene Gruppen: g2 gehoert nicht zu B und wird verworfen
      expect(await m.tours.getOwnTourShareGroupIds(u.b, shared!.id)).toEqual([g1]);
      expect(await m.tours.getOwnTourShareGroupIds(u.b, sharedOther!.id)).toEqual([]);
      // Gruppennamen fremder Gruppen bleiben fuer Betrachter verborgen
      expect((await m.tours.getTourShareGroups(u.a, shared!.id)).map((g) => g.name)).toEqual(["Gruppe 1"]);
      expect(await m.tours.getTourShareGroups(u.c, shared!.id)).toEqual([]);
    });

    it("nur der Besitzer aendert Freigaben; Aenderung wirkt sofort", async () => {
      const t = (await m.tours.listVisibleTours(u.b)).find((x) => x.title === "Gruppentour")!;
      const denied = await m.tours.saveTourWithRelations(u.a, t.id, {
        fields: { title: "Gehackt", visibility: "all_users" },
        difficulties: [],
        peaks: [],
        shareGroupIds: [],
      });
      expect(denied).toBeNull();
      expect(await m.tours.getOwnTourShareGroupIds(u.b, t.id)).toEqual([g1]);

      await m.tours.saveTourWithRelations(u.b, t.id, { fields: { title: "Gruppentour", visibility: "private" }, difficulties: [], peaks: [] });
      expect(await visible(u.a)).toEqual(["Fuer alle"]);
      // shareGroupIds undefined -> Freigaben bleiben; wieder auf groups -> sichtbar
      await m.tours.saveTourWithRelations(u.b, t.id, { fields: { title: "Gruppentour", visibility: "groups" }, difficulties: [], peaks: [] });
      expect(await visible(u.a)).toEqual(["Fuer alle", "Gruppentour"]);
    });

    it("Gruppe verlassen/Mitglied entfernen entzieht Zugriff; Loeschen der Gruppe ebenso", async () => {
      expect(await m.groups.leaveGroup(u.a, g1)).toEqual({ ok: true });
      expect(await visible(u.a)).toEqual(["Fuer alle"]);
      await m.groups.addMemberByEmail(u.b, g1, "a@test.local");
      expect(await visible(u.a)).toEqual(["Fuer alle", "Gruppentour"]);
      expect(await m.groups.removeMember(u.b, g1, u.a)).toEqual({ ok: true });
      expect(await visible(u.a)).toEqual(["Fuer alle"]);

      // Wer die Gruppe verlaesst, entzieht seine eigenen Freigaben an sie
      await m.groups.addMemberByEmail(u.b, g1, "c@test.local");
      const own = await mk(u.c, "Von C geteilt", { visibility: "groups" }, [g1]);
      expect(await m.tours.getOwnTourShareGroupIds(u.c, own!.id)).toEqual([g1]);
      expect(await visible(u.b)).toContain("Von C geteilt");
      await m.groups.leaveGroup(u.c, g1);
      expect(await m.tours.getOwnTourShareGroupIds(u.c, own!.id)).toEqual([]);
      expect(await visible(u.b)).not.toContain("Von C geteilt");

      await m.groups.addMemberByEmail(u.b, g1, "a@test.local");
      expect(await visible(u.a)).toContain("Gruppentour");
      await m.groups.deleteGroup(u.b, g1);
      expect(await visible(u.a)).not.toContain("Gruppentour");
    });
  });

  describe("Teilnehmer", () => {
    let tourId = "";

    it("Einladen nur durch den Besitzer; Eingeladene sehen die private Tour", async () => {
      const t = await mk(u.a, "Gemeinsam planen");
      tourId = t!.id;
      expect(await m.tours.getTourForUser(u.b, tourId)).toBeNull();
      expect(await m.participants.inviteParticipant(u.b, tourId, u.c)).toMatchObject({ ok: false });
      expect(await m.participants.inviteParticipant(u.a, tourId, u.a)).toMatchObject({ ok: false });
      expect(await m.participants.inviteParticipant(u.a, tourId, u.b)).toEqual({ ok: true });
      expect(await m.participants.inviteParticipant(u.a, tourId, u.b)).toEqual({ ok: true }); // idempotent
      expect(await m.tours.getTourForUser(u.b, tourId)).not.toBeNull();
      expect(await m.tours.getTourForUser(u.c, tourId)).toBeNull();
      const list = await m.participants.listParticipants(u.b, tourId);
      expect(list.map((p) => [p.name, p.status])).toEqual([["Ben", "invited"]]);
      expect(await m.participants.listParticipants(u.c, tourId)).toEqual([]);
      expect((await m.participants.listInvitableUsers(u.a, tourId)).map((x) => x.name)).toEqual(["Cara"]);
      expect(await m.participants.listInvitableUsers(u.b, tourId)).toEqual([]);
      expect(await m.participants.countOpenInvitations(u.b)).toBe(1);
    });

    it("Zu-/Absage nur fuer sich selbst und nur wenn eingeladen", async () => {
      expect(await m.participants.respondToInvitation(u.c, tourId, "accepted")).toMatchObject({ ok: false });
      expect(await m.participants.respondToInvitation(u.b, tourId, "invited" as never)).toMatchObject({ ok: false });
      expect(await m.participants.respondToInvitation(u.b, tourId, "accepted")).toEqual({ ok: true });
      const [p] = await m.participants.listParticipants(u.a, tourId);
      expect(p).toMatchObject({ status: "accepted" });
      expect(p!.respondedAt).toBeInstanceOf(Date);
      expect(await m.participants.countOpenInvitations(u.b)).toBe(0);
      await m.participants.respondToInvitation(u.b, tourId, "maybe");
      expect((await m.participants.listParticipants(u.a, tourId))[0]!.status).toBe("maybe");
    });

    it("nur der Besitzer entfernt; danach ist der Zugriff weg", async () => {
      await m.participants.removeParticipant(u.c, tourId, u.b);
      expect(await m.participants.listParticipants(u.a, tourId)).toHaveLength(1);
      await m.participants.removeParticipant(u.b, tourId, u.b);
      expect(await m.participants.listParticipants(u.a, tourId)).toHaveLength(1);
      await m.participants.removeParticipant(u.a, tourId, u.b);
      expect(await m.participants.listParticipants(u.a, tourId)).toHaveLength(0);
      expect(await m.tours.getTourForUser(u.b, tourId)).toBeNull();
    });
  });

  describe("Packliste", () => {
    let tourId = "";

    it("Besitzer und Teilnehmer bearbeiten, Lesende und Fremde nicht", async () => {
      const t = await mk(u.a, "Mit Packliste", { visibility: "all_users", type: "alpine" });
      tourId = t!.id;
      expect(await m.checklist.addChecklistItem(u.a, tourId, "  Stirnlampe  ")).toEqual({ ok: true });
      expect(await m.checklist.addChecklistItem(u.a, tourId, "   ")).toMatchObject({ ok: false });
      // Leser (all_users, aber nicht Teilnehmer)
      expect(await m.checklist.addChecklistItem(u.b, tourId, "Fremdes")).toMatchObject({ ok: false });
      const [item] = await m.checklist.listChecklist(u.b, tourId);
      expect(item!.text).toBe("Stirnlampe");
      expect(await m.checklist.setChecklistItemDone(u.b, item!.id, true)).toMatchObject({ ok: false });
      expect(await m.checklist.deleteChecklistItem(u.c, item!.id)).toMatchObject({ ok: false });

      await m.participants.inviteParticipant(u.a, tourId, u.b);
      expect(await m.checklist.setChecklistItemDone(u.b, item!.id, true)).toEqual({ ok: true });
      expect((await m.checklist.listChecklist(u.a, tourId))[0]!.done).toBe(true);
      await m.participants.respondToInvitation(u.b, tourId, "declined");
      expect(await m.checklist.setChecklistItemDone(u.b, item!.id, false)).toMatchObject({ ok: false });
    });

    it("private Packliste ist fuer Fremde unsichtbar", async () => {
      const t = await mk(u.a, "Private Liste");
      await m.checklist.addChecklistItem(u.a, t!.id, "Geheim");
      expect(await m.checklist.listChecklist(u.c, t!.id)).toEqual([]);
    });

    it("Vorlage ergaenzt nur fehlende Punkte und ist idempotent", async () => {
      const first = await m.checklist.applyChecklistTemplate(u.a, tourId);
      expect(first).toMatchObject({ ok: true });
      const n = (await m.checklist.listChecklist(u.a, tourId)).length;
      expect(n).toBeGreaterThan(5);
      const texts = (await m.checklist.listChecklist(u.a, tourId)).map((i) => i.text);
      expect(texts.filter((t) => t === "Stirnlampe")).toHaveLength(1);
      expect(texts).toContain("Steigeisen");
      expect(await m.checklist.applyChecklistTemplate(u.a, tourId)).toEqual({ ok: true, added: 0 });
      expect(await m.checklist.applyChecklistTemplate(u.c, tourId)).toMatchObject({ ok: false });
    });
  });

  describe("Als gemacht markieren", () => {
    it("friert Plan-Werte ein, uebernimmt Ist-Werte, nur Besitzer, nur geplant", async () => {
      const t = await mk(u.a, "Plan Gipfel", { distanceM: 12000, ascentM: 1000, durationS: 18000, maxAltM: 2500, endDate: null });
      const id = t!.id;
      expect(await m.tours.markTourDone(u.b, id, {})).toBeNull();
      const done = await m.tours.markTourDone(u.a, id, { date: "2026-08-16", distanceM: 13500, ascentM: 1100 });
      expect(done).toMatchObject({ status: "done", date: "2026-08-16", distanceM: 13500, ascentM: 1100, durationS: 18000, maxAltM: 2500 });
      expect(done!.plan).toEqual({ date: "2026-08-15", endDate: null, distanceM: 12000, ascentM: 1000, descentM: null, durationS: 18000, maxAltM: 2500 });
      // erneut: nicht mehr geplant
      expect(await m.tours.markTourDone(u.a, id, { distanceM: 1 })).toBeNull();
      expect((await m.tours.getTourForUser(u.a, id))!.tour.plan!.distanceM).toBe(12000);
    });

    it("Statuswechsel ueber das Formular behaelt vorhandenen Plan (planSnapshot-Pfad)", async () => {
      const t = await mk(u.a, "Aus Formular", { distanceM: 5000 });
      const row = await m.tours.markTourDone(u.a, t!.id);
      expect(row!.plan!.distanceM).toBe(5000);
      expect(row!.distanceM).toBe(5000);
    });

    it("nicht lesbare/ungueltige IDs liefern null", async () => {
      expect(await m.tours.markTourDone(u.a, "kaputt")).toBeNull();
      expect(await m.tours.markTourDone(u.a, "11111111-1111-4111-8111-111111111111")).toBeNull();
    });
  });

  describe("Wunschliste", () => {
    it("ist persoenlich und laesst sich in eine geplante Tour umwandeln", async () => {
      const w = await m.wishlist.addWish(u.a, { title: "Watzmann", peakName: "Watzmann", routeText: "Überschreitung", type: "alpine", sourceUrl: "https://example.org/w", priority: 1 });
      expect((await m.wishlist.listWishes(u.a)).map((x) => x.title)).toContain("Watzmann");
      expect(await m.wishlist.listWishes(u.b)).toEqual([]);
      expect(await m.wishlist.convertWishToTour(u.b, w.id)).toBeNull();
      expect(await m.wishlist.deleteWish(u.b, w.id)).toBe(false);

      const tourId = (await m.wishlist.convertWishToTour(u.a, w.id))!;
      expect(tourId).toBeTruthy();
      const detail = await m.tours.getTourDetail(u.a, tourId);
      expect(detail!.tour).toMatchObject({ title: "Watzmann", status: "planned", type: "alpine", visibility: "private", sourceUrl: "https://example.org/w" });
      expect(detail!.peaks.map((p) => [p.name, p.routeText])).toEqual([["Watzmann", "Überschreitung"]]);
      expect((await m.wishlist.listWishes(u.a)).find((x) => x.id === w.id)!.tourId).toBe(tourId);
      expect(await m.wishlist.convertWishToTour(u.a, w.id)).toBeNull(); // nur einmal
      expect(await m.wishlist.deleteWish(u.a, w.id)).toBe(true);
    });

    it("offene Wuensche stehen vor umgewandelten, nach Prioritaet", async () => {
      await m.wishlist.addWish(u.c, { title: "Niedrig", priority: 3 });
      await m.wishlist.addWish(u.c, { title: "Hoch", priority: 1 });
      const done = await m.wishlist.addWish(u.c, { title: "Schon geplant", priority: 1 });
      await m.wishlist.convertWishToTour(u.c, done.id);
      expect((await m.wishlist.listWishes(u.c)).map((x) => x.title)).toEqual(["Hoch", "Niedrig", "Schon geplant"]);
    });
  });

  describe("Karte und Kalender", () => {
    it("Karte zeigt nur lesbare Touren; Track wird ausgeduennt", async () => {
      const track = Array.from({ length: 1000 }, (_, i) => [11 + i * 1e-4, 47 + i * 1e-4] as [number, number]);
      const t = await mk(u.b, "Mit Track", { status: "done", visibility: "private", track, startPoint: track[0] });
      const mapA = await m.tours.listToursForMap(u.b);
      const mine = mapA.find((x) => x.id === t!.id)!;
      expect(mine.track.length).toBeLessThanOrEqual(m.tours.MAP_TRACK_MAX_POINTS);
      expect(mine.track[0]).toEqual(track[0]);
      expect(mine.track.at(-1)![0]).toBeCloseTo(track.at(-1)![0], 5);
      expect(mine.isOwner).toBe(true);
      expect((await m.tours.listToursForMap(u.a)).some((x) => x.id === t!.id)).toBe(false);
      expect((await m.tours.listToursForMap(u.c)).some((x) => x.id === t!.id)).toBe(false);
    });

    it("thinTrack erhaelt Start und Ende", () => {
      const pts = Array.from({ length: 10 }, (_, i) => [i, i] as [number, number]);
      expect(m.tours.thinTrack(pts, 100)).toHaveLength(10);
      const thin = m.tours.thinTrack(pts, 4);
      expect(thin).toHaveLength(4);
      expect(thin[0]).toEqual([0, 0]);
      expect(thin[3]).toEqual([9, 9]);
    });

    it("Kalender: nur sichtbare geplante Touren mit Datum", async () => {
      const pub = await mk(u.b, "Plan sichtbar", { visibility: "all_users", date: "2026-09-01", startPoint: [11, 47] });
      const priv = await mk(u.b, "Plan geheim", { date: "2026-09-02" });
      await mk(u.b, "Plan ohne Datum", { visibility: "all_users", date: null });
      await mk(u.b, "Schon gemacht", { visibility: "all_users", status: "done", date: "2026-09-03" });
      const titlesFor = async (id: string) => (await m.tours.listPlannedToursForIcs(id)).map((x) => x.title);
      expect(await titlesFor(u.a)).toContain("Plan sichtbar");
      expect(await titlesFor(u.a)).not.toContain("Plan geheim");
      expect(await titlesFor(u.a)).not.toContain("Plan ohne Datum");
      expect(await titlesFor(u.a)).not.toContain("Schon gemacht");
      expect(await titlesFor(u.b)).toContain("Plan geheim");

      expect(await m.tours.getPlannedTourForIcs(u.a, priv!.id)).toBeNull();
      const one = await m.tours.getPlannedTourForIcs(u.a, pub!.id);
      expect(one).toMatchObject({ title: "Plan sichtbar", date: "2026-09-01", ownerName: "Ben" });
      expect(one!.start).toEqual([11, 47]);
      expect(await m.tours.getPlannedTourForIcs(u.b, "kaputt")).toBeNull();
    });
  });
});
