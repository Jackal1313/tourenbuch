import { describe, expect, it } from "vitest";
import { analyzeTrackStays, buildStaySuggestions, removeJumps, stayDefaults, stayKey, type StayPoint, type TourStayInput } from "@/lib/hut-stays";

const M = 1 / 111195; // 1 m in Grad Breite
const T0 = Date.UTC(2026, 6, 10, 6, 0, 0); // 10.7.2026 08:00 Berlin
const hut = { ref: "custom:h1", lat: 47, lon: 11 };

/** Punkt `m` Meter noerdlich der Huette, `min` Minuten nach T0. */
const pt = (m: number, min: number): StayPoint => ({ lat: hut.lat + m * M, lon: hut.lon, time: T0 + min * 60_000 });
/** Punkte im Minutenabstand zwischen zwei Abstaenden. */
const walk = (fromM: number, toM: number, fromMin: number, toMin: number, step = 1): StayPoint[] => {
  const out: StayPoint[] = [];
  for (let t = fromMin; t <= toMin; t += step) out.push(pt(fromM + ((toM - fromM) * (t - fromMin)) / (toMin - fromMin), t));
  return out;
};

describe("analyzeTrackStays", () => {
  it("erkennt eine Pause an der Huette (Einkehr)", () => {
    const track = [...walk(1500, 20, 0, 30), ...walk(20, 30, 31, 61), ...walk(30, 1500, 62, 92)];
    const [f] = analyzeTrackStays(track, [hut]);
    expect(f!.atStart).toBe(false);
    expect(f!.atEnd).toBe(false);
    expect(f!.dwellS).toBeGreaterThanOrEqual(30 * 60);
  });

  it("kuerzere Pause als 15 min ist keine Einkehr", () => {
    const track = [...walk(1500, 20, 0, 30), ...walk(20, 30, 31, 35), ...walk(30, 1500, 36, 66)];
    const [f] = analyzeTrackStays(track, [hut]);
    expect(f!.dwellS).toBeNull();
  });

  it("GPS-Sprung mitten in der Pause teilt die Pause nicht", () => {
    const pause = walk(20, 30, 31, 61);
    pause[10] = { ...pause[10]!, lat: hut.lat + 400 * M }; // Ausreisser 400 m weg
    const track = [...walk(1500, 20, 0, 30), ...pause, ...walk(30, 1500, 62, 92)];
    const [f] = analyzeTrackStays(track, [hut]);
    expect(f!.dwellS).toBeGreaterThanOrEqual(28 * 60);
  });

  it("kurzer Ausflug (< 5 min Luecke) wird zusammengefasst, Hysterese haelt bei 120 m", () => {
    const pause = [...walk(20, 120, 31, 40), ...walk(120, 60, 41, 50), ...walk(60, 20, 51, 60)];
    const track = [...walk(1500, 20, 0, 30), ...pause, ...walk(20, 1500, 61, 91)];
    const [f] = analyzeTrackStays(track, [hut]);
    expect(f!.dwellS).toBeGreaterThanOrEqual(25 * 60);
  });

  it("Start und Ende an der Huette sind keine Einkehr", () => {
    const track = [...walk(10, 10, 0, 20), ...walk(10, 3000, 21, 100), ...walk(3000, 10, 101, 200)];
    const [f] = analyzeTrackStays(track, [hut]);
    expect(f!.atStart).toBe(true);
    expect(f!.atEnd).toBe(true);
    expect(f!.dwellS).toBeNull();
  });

  it("ohne Zeitstempel: Start/Ende ja, Einkehr nein", () => {
    const track = [...walk(1500, 20, 0, 30), ...walk(20, 1500, 31, 61)].map(({ lat, lon }) => ({ lat, lon }));
    const [f] = analyzeTrackStays(track, [hut]);
    expect(f!.dwellS).toBeNull();
    const ends = analyzeTrackStays([{ lat: hut.lat, lon: hut.lon }, { lat: hut.lat + 0.1, lon: hut.lon }], [hut]);
    expect(ends[0]!.atStart).toBe(true);
    expect(ends[0]!.atEnd).toBe(false);
  });

  it("Huette weit weg vom Track wird ignoriert", () => {
    expect(analyzeTrackStays(walk(500, 2000, 0, 60), [hut])).toEqual([]);
  });
});

describe("removeJumps", () => {
  it("entfernt einzelnen Sprung, behaelt normale Punkte", () => {
    const pts = walk(0, 100, 0, 10);
    pts[5] = { ...pts[5]!, lat: pts[5]!.lat + 3000 * M };
    expect(removeJumps(pts)).toHaveLength(pts.length - 1);
    expect(removeJumps(walk(0, 100, 0, 10))).toHaveLength(11);
  });
});

const fact = (ref: string, o: Partial<TourStayInput["facts"][number]> = {}) => ({ ref, atStart: false, atEnd: false, dwellS: null, firstAt: null, lastAt: null, ...o });
const tour = (id: string, date: string | null, facts: TourStayInput["facts"], o: Partial<TourStayInput> = {}): TourStayInput => ({
  tourId: id,
  title: `Tour ${id}`,
  date,
  endDate: null,
  startedAt: null,
  facts,
  ...o,
});

