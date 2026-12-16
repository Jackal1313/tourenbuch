import { describe, expect, it } from "vitest";
import { parseTourFormData } from "@/lib/tour-form";

function fd(values: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}
const base = { title: "Testtour", status: "done", type: "mountain_hike", visibility: "private", date: "2026-07-01" };

describe("Tourformular-Validierung", () => {
  it("akzeptiert Minimaldaten und setzt Defaults", () => {
    const r = parseTourFormData(fd(base));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.input).toMatchObject({ title: "Testtour", date: "2026-07-01", endDate: null, distanceM: null, difficulties: [], peaks: [], notes: null, rating: null });
    }
  });

  it("rechnet km/h:mm in Meter/Sekunden um und akzeptiert Dezimalkomma", () => {
    const r = parseTourFormData(fd({ ...base, distanceKm: "12,5", ascentM: "1200", descentM: "1190", duration: "5:30", maxAltM: "3798", rating: "4", startTime: "07:15" }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.input).toMatchObject({ distanceM: 12500, ascentM: 1200, descentM: 1190, durationS: 19800, maxAltM: 3798, rating: 4, startTime: "07:15" });
  });

  it("verlangt einen Titel", () => {
    const r = parseTourFormData(fd({ ...base, title: "   " }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors.title).toBeTruthy();
  });

  it("lehnt ungueltige Enum-Werte, Zahlen und Datumsangaben ab", () => {
    expect(parseTourFormData(fd({ ...base, status: "kaputt" })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, type: "fliegen" })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, distanceKm: "abc" })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, ascentM: "-5" })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, date: "2026-02-31" })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, duration: "viel" })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, rating: "6" })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, startTime: "25:00" })).ok).toBe(false);
  });

  it("prueft Enddatum und Zeit gegen das Startdatum", () => {
    const early = parseTourFormData(fd({ ...base, endDate: "2026-06-30" }));
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.fieldErrors.endDate).toBeTruthy();
    expect(parseTourFormData(fd({ title: "x", status: "idea", type: "hike", visibility: "private", endDate: "2026-07-02" })).ok).toBe(false);
    expect(parseTourFormData(fd({ title: "x", status: "idea", type: "hike", visibility: "private", startTime: "08:00" })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, endDate: "2026-07-03" })).ok).toBe(true);
  });

  it("prueft Schwierigkeiten gegen die Skala", () => {
    const ok = parseTourFormData(fd({ ...base, difficulties: JSON.stringify([{ scale: "sac_hiking", grade: "T3" }, { scale: "free", grade: "kombiniert" }]) }));
    expect(ok.ok).toBe(true);
    const bad = parseTourFormData(fd({ ...base, difficulties: JSON.stringify([{ scale: "sac_hiking", grade: "ZS" }]) }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.fieldErrors.difficulties).toBeTruthy();
  });

  it("prueft Gipfel und Routen", () => {
    const peaks = [{ osmId: 123, name: "Großglockner", ele: 3798, up: { routeId: null, name: "Stüdlgrat", scale: "sac_alpine", grade: "ZS" }, down: { name: "Normalweg" } }];
    const r = parseTourFormData(fd({ ...base, peaks: JSON.stringify(peaks) }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.input.peaks[0]).toMatchObject({ name: "Großglockner", up: { name: "Stüdlgrat" }, down: { name: "Normalweg" } });
    expect(parseTourFormData(fd({ ...base, peaks: JSON.stringify([{ name: "" }]) })).ok).toBe(false);
    expect(parseTourFormData(fd({ ...base, peaks: JSON.stringify([{ name: "X", up: { routeId: "keine-uuid", name: "R" } }]) })).ok).toBe(false);
  });

  it("meldet kaputtes JSON als Fehler statt zu werfen", () => {
    expect(parseTourFormData(fd({ ...base, peaks: "{kaputt" })).ok).toBe(false);
  });
});

describe("Status und Abbruch im Formular", () => {
  const base = (status: string, visibility = "private") => {
    const fd = new FormData();
    fd.set("title", "T");
    fd.set("status", status);
    fd.set("type", "hike");
    fd.set("visibility", visibility);
    return fd;
  };

  it("abgebrochen nur bei gemachten Touren", () => {
    const done = base("done");
    done.set("aborted", "on");
    const r = parseTourFormData(done);
    expect(r.ok && r.input.aborted).toBe(true);
    const idea = base("idea");
    idea.set("aborted", "on");
    const r2 = parseTourFormData(idea);
    expect(r2.ok && r2.input.aborted).toBe(false);
    const plain = parseTourFormData(base("done"));
    expect(plain.ok && plain.input.aborted).toBe(false);
  });

  it("alte Werte (geplant, Gruppen) werden abgelehnt", () => {
    expect(parseTourFormData(base("planned")).ok).toBe(false);
    expect(parseTourFormData(base("aborted")).ok).toBe(false);
    expect(parseTourFormData(base("done", "groups")).ok).toBe(false);
    expect(parseTourFormData(base("idea", "all_users")).ok).toBe(true);
  });
});

describe("Tourformular: Begleitung", () => {
  it("liest das JSON-Feld companions", () => {
    const r = parseTourFormData(fd({ ...base, companions: JSON.stringify([{ userId: "u1" }, { name: "Karl" }, { name: "karl" }]) }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.input.companions).toEqual([{ userId: "u1" }, { name: "Karl" }]);
  });

  it("ohne Feld: leere Begleitung", () => {
    const r = parseTourFormData(fd(base));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.input.companions).toEqual([]);
  });

  it("kaputtes JSON wird abgelehnt", () => {
    const r = parseTourFormData(fd({ ...base, companions: "{nope" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors.companions).toBeTruthy();
  });
});
