/**
 * Integrationstests gegen eine echte PostGIS-Datenbank.
 * Laufen nur, wenn TEST_DATABASE_URL gesetzt ist (eigene, leere DB – wird geleert!), z. B.:
 *   docker exec tourenbuch-db-1 createdb -U tourenbuch tourenbuch_test
 *   TEST_DATABASE_URL=postgres://tourenbuch:tourenbuch@localhost:5433/tourenbuch_test npm test
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Datenbank (Integration)", () => {
  // Module erst nach Setzen von DATABASE_URL laden.
  let m: {
    db: typeof import("@/lib/db");
    schema: typeof import("@/lib/db/schema");
    tours: typeof import("@/lib/db/repos/tours");
    invites: typeof import("@/lib/db/repos/invites");
    queue: typeof import("@/lib/jobs/queue");
    runner: typeof import("@/lib/jobs/runner");
  };
  const ids = { a: "", b: "", c: "" };
  const tourIds = { private: "", shared: "", allUsers: "", companion: "", inSharedList: "", inPrivateList: "" };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe(
      "truncate users, invites, tours, jobs restart identity cascade",
    );
    await client.end();

    m = {
      db: await import("@/lib/db"),
      schema: await import("@/lib/db/schema"),
      tours: await import("@/lib/db/repos/tours"),
      invites: await import("@/lib/db/repos/invites"),
      queue: await import("@/lib/jobs/queue"),
      runner: await import("@/lib/jobs/runner"),
    };
    const { db } = m.db;
    const s = m.schema;

    const [a, b, c] = await db
      .insert(s.users)
      .values([{ email: "a@test.local" }, { email: "b@test.local" }, { email: "c@test.local" }])
      .returning();
    Object.assign(ids, { a: a.id, b: b.id, c: c.id });
    const mk = (title: string, visibility: "private" | "all_users") =>
      m.tours.createTour(ids.b, { title, visibility, date: "2026-07-01", status: "done" });
    tourIds.private = (await mk("B privat", "private")).id;
    tourIds.shared = (await mk("B an A geteilt", "private")).id;
    tourIds.allUsers = (await mk("B fuer alle", "all_users")).id;
    tourIds.companion = (await mk("B mit A als Begleitung", "private")).id;
    tourIds.inSharedList = (await mk("B in geteilter Liste", "private")).id;
    tourIds.inPrivateList = (await mk("B in privater Liste", "private")).id;
    await db.insert(s.tourUserShares).values({ tourId: tourIds.shared, userId: ids.a, createdBy: ids.b });
    await db.insert(s.tourCompanions).values([
      { tourId: tourIds.companion, userId: ids.a },
      { tourId: tourIds.private, name: "Freitext ohne Zugriff" },
    ]);
    const [shared, priv] = await db
      .insert(s.tourLists)
      .values([
        { ownerId: ids.b, name: "Geteilt" },
        { ownerId: ids.b, name: "Privat" },
      ])
      .returning();
    await db.insert(s.listUserShares).values({ listId: shared!.id, userId: ids.a, createdBy: ids.b });
    await db.insert(s.tourListItems).values([
      { listId: shared!.id, tourId: tourIds.inSharedList },
      { listId: priv!.id, tourId: tourIds.inPrivateList },
    ]);
  });

  afterAll(async () => {
    if (m) await m.db.sqlClient.end();
  });

  it("listVisibleTours wendet die Sichtbarkeitsregeln an", async () => {
    const titlesFor = async (userId: string, filters = {}) =>
      (await m.tours.listVisibleTours(userId, filters)).map((t) => t.title).sort();

    expect(await titlesFor(ids.a)).toEqual(["B an A geteilt", "B fuer alle", "B in geteilter Liste", "B mit A als Begleitung"].sort());
    expect(await titlesFor(ids.c)).toEqual(["B fuer alle"]);
    expect(await titlesFor(ids.b)).toHaveLength(6);
    expect(await titlesFor(ids.b, { tab: "shared" })).toEqual([]);
    expect(await titlesFor(ids.a, { tab: "done" })).toEqual([]);
    expect(await titlesFor(ids.a, { tab: "shared" })).toHaveLength(4);
    expect(await titlesFor(ids.a, { search: "alle" })).toEqual(["B fuer alle"]);
  });

  it("getTourForUser: A sieht private Tour von B nicht, Freigabe greift", async () => {
    expect(await m.tours.getTourForUser(ids.a, tourIds.private)).toBeNull();
    expect(await m.tours.getTourForUser(ids.a, tourIds.inPrivateList)).toBeNull();
    const shared = await m.tours.getTourForUser(ids.a, tourIds.shared);
    expect(shared?.tour.title).toBe("B an A geteilt");
    expect(shared?.canEdit).toBe(false);
    expect((await m.tours.getTourForUser(ids.b, tourIds.private))?.canEdit).toBe(true);
    expect(await m.tours.getTourForUser(ids.a, "keine-uuid")).toBeNull();
  });

  it("nur der Besitzer darf aendern/loeschen", async () => {
    expect(await m.tours.updateTour(ids.a, tourIds.allUsers, { title: "gehackt" })).toBeNull();
    expect(await m.tours.deleteTour(ids.a, tourIds.allUsers)).toBe(false);
    expect((await m.tours.updateTour(ids.b, tourIds.allUsers, { notes: "ok" }))?.notes).toBe("ok");
  });

  it("SQL-Regel und pure Regel stimmen ueberein", async () => {
    const { canReadTour } = await import("@/lib/authz");
    for (const userId of [ids.a, ids.b, ids.c]) {
      for (const tourId of Object.values(tourIds)) {
        const info = await m.tours.getTourAccessInfo(tourId);
        const sqlResult = (await m.tours.getTourForUser(userId, tourId)) !== null;
        expect(sqlResult, `${userId} / ${tourId}`).toBe(canReadTour(userId, info!));
      }
    }
  });

  it("PostGIS-Spalten: Track und Startpunkt round-trip", async () => {
    const track: [number, number][] = [
      [12.6945, 47.0742],
      [12.7, 47.08],
      [12.71, 47.09],
    ];
    const t = await m.tours.createTour(ids.a, { title: "Mit Track", track, startPoint: track[0] });
    const got = await m.tours.getTourForUser(ids.a, t.id);
    expect(got?.tour.track).toEqual(track);
    expect(got?.tour.startPoint).toEqual(track[0]);
  });

  it("Einladungen: offen, einmalig verbrauchbar, widerrufbar", async () => {
    const inv = m.invites;
    await inv.insertInvite({ email: "Neu@Test.local", token: "tok-1", invitedBy: ids.a });
    expect((await inv.findOpenInviteByToken("tok-1"))?.email).toBe("neu@test.local");
    expect(await inv.findOpenInviteByToken("falsch")).toBeNull();
    expect(await inv.hasOpenInviteForEmail("NEU@test.local")).toBe(true);
    expect(await inv.consumeInvitesForEmail("neu@test.local")).toBe(true);
    expect(await inv.consumeInvitesForEmail("neu@test.local")).toBe(false);
    expect(await inv.findOpenInviteByToken("tok-1")).toBeNull();

    const row = await inv.insertInvite({ email: "weg@test.local", token: "tok-2", invitedBy: ids.a });
    expect((await inv.listOpenInvites()).map((i) => i.email)).toContain("weg@test.local");
    expect(await inv.revokeInvite(row.id)).toBe(true);
    expect(await inv.hasOpenInviteForEmail("weg@test.local")).toBe(false);
    expect(await inv.consumeInvitesForEmail("weg@test.local")).toBe(false);
  });

  it("Job-Queue: dedupe, claim, retry mit Backoff, Runner", async () => {
    const q = m.queue;
    const id = await q.enqueueJob("system.noop", { note: "x" }, { dedupeKey: "k1", maxAttempts: 2 });
    expect(id).toBeTruthy();
    expect(await q.enqueueJob("system.noop", {}, { dedupeKey: "k1" })).toBeNull();

    const [job] = await q.claimJobs(10);
    expect(job.id).toBe(id);
    expect(job.state).toBe("running");
    expect(job.attempts).toBe(1);
    expect(await q.claimJobs(10)).toEqual([]);

    expect(await q.failJob(job, new Error("kaputt"))).toBe("retry");
    expect(await q.claimJobs(10)).toEqual([]); // run_after liegt in der Zukunft

    await m.db.db.update(m.schema.jobs).set({ runAfter: new Date(0) });
    const [again] = await q.claimJobs(10);
    expect(again.attempts).toBe(2);
    expect(await q.failJob(again, new Error("wieder"))).toBe("failed");

    await q.enqueueJob("system.noop", {});
    await q.enqueueJob("gibt.es.nicht" as "system.noop", {}, { maxAttempts: 1 });
    const summary = await m.runner.runJobs({ timeBudgetMs: 5_000 });
    expect(summary).toMatchObject({ claimed: 2, done: 1, failed: 1 });
  });

  it("Job-Queue: haengende Jobs, Lock-Besitz", async () => {
    const q = m.queue;
    const { eq } = await import("drizzle-orm");
    await m.db.db.delete(m.schema.jobs);
    const stale = new Date(Date.now() - 60 * 60 * 1000);

    // Haengender Job mit Restversuchen: neu vergeben; alter Claimer darf ihn nicht mehr abschliessen
    const id = (await q.enqueueJob("system.noop", {}, { maxAttempts: 3 }))!;
    const [first] = await q.claimJobs(10);
    await m.db.db.update(m.schema.jobs).set({ lockedAt: stale }).where(eq(m.schema.jobs.id, id));
    const [second] = await q.claimJobs(10);
    expect(second.id).toBe(id);
    expect(second.attempts).toBe(2);
    expect(await q.completeJob(first)).toBe(false);
    expect(await q.failJob(first, new Error("alt"))).toBe("lost");
    expect(await q.completeJob(second)).toBe(true);
    expect(await q.completeJob(second)).toBe(false);

    // Haengender Job ohne Restversuche: failed statt erneut vergeben
    const id2 = (await q.enqueueJob("system.noop", {}, { maxAttempts: 1 }))!;
    await q.claimJobs(10);
    await m.db.db.update(m.schema.jobs).set({ lockedAt: stale }).where(eq(m.schema.jobs.id, id2));
    expect(await q.claimJobs(10)).toEqual([]);
    const [row] = await m.db.db.select().from(m.schema.jobs).where(eq(m.schema.jobs.id, id2));
    expect(row!.state).toBe("failed");
    expect(row!.lastError).toMatch(/Lock verwaist/);
  });
});
