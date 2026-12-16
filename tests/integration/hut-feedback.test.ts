/**
 * Integrationstests Kommentare und Aenderungsvorschlaege: Kommentare fuer alle, Loeschrechte,
 * Vorschlag -> Admin-Uebernahme wirkt global, persoenliche Werte gehen vor. Laufen nur mit TEST_DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Huetten-Feedback (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    huts: typeof import("@/lib/db/repos/huts");
    catalog: typeof import("@/lib/huts");
  };
  const u = { a: "", b: "", admin: "" };
  let hut = "" as import("@/lib/types").HutRef;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, tours, routes, jobs, huts_custom, hut_overrides, hut_patches restart identity cascade");
    await client.end();
    m = {
      schema: await import("@/lib/db/schema"),
      db: await import("@/lib/db"),
      huts: await import("@/lib/db/repos/huts"),
      catalog: await import("@/lib/huts"),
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
    u.admin = rows[2]!.id;
    hut = m.catalog.searchCatalogHuts("Stüdlhütte", 1)[0]!.ref;
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  it("Kommentare: fuer alle sichtbar, loeschen nur Autor oder Admin, Leertext/Unbekanntes abgelehnt", async () => {
    expect(await m.huts.addComment(u.a, hut, "Winterraum offen")).toBe(true);
    expect(await m.huts.addComment(u.a, hut, "   ")).toBe(false);
    expect(await m.huts.addComment(u.a, "hutres:99999999", "x")).toBe(false);
    const list = await m.huts.listComments(hut);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ author: "Anna", body: "Winterraum offen" });
    expect(await m.huts.deleteComment({ id: u.b, isAdmin: false }, list[0]!.id)).toBeNull();
    expect(await m.huts.listComments(hut)).toHaveLength(1);
    expect(await m.huts.deleteComment({ id: u.admin, isAdmin: true }, list[0]!.id)).toBe(hut);
    expect(await m.huts.listComments(hut)).toHaveLength(0);
  });

  it("Vorschlag: nur Katalogfelder, kein Duplikat, unveraenderter Wert abgelehnt", async () => {
    expect(await m.huts.createSuggestion(u.a, hut, "notes", "x", null)).toBe("unknown_hut");
    expect(await m.huts.createSuggestion(u.a, hut, "ele", "hoch", null)).toBe("invalid");
    expect(await m.huts.createSuggestion(u.a, hut, "ele", "", null)).toBe("invalid");
    expect(await m.huts.createSuggestion(u.a, hut, "ele", String(m.catalog.getCatalogHut(hut)!.ele), null)).toBe("unchanged");
    expect(await m.huts.createSuggestion(u.a, hut, "phone", "+43 111", "laut Website")).toBe("ok");
    expect(await m.huts.createSuggestion(u.a, hut, "phone", "+43 222", null)).toBe("duplicate");
    const open = await m.huts.listOpenSuggestions();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ field: "phone", value: "+43 111", author: "Anna", reason: "laut Website" });
    expect(await m.huts.countOpenSuggestions()).toBe(1);
    // wirkt noch nicht
    expect((await m.huts.getHutView(u.b, hut))!.phone).toBe(m.catalog.getCatalogHut(hut)!.phone);
  });

  it("Uebernahme wirkt fuer alle, persoenlicher Wert geht vor, Ablehnung aendert nichts", async () => {
    const [s] = await m.huts.listOpenSuggestions();
    expect(await m.huts.acceptSuggestion(u.admin, s!.id)).toBe(hut);
    expect(await m.huts.acceptSuggestion(u.admin, s!.id)).toBeNull(); // schon entschieden
    expect((await m.huts.getHutView(u.b, hut))!.phone).toBe("+43 111");
    expect((await m.huts.listHutViews(u.b)).find((x) => x.ref === hut)!.phone).toBe("+43 111");
    await m.huts.setOverride(u.b, hut, "phone", "+43 999");
    expect((await m.huts.getHutView(u.b, hut))!.phone).toBe("+43 999");
    expect((await m.huts.getHutView(u.a, hut))!.phone).toBe("+43 111");
    expect(await m.huts.createSuggestion(u.b, hut, "beds", "77", null)).toBe("ok");
    const [r] = await m.huts.listOpenSuggestions();
    expect(await m.huts.rejectSuggestion(u.admin, r!.id)).toBe(hut);
    expect((await m.huts.getHutView(u.a, hut))!.beds).toBe(m.catalog.getCatalogHut(hut)!.beds);
    expect(await m.huts.listOwnSuggestions(u.b, hut)).toMatchObject([{ status: "rejected" }]);
    expect(await m.huts.countOpenSuggestions()).toBe(0);
  });

  it("private Notiz bleibt privat", async () => {
    expect(await m.huts.setOverride(u.a, hut, "notes", "geheim")).toBe(true);
    expect(await m.huts.getPrivateNote(u.a, hut)).toBe("geheim");
    expect(await m.huts.getPrivateNote(u.b, hut)).toBeNull();
  });
});
