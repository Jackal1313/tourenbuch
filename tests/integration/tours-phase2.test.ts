/**
 * Integrationstests Touren (Phase 2): Speichern mit Gipfeln/Routen, Filter, Export-Abfrage,
 * Wetter-Regel "manuell wird nie ueberschrieben". Laufen nur mit TEST_DATABASE_URL (siehe db.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Touren (Integration)", () => {
  let m: {
    schema: typeof import("@/lib/db/schema");
    db: typeof import("@/lib/db");
    tours: typeof import("@/lib/db/repos/tours");
    weather: typeof import("@/lib/db/repos/weather");
    routes: typeof import("@/lib/db/repos/routes");
    service: typeof import("@/lib/weather-service");
  };
  const ids = { a: "", b: "" };
  let tourA = "";
  let tourB = "";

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
      weather: await import("@/lib/db/repos/weather"),
      routes: await import("@/lib/db/repos/routes"),
      service: await import("@/lib/weather-service"),
    };
    const rows = await m.db.db
      .insert(m.schema.users)
      .values([
        { email: "a@test.local", displayName: "Anna" },
        { email: "b@test.local", displayName: "Ben" },
      ])
      .returning();
    ids.a = rows[0]!.id;
    ids.b = rows[1]!.id;
  });

  afterAll(async () => {
    await m?.db.sqlClient.end({ timeout: 2 });
  });

  it("speichert Tour mit Schwierigkeiten, Gipfeln und Routen (Katalog waechst ohne Duplikate)", async () => {
    const saved = await m.tours.saveTourWithRelations(ids.a, null, {
      fields: { title: "Glockner", status: "done", date: "2026-07-01", type: "alpine", distanceM: 12000, startPoint: [12.69, 47.07] },
      difficulties: [
        { scale: "sac_alpine", grade: "ZS" },
        { scale: "uiaa", grade: "III" },
      ],
      peaks: [
        { osmId: 111, name: "Großglockner", ele: 3798, up: { name: "Stüdlgrat", scale: "sac_alpine", grade: "ZS" }, down: { name: "Normalweg" } },
        { osmId: 222, name: "Kleinglockner", ele: 3770 },
      ],
    });
    tourA = saved!.id;
    const detail = await m.tours.getTourDetail(ids.a, tourA);
    expect(detail!.difficulties).toEqual([
      { scale: "sac_alpine", grade: "ZS" },
      { scale: "uiaa", grade: "III" },
    ]);
    expect(detail!.peaks.map((p) => [p.name, p.role, p.routeText, Boolean(p.routeId)])).toEqual([
      ["Großglockner", "down", "Normalweg", true],
      ["Großglockner", "up", "Stüdlgrat", true],
      ["Kleinglockner", null, null, false],
    ]);
    expect(detail!.tour.startPoint).toEqual([12.69, 47.07]);

    // zweite Tour mit gleichem Routennamen (andere Schreibweise) -> keine Dublette
    const second = await m.tours.saveTourWithRelations(ids.b, null, {
      fields: { title: "Nochmal Glockner", status: "idea", date: "2026-08-01", visibility: "all_users" },
      difficulties: [{ scale: "sac_hiking", grade: "T2" }],
      peaks: [{ osmId: 111, name: "Großglockner", up: { name: "stüdlgrat" } }],
    });
    tourB = second!.id;
    const cat = await m.routes.searchRoutes({ peakOsmId: 111 });
    expect(cat.map((r) => r.name).sort()).toEqual(["Normalweg", "Stüdlgrat"]);
    expect(cat.find((r) => r.name === "Stüdlgrat")).toMatchObject({ defaultScale: "sac_alpine", defaultGrade: "ZS" });
    expect((await m.routes.searchRoutes({ peakOsmId: 111, q: "norm" })).map((r) => r.name)).toEqual(["Normalweg"]);
  });

  it("Bearbeiten ersetzt Gipfel/Schwierigkeiten, fremde Nutzer koennen nicht aendern", async () => {
    expect(await m.tours.saveTourWithRelations(ids.b, tourA, { fields: { title: "gehackt" }, difficulties: [], peaks: [] })).toBeNull();
    const upd = await m.tours.saveTourWithRelations(ids.a, tourA, {
      fields: { title: "Glockner neu" },
      difficulties: [{ scale: "sac_alpine", grade: "S" }],
      peaks: [{ osmId: 111, name: "Großglockner", ele: 3798, up: { name: "Stüdlgrat" } }],
    });
    expect(upd!.title).toBe("Glockner neu");
    const detail = await m.tours.getTourDetail(ids.a, tourA);
    expect(detail!.difficulties).toEqual([{ scale: "sac_alpine", grade: "S" }]);
    expect(detail!.peaks).toHaveLength(1);
    expect(detail!.peaks[0]!.role).toBeNull();
    expect((await m.tours.getTourDetail(ids.b, tourA))).toBeNull(); // privat
  });

  it("filtert nach Person, Skala/Mindestgrad, Gipfel-Suchtext und Jahr", async () => {
    const titles = async (userId: string, f: Parameters<typeof m.tours.listVisibleTours>[1]) =>
      (await m.tours.listVisibleTours(userId, f)).map((t) => t.title).sort();
    expect(await titles(ids.a, {})).toEqual(["Glockner neu", "Nochmal Glockner"]);
    expect(await titles(ids.b, {})).toEqual(["Nochmal Glockner"]);
    expect(await titles(ids.a, { person: ids.b })).toEqual(["Nochmal Glockner"]);
    expect(await titles(ids.a, { difficultyScale: "sac_alpine" })).toEqual(["Glockner neu"]);
    expect(await titles(ids.a, { difficultyScale: "sac_alpine", gradeFrom: "S" })).toEqual(["Glockner neu"]);
    expect(await titles(ids.a, { difficultyScale: "sac_alpine", gradeFrom: "SS" })).toEqual([]);
    expect(await titles(ids.a, { difficultyScale: "sac_hiking", gradeFrom: "T3" })).toEqual([]);
    expect(await titles(ids.a, { difficultyScale: "sac_hiking", gradeFrom: "T2" })).toEqual(["Nochmal Glockner"]);
    expect(await titles(ids.a, { search: "stüdl" })).toEqual(["Glockner neu", "Nochmal Glockner"]);
    expect(await titles(ids.a, { search: "kleinglockner" })).toEqual([]);
    expect(await titles(ids.a, { status: "idea" })).toEqual(["Nochmal Glockner"]);
    expect(await titles(ids.a, { year: 2025 })).toEqual([]);
    expect(await titles(ids.a, { tab: "done" })).toEqual(["Glockner neu"]);
    expect(await titles(ids.a, { tab: "ideas" })).toEqual([]);
    expect(await titles(ids.a, { tab: "shared" })).toEqual(["Nochmal Glockner"]);
    expect(await titles(ids.b, { tab: "ideas" })).toEqual(["Nochmal Glockner"]);
    const list = await m.tours.listVisibleTours(ids.a, { sort: "date_asc" });
    expect(list.map((t) => t.date)).toEqual(["2026-07-01", "2026-08-01"]);
    expect(list[0]!.peaks[0]!.name).toBe("Großglockner");
    const opts = await m.tours.getFilterOptions(ids.a);
    expect(opts.years).toEqual([2026]);
    expect(opts.people.map((p) => p.name)).toEqual(["Anna", "Ben"]);
  });

  it("Export-Abfrage liefert gefilterte, lesbare Touren ohne Track", async () => {
    const rows = await m.tours.listToursForExport(ids.a, { status: "done" });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.ownerName).toBe("Anna");
    expect(rows[0]!.tour.track).toBeNull();
    expect(rows[0]!.peaks[0]!.routeText).toBe("Stüdlgrat");
  });

  const AUTO = {
    endpoint: "archive" as const,
    tempMin: -2,
    tempMax: 5,
    tempSummitTime: 1,
    precipitationMm: 0,
    snowfallCm: 0,
    windMaxKmh: 20,
    gustsKmh: 30,
    cloudCoverPct: 10,
    weatherCode: 1,
    symbol: "sunny" as const,
    freezingLevelM: 3200,
  };

  it("automatisches Wetter wird geschrieben und aktualisiert", async () => {
    const base = { tourId: tourA, date: "2026-07-01", lat: 47.07, lon: 12.69, elevationM: 3798 };
    expect(await m.weather.upsertAutoWeather({ ...base, data: AUTO })).toBe(true);
    expect(await m.weather.upsertAutoWeather({ ...base, data: { ...AUTO, tempMax: 7 } })).toBe(true);
    expect((await m.weather.getWeather(tourA))).toMatchObject({ source: "auto", tempMax: 7, symbol: "sunny" });
  });

  it("manuelles Wetter wird nie automatisch ueberschrieben", async () => {
    expect(await m.weather.saveManualWeather(ids.b, tourA, { symbol: "rain", tempMin: 1, tempMax: 2, windMaxKmh: 3, note: "x" })).toBe(false);
    expect(await m.weather.saveManualWeather(ids.a, tourA, { symbol: "fog", tempMin: -1, tempMax: 3, windMaxKmh: 10, note: "Nebel am Gipfel" })).toBe(true);
    const base = { tourId: tourA, date: "2026-07-01", lat: 47.07, lon: 12.69, elevationM: 3798 };
    expect(await m.weather.upsertAutoWeather({ ...base, data: { ...AUTO, tempMax: 99, symbol: "sunny" } })).toBe(false);
    expect(await m.weather.getWeather(tourA)).toMatchObject({ source: "manual", symbol: "fog", tempMax: 3, note: "Nebel am Gipfel" });
  });

  it("Service ueberschreibt manuelles Wetter nicht und holt es sonst ueber die gewaehlte API", async () => {
    const fetchFn = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(await m.service.refreshTourWeather(tourA, { fetchFn: fetchFn as unknown as typeof fetch, today: "2026-12-15" })).toEqual({ status: "skipped", reason: "manual" });
    expect(fetchFn).not.toHaveBeenCalled();

    // nach dem Verwerfen: Abruf ueber (gemockte) archive-API, Ort = Startpunkt/Gipfel
    await m.weather.clearWeather(ids.a, tourA);
    const body = {
      daily: { time: ["2026-07-01"], temperature_2m_max: [8], temperature_2m_min: [-1], precipitation_sum: [0.2], snowfall_sum: [0], wind_speed_10m_max: [15], wind_gusts_10m_max: [25], weather_code: [2], cloud_cover_mean: [30] },
    };
    const okFetch = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    const res = await m.service.refreshTourWeather(tourA, { fetchFn: okFetch as unknown as typeof fetch, today: "2026-12-15" });
    expect(res).toEqual({ status: "written" });
    expect(String((okFetch.mock.calls[0] as unknown[])[0])).toContain("archive-api.open-meteo.com");
    expect(await m.weather.getWeather(tourA)).toMatchObject({ source: "auto", tempMax: 8, symbol: "partly_cloudy" });
  });

  it("Ideen und Touren ohne Ort/Datum werden uebersprungen", async () => {
    const f = vi.fn();
    expect(await m.service.refreshTourWeather(tourB, { fetchFn: f as unknown as typeof fetch, today: "2026-12-15" })).toEqual({ status: "skipped", reason: "idea" });
    const nolocation = await m.tours.saveTourWithRelations(ids.a, null, { fields: { title: "Ohne Ort", status: "done", date: "2026-07-02" }, difficulties: [], peaks: [] });
    expect(await m.service.refreshTourWeather(nolocation!.id, { fetchFn: f as unknown as typeof fetch, today: "2026-12-15" })).toEqual({ status: "skipped", reason: "no-location" });
    const nodate = await m.tours.saveTourWithRelations(ids.a, null, { fields: { title: "Ohne Datum", status: "done" }, difficulties: [], peaks: [] });
    expect(await m.service.refreshTourWeather(nodate!.id, { fetchFn: f as unknown as typeof fetch })).toEqual({ status: "skipped", reason: "no-date" });
    expect(f).not.toHaveBeenCalled();
  });

  it("Loeschen entfernt Tour samt Gipfeln, Schwierigkeiten und Wetter (nur Besitzer)", async () => {
    expect(await m.tours.deleteTour(ids.b, tourA)).toBe(false);
    expect(await m.tours.deleteTour(ids.a, tourA)).toBe(true);
    const left = await m.db.db.select().from(m.schema.tourPeaks);
    expect(left.every((p) => p.tourId !== tourA)).toBe(true);
  });
});
