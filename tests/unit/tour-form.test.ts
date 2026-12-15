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
    expect(parseTourFormData(fd({ title: "x", status: "planned", type: "hike", visibility: "private", endDate: "2026-07-02" })).ok).toBe(false);
    expect(parseTourFormData(fd({ title: "x", status: "planned", type: "hike", visibility: "private", startTime: "08:00" })).ok).toBe(false);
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

describe("Freigabe-Gruppen im Formular", () => {
  const base = () => {
    const fd = new FormData();
    fd.set("title", "T");
    fd.set("status", "planned");
    fd.set("type", "hike");
    fd.set("visibility", "groups");
    return fd;
  };

  it("liest shareGroupIds (ohne Dubletten) aus mehreren Feldern", () => {
    const fd = base();
    const a = "11111111-1111-4111-8111-111111111111";
    const b = "22222222-2222-4222-8222-222222222222";
    fd.append("shareGroupIds", a);
    fd.append("shareGroupIds", b);
    fd.append("shareGroupIds", a);
    const r = parseTourFormData(fd);
    expect(r.ok && r.input.shareGroupIds).toEqual([a, b]);
  });

  it("ohne Auswahl leer, ungueltige IDs lehnen ab", () => {
    const r = parseTourFormData(base());
    expect(r.ok && r.input.shareGroupIds).toEqual([]);
    const fd = base();
    fd.append("shareGroupIds", "kaputt");
    expect(parseTourFormData(fd).ok).toBe(false);
  });
});
