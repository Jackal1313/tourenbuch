/**
 * Strava (Integration) mit gemockten Strava-Antworten – kein echter Netzzugriff.
 * Laeuft nur mit TEST_DATABASE_URL.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

// ---------------------------------------------------------------------------
// Strava-Mock
// ---------------------------------------------------------------------------

type Route = (url: URL, init: RequestInit | undefined) => Response | undefined;

interface MockState {
  usage: string;
  activities: Record<string, ActivityFixture[]>; // Bearer-Token -> Aktivitaeten
  streams: Record<number, unknown>;
  detail: Record<number, ActivityFixture | null>;
  athleteStatus: number;
  override: Route | null;
  calls: string[];
}

interface ActivityFixture {
  id: number;
  name: string;
  sport_type: string;
  type: string;
  start_date: string;
  distance: number;
  total_elevation_gain: number;
  moving_time: number;
  map: { summary_polyline: string | null };
  athlete?: { id: number };
}

const mock: MockState = { usage: "1,1", activities: {}, streams: {}, detail: {}, athleteStatus: 200, override: null, calls: [] };

function json(body: unknown, status = 200, usage = mock.usage): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "X-RateLimit-Limit": "200,2000", "X-RateLimit-Usage": usage },
  });
}

function stravaMock(input: RequestInfo | URL, init?: RequestInit): Response {
  const url = new URL(input instanceof Request ? input.url : String(input));
  mock.calls.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`);
  if (mock.override) {
    const r = mock.override(url, init);
    if (r) return r;
  }
  if (url.hostname !== "www.strava.com") return new Response("offline", { status: 503 });
  const auth = new Headers(init?.headers).get("authorization")?.replace(/^Bearer /, "") ?? "";
  const p = url.pathname;
  if (p === "/oauth/deauthorize") return json({});
  if (p === "/api/v3/athlete/activities") {
    const list = mock.activities[auth];
    if (!list) return json({ message: "Authorization Error" }, 401);
    const page = Number(url.searchParams.get("page"));
    const per = Number(url.searchParams.get("per_page"));
    return json(list.slice((page - 1) * per, page * per));
  }
  if (p === "/api/v3/athlete") return mock.athleteStatus === 200 ? json({ id: 111 }) : json({ message: "Authorization Error" }, mock.athleteStatus);
  let m = /^\/api\/v3\/activities\/(\d+)\/streams$/.exec(p);
  if (m) {
    const s = mock.streams[Number(m[1])];
    return s ? json(s) : json({ message: "Record Not Found" }, 404);
  }
  m = /^\/api\/v3\/activities\/(\d+)$/.exec(p);
  if (m) {
    const d = mock.detail[Number(m[1])];
    // Strava liefert immer den Athleten mit; Standard: Inhaber des Tokens
    const athleteId = auth === "acc-b" ? 222 : 111;
    return d ? json({ athlete: { id: athleteId }, ...d }) : json({ message: "Record Not Found" }, 404);
  }
  return json({ message: "unexpected" }, 500);
}

const TRACK = [
  [47.4, 10.98, 1000],
  [47.405, 10.982, 1400],
  [47.41, 10.984, 1900],
  [47.4211, 10.9853, 2950],
  [47.415, 10.99, 2300],
  [47.4, 10.995, 1100],
] as const;

function act(id: number, i: number, sport: string, elev: number, polyline: string | null = "_p~iF~ps|U_ulLnnqC_mqNvxq`@"): ActivityFixture {
  return {
    id,
    name: `Aktivitaet ${id}`,
    sport_type: sport,
    type: sport,
    start_date: new Date(Date.UTC(2026, 9, 1) - i * 86_400_000).toISOString(),
    distance: 10_000 + i,
    total_elevation_gain: elev,
    moving_time: 3600 + i,
    map: { summary_polyline: polyline },
  };
}

describe.skipIf(!TEST_DB)("Strava (Integration, gemockt)", () => {
  let m: {
    db: typeof import("@/lib/db");
    schema: typeof import("@/lib/db/schema");
    repo: typeof import("@/lib/db/repos/strava");
    tours: typeof import("@/lib/db/repos/tours");
    oauth: typeof import("@/lib/strava/oauth");
    jobs: typeof import("@/lib/jobs");
    handlers: typeof import("@/lib/jobs/handlers/strava");
    webhook: typeof import("@/lib/strava/webhook");
    api: typeof import("@/lib/strava/api");
    orm: typeof import("drizzle-orm");
  };
  const u = { a: "", b: "" };
  let blobDir = "";
  let preTourId = "";

  const countTours = async (userId: string) =>
    (await m.db.db.select().from(m.schema.tours).where(m.orm.eq(m.schema.tours.ownerId, userId))).length;
  const inbox = async (userId: string) =>
    m.db.db.select().from(m.schema.stravaInbox).where(m.orm.eq(m.schema.stravaInbox.userId, userId));
  const account = async (userId: string) => m.oauth.getStravaAccount(userId);
  const sql = (q: string) => m.db.sqlClient.unsafe(q);

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.AUTH_SECRET = "integration-secret-0123456789abcdef";
    process.env.STRAVA_CLIENT_ID = "4711";
    process.env.STRAVA_CLIENT_SECRET = "test-client-secret";
    process.env.STRAVA_WEBHOOK_VERIFY_TOKEN = "verify-token-test";
    process.env.APP_URL = "https://tourenbuch.test";
    delete process.env.STRAVA_TOKEN_KEY;
    delete process.env.STRAVA_WEBHOOK_SUBSCRIPTION_ID;
    blobDir = mkdtempSync(path.join(tmpdir(), "tb-strava-"));
    process.env.STORAGE_DRIVER = "fs";
    process.env.STORAGE_FS_DIR = blobDir;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => stravaMock(input, init)));

    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const postgres = (await import("postgres")).default;
    const client = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.unsafe("truncate users, invites, groups, tours, routes, jobs, rate_limits restart identity cascade");
    await client.end();

    m = {
      db: await import("@/lib/db"),
      schema: await import("@/lib/db/schema"),
      repo: await import("@/lib/db/repos/strava"),
      tours: await import("@/lib/db/repos/tours"),
      oauth: await import("@/lib/strava/oauth"),
      jobs: await import("@/lib/jobs"),
      handlers: await import("@/lib/jobs/handlers/strava"),
      webhook: await import("@/lib/strava/webhook"),
      api: await import("@/lib/strava/api"),
      orm: await import("drizzle-orm"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([{ email: "a@test.local" }, { email: "b@test.local" }])
      .returning();
    u.a = rows[0]!.id;
    u.b = rows[1]!.id;

    const in6h = Math.floor(Date.now() / 1000) + 6 * 3600;
    expect(
      await m.oauth.saveConnection(u.a, { access_token: "acc-a", refresh_token: "ref-a", expires_at: in6h, athlete: { id: 111 } }, "read,activity:read_all"),
    ).toEqual({ ok: true });
    expect(
      await m.oauth.saveConnection(u.b, { access_token: "acc-b", refresh_token: "ref-b", expires_at: in6h, athlete: { id: 222 } }, "read,activity:read_all"),
    ).toEqual({ ok: true });
    // Gleiches Strava-Konto kann nicht an einen zweiten Nutzer
    expect(
      await m.oauth.saveConnection(u.b, { access_token: "x", refresh_token: "y", expires_at: in6h, athlete: { id: 111 } }, "read,activity:read_all"),
    ).toEqual({ ok: false, reason: "athlete-taken" });

    // A: 250 Aktivitaeten (zwei Seiten), gemischte Sportarten; B: 3 Aktivitaeten
    const sports = ["Hike", "Run", "Swim", "BackcountrySki", "Ride"];
    mock.activities["acc-a"] = Array.from({ length: 250 }, (_, i) => act(1000 + i, i, sports[i % sports.length]!, i % 2 ? 500 : 100));
    mock.activities["acc-b"] = Array.from({ length: 3 }, (_, i) => act(9000 + i, i, "Hike", 800));

    // Bereits vorhandene Strava-Tour (z. B. frueherer Import) -> Dedup
    preTourId = (await m.tours.createTour(u.a, { title: "Alt", source: "strava", externalId: "1005", status: "done" })).id;
  });

  beforeEach(() => {
    mock.override = null;
    mock.usage = "1,1";
    mock.calls = [];
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await m?.db.sqlClient.end({ timeout: 2 });
    if (blobDir) rmSync(blobDir, { recursive: true, force: true });
  });

  it("Tokens liegen nur verschluesselt in der DB", async () => {
    const acct = (await account(u.a))!;
    expect(acct.accessTokenEnc).not.toContain("acc-a");
    expect(acct.refreshTokenEnc).not.toContain("ref-a");
    expect(m.oauth.decryptAccessToken(acct)).toBe("acc-a");
    expect(m.oauth.decryptRefreshToken(acct)).toBe("ref-a");
  });

  it("Erstbefuellung ist wiederaufnehmbar und fuellt nur den Eingang", async () => {
    // Seite 2 schlaegt zuerst fehl -> Fortschritt (Seite 2) bleibt gespeichert
    let failed = false;
    mock.override = (url) => {
      if (url.pathname.endsWith("/athlete/activities") && url.searchParams.get("page") === "2" && !failed) {
        failed = true;
        return json({ message: "boom" }, 502);
      }
    };
    await expect(m.handlers.runBackfill(u.a)).rejects.toBeInstanceOf(m.api.StravaApiError);
    expect(await account(u.a)).toMatchObject({ backfillPage: 2, backfillDone: false });
    expect(await inbox(u.a)).toHaveLength(200);

    // Ueber die Job-Queue fortsetzen
    await m.jobs.enqueueJob("strava.backfill", { userId: u.a }, { dedupeKey: `strava.backfill:${u.a}` });
    const summary = await m.jobs.runJobs({ timeBudgetMs: 10_000 });
    expect(summary.done).toBeGreaterThanOrEqual(1);
    expect(await account(u.a)).toMatchObject({ backfillPage: 3, backfillDone: true });
    expect(mock.calls.filter((c) => c.includes("/athlete/activities")).every((c) => c.includes("per_page=200"))).toBe(true);

    const rows = await inbox(u.a);
    expect(rows).toHaveLength(250);
    // Dedup gegen vorhandene Tour
    const pre = rows.find((r) => r.activityId === 1005)!;
    expect(pre).toMatchObject({ state: "imported", tourId: preTourId });
    expect(rows.filter((r) => r.state === "pending")).toHaveLength(249);
    // Nichts ohne Bestaetigung im Tourenbuch
    expect(await countTours(u.a)).toBe(1);
    expect(await countTours(u.b)).toBe(0);

    // Erneut starten: keine Dubletten
    await m.repo.resetBackfill(u.a);
    expect(await m.handlers.runBackfill(u.a)).toBe("done");
    expect(await inbox(u.a)).toHaveLength(250);
    expect(await countTours(u.a)).toBe(1);

    expect(await m.handlers.runBackfill(u.b)).toBe("done");
    expect(await inbox(u.b)).toHaveLength(3);
  });

  it("authz: Nutzer B sieht und aendert den Eingang von A nicht", async () => {
    const aRows = (await m.repo.listInbox(u.a, { state: "pending" })).rows;
    const bRows = (await m.repo.listInbox(u.b, { state: "pending" })).rows;
    expect(bRows.map((r) => r.activityId).sort()).toEqual([9000, 9001, 9002]);
    expect(bRows.every((r) => r.userId === u.b)).toBe(true);
    const aIds = aRows.slice(0, 5).map((r) => r.id);
    expect(await m.repo.ignoreInboxItems(u.b, aIds)).toBe(0);
    expect(await m.repo.acceptInboxItems(u.b, aIds)).toEqual([]);
    expect(await m.repo.clearRemoteFlags(u.b, aIds)).toBe(0);
    expect(await m.repo.getInboxItem(u.b, aRows[0]!.activityId)).toBeNull();
    expect((await m.repo.inboxOverview(u.b)).counts.pending).toBe(3);
    expect(await m.repo.countPendingInbox(u.a)).toBe(249);
    expect(await m.repo.countPendingInbox(u.b)).toBe(3);
    // A's Zeilen unveraendert
    expect((await m.repo.listInbox(u.a, { state: "pending" })).rows).toHaveLength(249);
  });

  it("Mehrfachauswahl uebernimmt genau die Auswahl (mit Streams, ohne Streams)", async () => {
    const all = (await m.repo.listInbox(u.a, { state: "pending" })).rows;
    const [withTrack, manual, polylineOnly] = [all[0]!, all[1]!, all[2]!];
    mock.streams[withTrack.activityId] = {
      latlng: { data: TRACK.map(([la, lo]) => [la, lo]) },
      altitude: { data: TRACK.map((t) => t[2]) },
      time: { data: TRACK.map((_, i) => i * 1200) },
    };
    // manuelle Aktivitaet: keine Streams, keine Polyline
    await m.db.db
      .update(m.schema.stravaInbox)
      .set({ summaryPolyline: null })
      .where(m.orm.eq(m.schema.stravaInbox.id, manual.id));
    const bRow = (await m.repo.listInbox(u.b, { state: "pending" })).rows[0]!;

    const accepted = await m.repo.acceptInboxItems(u.a, [withTrack.id, manual.id, polylineOnly.id, bRow.id, "kein-uuid"]);
    expect(accepted.sort()).toEqual([withTrack.activityId, manual.activityId, polylineOnly.activityId].sort());
    for (const activityId of accepted) {
      await m.jobs.enqueueJob(
        "strava.fetchStreams",
        { userId: u.a, activityId, tourType: "alpine", visibility: "all_users" },
        { dedupeKey: `strava.fetchStreams:${u.a}:${activityId}` },
      );
    }
    // Waehrend des Imports: in Arbeit
    expect((await m.repo.inboxOverview(u.a)).counts.accepted).toBe(3);

    await m.jobs.runJobs({ timeBudgetMs: 15_000 });

    const tours = await m.db.db
      .select()
      .from(m.schema.tours)
      .where(m.orm.and(m.orm.eq(m.schema.tours.ownerId, u.a), m.orm.ne(m.schema.tours.id, preTourId)));
    expect(tours.map((t) => t.externalId).sort()).toEqual(accepted.map(String).sort());
    expect(tours.every((t) => t.source === "strava" && t.type === "alpine" && t.visibility === "all_users" && t.status === "done")).toBe(true);

    const tTrack = tours.find((t) => t.externalId === String(withTrack.activityId))!;
    expect(tTrack.track?.length).toBeGreaterThanOrEqual(2);
    expect(tTrack.maxAltM).toBe(2950);
    expect(tTrack.gpxKey).toBeTruthy();
    expect(tTrack.title).toBe(withTrack.name);
    expect(tTrack.sourceUrl).toBe(`https://www.strava.com/activities/${withTrack.activityId}`);

    const tManual = tours.find((t) => t.externalId === String(manual.activityId))!;
    expect(tManual.track).toBeNull();
    expect(tManual.distanceM).toBe(Math.round(manual.distance!));
    expect(tManual.ascentM).toBe(Math.round(manual.elevGain!));
    expect(tManual.durationS).toBe(manual.movingTime);

    const tPoly = tours.find((t) => t.externalId === String(polylineOnly.activityId))!;
    expect(tPoly.track?.length).toBeGreaterThanOrEqual(2);

    // Eingang: genau diese drei importiert, Rest offen; B unveraendert
    const after = await inbox(u.a);
    const imported = after.filter((r) => r.state === "imported" && r.activityId !== 1005);
    expect(imported.map((r) => r.activityId).sort()).toEqual([...accepted].sort());
    expect(imported.every((r) => tours.some((t) => t.id === r.tourId))).toBe(true);
    expect(after.filter((r) => r.state === "pending")).toHaveLength(246);
    expect((await m.repo.getInboxItem(u.b, bRow.activityId))!.state).toBe("pending");

    // Wetter-Job je Tour angestossen
    const weather = await sql(`select payload from jobs where type = 'weather.fetch'`);
    for (const t of tours) expect(weather.some((w) => (w.payload as { tourId: string }).tourId === t.id)).toBe(true);

    // Erneutes Uebernehmen derselben Zeilen bewirkt nichts (Status imported)
    expect(await m.repo.acceptInboxItems(u.a, [withTrack.id])).toEqual([]);
  });

  it("Ignorierte kommen nicht wieder (Backfill und Webhook), lassen sich zurueckholen", async () => {
    const pending = (await m.repo.listInbox(u.a, { state: "pending" })).rows.slice(0, 2);
    expect(await m.repo.ignoreInboxItems(u.a, pending.map((r) => r.id))).toBe(2);

    await m.repo.resetBackfill(u.a);
    expect(await m.handlers.runBackfill(u.a)).toBe("done");
    mock.detail[pending[0]!.activityId] = mock.activities["acc-a"]!.find((x) => x.id === pending[0]!.activityId)!;
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "activity", objectId: pending[0]!.activityId, aspect: "create" });

    const ignored = (await m.repo.listInbox(u.a, { state: "ignored" })).rows;
    expect(ignored.map((r) => r.id).sort()).toEqual(pending.map((r) => r.id).sort());
    expect(await m.repo.countPendingInbox(u.a)).toBe(244);

    expect(await m.repo.restoreInboxItems(u.a, [pending[1]!.id])).toBe(1);
    expect((await m.repo.listInbox(u.a, { state: "ignored" })).rows).toHaveLength(1);
  });

  it("Rate-Limit: ab 80 % und bei 429 werden Jobs verschoben", async () => {
    await sql("truncate rate_limits");
    await sql("delete from jobs");
    // Erste Antwort meldet 85 % -> naechste Anfrage wird nicht mehr gestellt
    mock.usage = "170,300";
    await m.repo.resetBackfill(u.a);
    await m.jobs.enqueueJob("strava.backfill", { userId: u.a }, { dedupeKey: `strava.backfill:${u.a}` });
    const s1 = await m.jobs.runJobs({ timeBudgetMs: 5_000 });
    expect(s1.deferred).toBeGreaterThanOrEqual(1);
    expect(mock.calls.filter((c) => c.includes("/athlete/activities"))).toHaveLength(1);
    const [job] = await sql(`select state, attempts, run_after from jobs where type = 'strava.backfill'`);
    expect(job).toMatchObject({ state: "pending", attempts: 0 });
    expect(new Date(job!.run_after as string).getTime()).toBeGreaterThan(Date.now() + 1000);
    expect(await account(u.a)).toMatchObject({ backfillPage: 2, backfillDone: false });

    // 429 beim Streams-Abruf -> verschoben, nichts importiert
    await sql("truncate rate_limits");
    await sql("delete from jobs");
    mock.usage = "1,1";
    mock.override = (url) => (url.pathname.endsWith("/streams") ? json({ message: "Rate Limit Exceeded" }, 429, "201,400") : undefined);
    const row = (await m.repo.listInbox(u.a, { state: "pending" })).rows[0]!;
    await m.repo.acceptInboxItems(u.a, [row.id]);
    await m.jobs.enqueueJob("strava.fetchStreams", { userId: u.a, activityId: row.activityId });
    const toursBefore = await countTours(u.a);
    const s2 = await m.jobs.runJobs({ timeBudgetMs: 5_000 });
    expect(s2.deferred).toBe(1);
    expect(s2.failed + s2.retried).toBe(0);
    expect(await countTours(u.a)).toBe(toursBefore);
    expect((await m.repo.getInboxItem(u.a, row.activityId))!.state).toBe("accepted");
    // Solange das Fenster voll ist, werden keine weiteren Anfragen gestellt
    mock.calls = [];
    await expect(m.api.stravaGet("acc-a", "/athlete")).rejects.toThrow(/Rate-Limit/);
    expect(mock.calls).toHaveLength(0);

    await sql("truncate rate_limits");
    await sql("delete from jobs");
    // Aufraeumen: Zeile wieder offen
    await m.db.db.update(m.schema.stravaInbox).set({ state: "pending" }).where(m.orm.eq(m.schema.stravaInbox.id, row.id));
    await m.repo.resetBackfill(u.a);
    await m.handlers.runBackfill(u.a);
  });

  it("Token-Refresh vor Ablauf; Fehler -> 'neu verbinden noetig'", async () => {
    await m.db.db
      .update(m.schema.stravaAccounts)
      .set({ expiresAt: new Date(Date.now() + 60_000) })
      .where(m.orm.eq(m.schema.stravaAccounts.userId, u.a));
    let body = "";
    mock.override = (url, init) => {
      if (url.pathname === "/oauth/token") {
        body = String(init?.body);
        return json({ access_token: "acc-a2", refresh_token: "ref-a2", expires_at: Math.floor(Date.now() / 1000) + 21600 });
      }
    };
    const token = await m.oauth.getValidAccessToken((await account(u.a))!);
    expect(token).toBe("acc-a2");
    const params = new URLSearchParams(body);
    expect(params.get("grant_type")).toBe("refresh_token");
    expect(params.get("refresh_token")).toBe("ref-a");
    const acct = (await account(u.a))!;
    expect(acct.accessTokenEnc).not.toContain("acc-a2");
    expect(m.oauth.decryptRefreshToken(acct)).toBe("ref-a2");
    expect(acct.expiresAt.getTime()).toBeGreaterThan(Date.now() + 3600_000);

    // Noch gueltig -> kein Refresh
    mock.calls = [];
    expect(await m.oauth.getValidAccessToken(acct)).toBe("acc-a2");
    expect(mock.calls).toHaveLength(0);

    // Refresh abgelehnt
    await m.db.db
      .update(m.schema.stravaAccounts)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(m.orm.eq(m.schema.stravaAccounts.userId, u.a));
    mock.override = (url) => (url.pathname === "/oauth/token" ? json({ message: "Bad Request" }, 400) : undefined);
    await expect(m.oauth.getValidAccessToken((await account(u.a))!)).rejects.toBeInstanceOf(m.api.StravaAuthError);
    expect((await account(u.a))!.reauthRequired).toBe(true);
    // Jobs laufen dann ohne Strava-Aufruf und ohne Wiederholung durch
    mock.calls = [];
    expect(await m.handlers.runBackfill(u.a)).toBe("skipped");
    expect(mock.calls).toHaveLength(0);
    expect((await m.repo.getStravaStatus(u.a)).reauthRequired).toBe(true);

    // Neu verbinden setzt den Status zurueck
    await m.oauth.saveConnection(
      u.a,
      { access_token: "acc-a", refresh_token: "ref-a", expires_at: Math.floor(Date.now() / 1000) + 21600, athlete: { id: 111 } },
      "read,activity:read_all",
    );
    expect((await account(u.a))!.reauthRequired).toBe(false);
  });

  it("Webhook: Validierung, Zuordnung, create/update/delete/deauthorize", async () => {
    const route = await import("@/app/api/strava/webhook/route");
    const ok = await route.GET(new Request("https://x/api/strava/webhook?hub.mode=subscribe&hub.verify_token=verify-token-test&hub.challenge=c123"));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ "hub.challenge": "c123" });
    const bad = await route.GET(new Request("https://x/api/strava/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=c123"));
    expect(bad.status).toBe(403);

    await sql("delete from jobs");
    const ev = (o: Record<string, unknown>) => ({ object_type: "activity", aspect_type: "create", owner_id: 111, object_id: 7000, subscription_id: 1, event_time: 1, ...o });
    // Unbekannter Athlet / ungueltig -> kein Job
    expect(await m.webhook.acceptWebhookEvent(ev({ owner_id: 999 }))).toBe("ignored");
    expect(await m.webhook.acceptWebhookEvent({ foo: 1 })).toBe("invalid");
    expect(await m.webhook.acceptWebhookEvent(ev({ object_type: "athlete", aspect_type: "update", updates: { title: "x" } }))).toBe("ignored");
    expect(await sql("select * from jobs")).toHaveLength(0);
    const post = await route.POST(new Request("https://x/api/strava/webhook", { method: "POST", body: JSON.stringify(ev({ owner_id: 999 })) }));
    expect(post.status).toBe(200);

    // create -> Job -> pending im Eingang
    expect(await m.webhook.acceptWebhookEvent(ev({}))).toBe("queued");
    const [job] = await sql("select type, payload from jobs");
    expect(job).toMatchObject({ type: "strava.webhookEvent", payload: { userId: u.a, objectId: 7000, aspect: "create" } });
    mock.detail[7000] = act(7000, 0, "Hike", 1200);
    await m.handlers.runWebhookEvent(job!.payload as Parameters<typeof m.handlers.runWebhookEvent>[0]);
    expect(await m.repo.getInboxItem(u.a, 7000)).toMatchObject({ state: "pending", name: "Aktivitaet 7000", type: "Hike" });
    expect(await m.repo.getInboxItem(u.b, 7000)).toBeNull();

    // update einer importierten Aktivitaet: Eingang aktualisiert + Hinweis, Tour bleibt
    const importedRow = (await m.repo.listInbox(u.a, { state: "imported" })).rows.find((r) => r.tourId && r.activityId !== 1005)!;
    const tourBefore = (await m.tours.getTourForUser(u.a, importedRow.tourId!))!.tour;
    mock.detail[importedRow.activityId] = { ...act(importedRow.activityId, 0, "Hike", 999), name: "Neuer Name" };
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "activity", objectId: importedRow.activityId, aspect: "update" });
    const updated = (await m.repo.getInboxItem(u.a, importedRow.activityId))!;
    expect(updated).toMatchObject({ state: "imported", name: "Neuer Name" });
    expect(updated.remoteUpdatedAt).toBeInstanceOf(Date);
    const tourAfter = (await m.tours.getTourForUser(u.a, importedRow.tourId!))!.tour;
    expect(tourAfter.title).toBe(tourBefore.title);
    expect(tourAfter.ascentM).toBe(tourBefore.ascentM);
    expect((await m.repo.getStravaStatus(u.a)).remoteChanged).toBe(1);

    // delete: nur wenn Strava die Aktivitaet wirklich nicht mehr kennt
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "activity", objectId: 7000, aspect: "delete" });
    expect(await m.repo.getInboxItem(u.a, 7000)).not.toBeNull();
    mock.detail[7000] = null;
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "activity", objectId: 7000, aspect: "delete" });
    expect(await m.repo.getInboxItem(u.a, 7000)).toBeNull();
    mock.detail[importedRow.activityId] = null;
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "activity", objectId: importedRow.activityId, aspect: "delete" });
    const gone = (await m.repo.getInboxItem(u.a, importedRow.activityId))!;
    expect(gone.remoteDeletedAt).toBeInstanceOf(Date);
    expect(await m.tours.getTourForUser(u.a, importedRow.tourId!)).not.toBeNull();

    // deauthorize: nur wenn der Token bei Strava wirklich ungueltig ist
    expect(await m.webhook.acceptWebhookEvent(ev({ object_type: "athlete", aspect_type: "update", object_id: 111, updates: { authorized: "false" } }))).toBe("queued");
    mock.athleteStatus = 200;
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "athlete", objectId: 111, aspect: "update", deauthorized: true });
    expect(await account(u.a)).not.toBeNull();
    mock.athleteStatus = 401;
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "athlete", objectId: 111, aspect: "update", deauthorized: true });
    expect(await account(u.a)).toBeNull();
    // Eingang und Touren bleiben
    expect((await inbox(u.a)).length).toBeGreaterThan(200);
    expect(await countTours(u.a)).toBeGreaterThan(1);
    // Events fuer getrennte Konten werden ignoriert
    expect(await m.webhook.acceptWebhookEvent(ev({ object_id: 7001 }))).toBe("ignored");
  });

  it("Webhook-Haertung: subscription_id, Body-Grenze, Rate-Limit, fremde Athleten", async () => {
    const route = await import("@/app/api/strava/webhook/route");
    await m.oauth.saveConnection(
      u.a,
      { access_token: "acc-a", refresh_token: "ref-a", expires_at: Math.floor(Date.now() / 1000) + 21600, athlete: { id: 111 } },
      "read,activity:read_all",
    );
    await sql("delete from jobs");
    const ev = (o: Record<string, unknown>) => ({ object_type: "activity", aspect_type: "create", owner_id: 111, object_id: 7100, subscription_id: 5, event_time: 1, ...o });

    // subscription_id ist Pflicht; mit gesetzter ID muss sie passen
    const noSub: Record<string, unknown> = ev({});
    delete noSub.subscription_id;
    expect(await m.webhook.acceptWebhookEvent(noSub)).toBe("invalid");
    process.env.STRAVA_WEBHOOK_SUBSCRIPTION_ID = "5";
    try {
      expect(await m.webhook.acceptWebhookEvent(ev({ subscription_id: 6 }))).toBe("ignored");
      expect(await m.webhook.acceptWebhookEvent(ev({}))).toBe("queued");
    } finally {
      delete process.env.STRAVA_WEBHOOK_SUBSCRIPTION_ID;
    }

    // Body-Grenze (16 KB), auch ohne content-length
    const big = JSON.stringify({ ...ev({}), pad: "x".repeat(20_000) });
    expect((await route.POST(new Request("https://x/api/strava/webhook", { method: "POST", body: big }))).status).toBe(413);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(big));
        c.close();
      },
    });
    const chunked = new Request("https://x/api/strava/webhook", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect((await route.POST(chunked)).status).toBe(413);

    // Rate-Limit je owner_id
    await sql(`update rate_limits set count = ${m.webhook.WEBHOOK_EVENTS_PER_HOUR} where key = 'strava:webhook:111'`);
    expect(await m.webhook.acceptWebhookEvent(ev({ object_id: 7101 }))).toBe("ignored");
    await sql("delete from rate_limits where key = 'strava:webhook:111'");

    // Job: Aktivitaet eines anderen Athleten wird nicht uebernommen
    mock.detail[7102] = { ...act(7102, 0, "Hike", 800), athlete: { id: 999 } };
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "activity", objectId: 7102, aspect: "create" });
    expect(await m.repo.getInboxItem(u.a, 7102)).toBeNull();
    mock.detail[7102] = act(7102, 0, "Hike", 800);
    await m.handlers.runWebhookEvent({ userId: u.a, objectType: "activity", objectId: 7102, aspect: "create" });
    expect(await m.repo.getInboxItem(u.a, 7102)).not.toBeNull();
  });

  it("Trennen widerruft bei Strava und loescht die Tokens", async () => {
    mock.calls = [];
    await m.oauth.disconnectStrava(u.b);
    expect(mock.calls.some((c) => c.startsWith("POST /oauth/deauthorize"))).toBe(true);
    expect(await account(u.b)).toBeNull();
    expect(await m.repo.getStravaStatus(u.b)).toMatchObject({ connected: false });
  });
});
