/**
 * Migration 0008 (v2) von Stand 0007 aus: eigene Wegwerf-Datenbank, erst bis 0007 migrieren,
 * Altdaten (geplant/abgebrochen, Gruppen, Teilnehmer, Wunschliste, Plan) anlegen, dann 0008
 * anwenden und Ergebnis pruefen. Laeuft nur mit TEST_DATABASE_URL (Rolle braucht CREATEDB).
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;
const DB_NAME = "tourenbuch_mig0008_test";

describe.skipIf(!TEST_DB)("Migration 0008 von 0007 aus (Integration)", () => {
  let tmp = "";
  let migUrl = "";

  async function admin<T>(fn: (sql: import("postgres").Sql) => Promise<T>): Promise<T> {
    const postgres = (await import("postgres")).default;
    const sql = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    try {
      return await fn(sql);
    } finally {
      await sql.end();
    }
  }

  beforeAll(async () => {
    await admin((sql) => sql.unsafe(`drop database if exists ${DB_NAME} with (force)`));
    await admin((sql) => sql.unsafe(`create database ${DB_NAME}`));
    const url = new URL(TEST_DB!);
    url.pathname = `/${DB_NAME}`;
    migUrl = url.toString();

    // Migrationsordner nur bis 0007
    tmp = mkdtempSync(join(tmpdir(), "tb-mig-"));
    mkdirSync(join(tmp, "meta"));
    const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { idx: number; tag: string }[] };
    const upTo7 = { ...journal, entries: journal.entries.filter((e) => e.idx <= 7) };
    writeFileSync(join(tmp, "meta", "_journal.json"), JSON.stringify(upTo7));
    for (const e of upTo7.entries) cpSync(join("drizzle", `${e.tag}.sql`), join(tmp, `${e.tag}.sql`));
  });

  afterAll(async () => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    await admin((sql) => sql.unsafe(`drop database if exists ${DB_NAME} with (force)`));
  });

  it("wandelt Altwerte um, entfernt alte Tabellen und legt neue an", async () => {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const sql = postgres(migUrl, { max: 1, onnotice: () => {} });
    try {
      await migrate(drizzle(sql), { migrationsFolder: tmp });
      const [a] = await sql`insert into users (id, email) values ('ua', 'a@test.local') returning id`;
      await sql`insert into users (id, email) values ('ub', 'b@test.local')`;
      const [g] = await sql`insert into groups (name, created_by) values ('G', 'ua') returning id`;
      await sql`insert into group_members (group_id, user_id, role) values (${g!.id}, 'ub', 'member')`;
      const [planned] = await sql`insert into tours (owner_id, title, status, visibility, plan) values ('ua', 'Geplant', 'planned', 'groups', '{"date":null}') returning id`;
      const [aborted] = await sql`insert into tours (owner_id, title, status) values ('ua', 'Abgebrochen', 'aborted') returning id`;
      const [done] = await sql`insert into tours (owner_id, title, status, visibility) values ('ua', 'Gemacht', 'done', 'all_users') returning id`;
      await sql`insert into tour_shares (tour_id, group_id) values (${planned!.id}, ${g!.id})`;
      await sql`insert into tour_participants (tour_id, user_id) values (${planned!.id}, 'ub')`;
      await sql`insert into wishlist (user_id, title) values (${a!.id}, 'Wunsch')`;

      await migrate(drizzle(sql), { migrationsFolder: "drizzle" });

      const rows = await sql`select id, status::text, visibility::text, aborted from tours order by title`;
      const byId = new Map(rows.map((r) => [r.id, r]));
      expect(byId.get(planned!.id)).toMatchObject({ status: "idea", visibility: "private", aborted: false });
      expect(byId.get(aborted!.id)).toMatchObject({ status: "done", visibility: "private", aborted: true });
      expect(byId.get(done!.id)).toMatchObject({ status: "done", visibility: "all_users", aborted: false });

      const tables = (await sql`select table_name from information_schema.tables where table_schema = 'public'`).map((r) => r.table_name as string);
      for (const gone of ["groups", "group_members", "tour_shares", "tour_participants", "wishlist"]) expect(tables).not.toContain(gone);
      for (const added of ["tour_user_shares", "tour_companions", "hut_visit_companions", "share_links", "tour_lists", "tour_list_items", "list_user_shares", "import_events"]) {
        expect(tables).toContain(added);
      }
      const cols = (await sql`select column_name from information_schema.columns where table_name = 'tours'`).map((r) => r.column_name as string);
      expect(cols).not.toContain("plan");
      expect(cols).toContain("aborted");
      const enums = (await sql`select typname from pg_type where typtype = 'e'`).map((r) => r.typname as string);
      expect(enums).not.toContain("group_role");
      expect(enums).not.toContain("participant_status");
      const statusValues = (await sql`select unnest(enum_range(null::tour_status))::text as v`).map((r) => r.v);
      expect(statusValues).toEqual(["idea", "done"]);
      const visValues = (await sql`select unnest(enum_range(null::tour_visibility))::text as v`).map((r) => r.v);
      expect(visValues).toEqual(["private", "all_users"]);
    } finally {
      await sql.end();
    }
  });
});
