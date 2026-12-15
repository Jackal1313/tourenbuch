import { describe, expect, it } from "vitest";
import { computeHutBookStats, normalizeVisit, parseVisitFormData, visitFormSchema, type StatVisit } from "@/lib/hut-visits";

const REF = "hutres:12";
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("Besuch-Eingabe", () => {
  it("Einkehr hat 0 Naechte, Uebernachtung mindestens 1; Saison aus dem Datum", () => {
    const p1 = parseVisitFormData(fd({ hutRef: REF, kind: "stop", nights: "3", date: "2026-07-10" }));
    expect(p1).toMatchObject({ ok: true, input: { kind: "stop", nights: 0, season: "summer", winterraum: false } });
    const p2 = parseVisitFormData(fd({ hutRef: REF, kind: "overnight", nights: "0", date: "2027-02-10", winterraum: "on" }));
    expect(p2).toMatchObject({ ok: true, input: { kind: "overnight", nights: 1, season: "winter", winterraum: true } });
  });

  it("gewaehlte Saison hat Vorrang vor dem Vorschlag", () => {
    const p = parseVisitFormData(fd({ hutRef: REF, kind: "overnight", date: "2026-07-10", season: "winter" }));
    expect(p).toMatchObject({ ok: true, input: { season: "winter" } });
  });

  it("Pflichtfelder und Grenzen", () => {
    expect(parseVisitFormData(fd({ hutRef: "quatsch", kind: "stop" })).ok).toBe(false);
    expect(parseVisitFormData(fd({ hutRef: REF, kind: "stop", date: "2026-13-40" })).ok).toBe(false);
    expect(parseVisitFormData(fd({ hutRef: REF, kind: "stop", rating: "6" })).ok).toBe(false);
    expect(parseVisitFormData(fd({ hutRef: REF, kind: "overnight", nights: "100" })).ok).toBe(false);
    const ok = parseVisitFormData(fd({ hutRef: REF, kind: "stop", rating: "4", notes: "  gut  " }));
    expect(ok).toMatchObject({ ok: true, input: { rating: 4, notes: "gut", date: null, tourId: null } });
  });

  it("normalizeVisit ohne Datum: keine Saison; Skitour erzwingt Winter", () => {
    const base = visitFormSchema.parse({ hutRef: REF, kind: "overnight", winterraum: false });
    expect(normalizeVisit(base).season).toBeNull();
    const dated = visitFormSchema.parse({ hutRef: REF, kind: "overnight", date: "2026-05-20", winterraum: false });
    expect(normalizeVisit(dated, "ski_tour").season).toBe("winter");
  });
});

describe("Huettenbuch-Statistik", () => {
  const v = (hutRef: string, o: Partial<StatVisit> = {}): StatVisit => ({ hutRef, date: "2026-07-01", nights: 1, kind: "overnight", season: "summer", rating: null, ...o });

  it("leer", () => {
    expect(computeHutBookStats([])).toMatchObject({ huts: 0, visits: 0, nights: 0, favorite: null, byYear: [] });
  });

  it("zaehlt Huetten, Besuche, Naechte, Arten und Saisons", () => {
    const s = computeHutBookStats([
      v("hutres:1", { nights: 2 }),
      v("hutres:1", { nights: 0, kind: "stop", date: "2025-02-01", season: "winter" }),
      v("hutres:2", { nights: 1, date: "2025-08-01" }),
      v("osm:n3", { nights: 0, kind: "stop", date: null, season: null }),
    ]);
    expect(s).toMatchObject({ huts: 3, visits: 4, nights: 3, overnightHuts: 2, stopHuts: 2, summerVisits: 2, winterVisits: 1 });
    expect(s.byYear).toEqual([
      { year: 2025, visits: 2, nights: 1 },
      { year: 2026, visits: 1, nights: 2 },
    ]);
    expect(s.top[0]).toMatchObject({ hutRef: "hutres:1", visits: 2, nights: 2 });
  });

  it("Lieblingshuette: beste Durchschnittsbewertung, dann Besuche; ohne Bewertungen die meistbesuchte", () => {
    const rated = computeHutBookStats([
      v("hutres:1", { rating: 5 }),
      v("hutres:2", { rating: 4 }),
      v("hutres:2", { rating: 5 }),
      v("hutres:3", { rating: 5 }),
      v("hutres:3", { rating: 5 }),
    ]);
    expect(rated.favorite).toMatchObject({ hutRef: "hutres:3", avgRating: 5, visits: 2 });
    const unrated = computeHutBookStats([v("hutres:1"), v("hutres:2"), v("hutres:2", { nights: 3 })]);
    expect(unrated.favorite).toMatchObject({ hutRef: "hutres:2", visits: 2, avgRating: null });
  });
});