describe("buildStaySuggestions", () => {
  it("Tourende und Folgetourstart ergeben nur eine Uebernachtung", () => {
    const res = buildStaySuggestions(
      [tour("A", "2026-08-10", [fact("custom:h", { atEnd: true })]), tour("B", "2026-08-11", [fact("custom:h", { atStart: true })])],
      [],
    );
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ kind: "overnight", date: "2026-08-10", nights: 1, confidence: "high", tourId: "A" });
    expect(res[0]!.tours.map((t) => t.id).sort()).toEqual(["A", "B"]);
  });

  it("Start an der Huette bei Tagestour: Nacht am Vortag, niedrige Konfidenz", () => {
    const res = buildStaySuggestions([tour("A", "2026-08-10", [fact("custom:h", { atStart: true })])], []);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ kind: "overnight", date: "2026-08-09", confidence: "low" });
  });

  it("Ende an der Huette bei Mehrtagestour: Nacht am letzten Tourtag, hohe Konfidenz", () => {
    const res = buildStaySuggestions([tour("A", "2026-08-10", [fact("custom:h", { atEnd: true })], { endDate: "2026-08-11" })], []);
    expect(res[0]).toMatchObject({ date: "2026-08-11", confidence: "high" });
  });

  it("mehrere Naechte an derselben Huette werden zusammengefasst", () => {
    const res = buildStaySuggestions(
      [
        tour("A", "2026-08-10", [fact("custom:h", { atEnd: true })]),
        tour("B", "2026-08-11", [fact("custom:h", { atStart: true, atEnd: true })]),
        tour("C", "2026-08-12", [fact("custom:h", { atStart: true })]),
      ],
      [],
    );
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ date: "2026-08-10", nights: 2 });
  });

  it("Pause wird Einkehr, Datum aus dem Zeitstempel", () => {
    const first = T0 + 4 * 3600_000;
    const res = buildStaySuggestions([tour("A", "2026-07-10", [fact("custom:h", { dwellS: 2400, firstAt: first, lastAt: first + 2400_000 })])], []);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ kind: "stop", date: "2026-07-10", nights: 0, confidence: "high" });
    expect(res[0]!.reasons[0]).toContain("40 min");
  });

  it("Einkehr an einer Huette mit Uebernachtung wird nicht zusaetzlich vorgeschlagen", () => {
    const first = T0 + 8 * 3600_000;
    const res = buildStaySuggestions(
      [tour("A", "2026-07-10", [fact("custom:h", { atEnd: true, dwellS: 2400, firstAt: first, lastAt: first + 2400_000 })])],
      [],
    );
    expect(res.map((r) => r.kind)).toEqual(["overnight"]);
  });

  it("Aufenthalt ueber Mitternacht = Uebernachtung mitten im Track", () => {
    const first = Date.UTC(2026, 6, 10, 16, 0); // 18:00 Berlin
    const res = buildStaySuggestions([tour("A", "2026-07-10", [fact("custom:h", { dwellS: 12 * 3600, firstAt: first, lastAt: first + 12 * 3600_000 })])], []);
    expect(res[0]).toMatchObject({ kind: "overnight", date: "2026-07-10", confidence: "high" });
  });

  it("vorhandene Besuche unterdruecken Vorschlaege", () => {
    const tours = [tour("A", "2026-08-10", [fact("custom:h", { atEnd: true })])];
    expect(buildStaySuggestions(tours, [{ hutRef: "custom:h", date: "2026-08-10", nights: 1 }])).toEqual([]);
    expect(buildStaySuggestions(tours, [{ hutRef: "custom:h", date: "2026-08-10", nights: 0 }])).toEqual([]);
    expect(buildStaySuggestions(tours, [{ hutRef: "custom:x", date: "2026-08-10", nights: 1 }])).toHaveLength(1);
    // Mehrnachtbesuch deckt die zweite Nacht
    expect(buildStaySuggestions([tour("B", "2026-08-10", [fact("custom:h", { atEnd: true })])], [{ hutRef: "custom:h", date: "2026-08-09", nights: 2 }])).toEqual([]);
  });

  it("abgelehnte Vorschlaege bleiben weg", () => {
    const tours = [tour("A", "2026-08-10", [fact("custom:h", { atEnd: true })])];
    expect(buildStaySuggestions(tours, [], new Set([stayKey("overnight", "custom:h", "2026-08-10")]))).toEqual([]);
  });

  it("Tour ohne Datum: Datum aus Startzeit, sonst nichts", () => {
    const f = [fact("custom:h", { atEnd: true })];
    expect(buildStaySuggestions([tour("A", null, f)], [])).toEqual([]);
    expect(buildStaySuggestions([tour("A", null, f, { startedAt: T0 })], [])[0]!.date).toBe("2026-07-10");
  });
});

describe("stayDefaults", () => {
  const tour = { date: "2026-07-10", endDate: "2026-07-12" };
  const f = { atStart: false, atEnd: false, dwellS: null, firstAt: null };
  it("Ende an der Huette: Uebernachtung am Endtag", () => {
    expect(stayDefaults({ ...f, atEnd: true }, tour)).toMatchObject({ kind: "overnight", date: "2026-07-12", hint: "Tour endet an der Hütte." });
    expect(stayDefaults({ ...f, atEnd: true }, { date: "2026-07-10", endDate: null }).date).toBe("2026-07-10");
  });
  it("nur Start: Nacht am Vortag; Start und Ende: Endtag", () => {
    expect(stayDefaults({ ...f, atStart: true }, tour)).toMatchObject({ kind: "overnight", date: "2026-07-09" });
    expect(stayDefaults({ ...f, atStart: true, atEnd: true }, tour)).toMatchObject({ kind: "overnight", date: "2026-07-12" });
  });
  it("Pause: Einkehr am Pausentag; sonst Einkehr am Tourdatum", () => {
    const firstAt = Date.UTC(2026, 6, 11, 10, 0, 0);
    expect(stayDefaults({ ...f, dwellS: 42 * 60, firstAt }, tour)).toMatchObject({ kind: "stop", date: "2026-07-11", hint: "Pause von 42 min." });
    expect(stayDefaults(f, tour)).toMatchObject({ kind: "stop", date: "2026-07-10", hint: "" });
  });
});
