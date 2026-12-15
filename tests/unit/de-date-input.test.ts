import { describe, expect, it } from "vitest";
import { parseDateDE, parseTimeDE } from "@/components/ui/de-date-time-input";
import { expandTwoDigitYear, rawDateErrorForPrefix, rawInputError } from "@/lib/de-date-input";
import { parseVisitFormData } from "@/lib/hut-visits";
import { parseTourFormData } from "@/lib/tour-form";

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("deutsche Datums-/Zeiteingabe", () => {
  it("parst Datum", () => {
    expect(parseDateDE("01.07.2026")).toBe("2026-07-01");
    expect(parseDateDE("1.7.26")).toBe("2026-07-01");
    expect(parseDateDE("31.02.2026")).toBeNull();
    expect(parseDateDE("2026-07-01")).toBeNull();
  });
  it("zweistellige Jahre: Jahrhundertfenster (> 30 -> 19xx, sonst 20xx)", () => {
    expect(expandTwoDigitYear(30)).toBe(2030);
    expect(expandTwoDigitYear(31)).toBe(1931);
    expect(parseDateDE("1.7.98")).toBe("1998-07-01");
    expect(parseDateDE("1.7.05")).toBe("2005-07-01");
    expect(parseDateDE("1.7.30")).toBe("2030-07-01");
  });
  it("parst Uhrzeit", () => {
    expect(parseTimeDE("8:30")).toBe("08:30");
    expect(parseTimeDE("0830")).toBe("08:30");
    expect(parseTimeDE("24:00")).toBeNull();
  });
});

describe("Rohtext-Pruefung auf dem Server", () => {
  it("meldet nicht lesbaren Rohtext, ignoriert leeren/fehlenden", () => {
    expect(rawInputError(fd({ date: "", date__raw: "32.13.2026" }), "date", "date")).toMatch(/Ungültiges Datum/);
    expect(rawInputError(fd({ date: "2026-07-01", date__raw: "1.7.26" }), "date", "date")).toBeNull();
    expect(rawInputError(fd({ date: "", date__raw: "  " }), "date", "date")).toBeNull();
    expect(rawInputError(fd({ date: "" }), "date", "date")).toBeNull();
    expect(rawInputError(fd({ t: "", t__raw: "25:00" }), "t", "time")).toMatch(/Uhrzeit/);
    expect(rawDateErrorForPrefix(fd({ "hutdate-a__raw": "1.7.26", "hutdate-b__raw": "x" }), "hutdate-")).toMatch(/Datum/);
  });

  it("Tourformular: Feldfehler statt still leerem Datum", () => {
    const base = { title: "T", status: "done", type: "hike", visibility: "private" };
    const bad = parseTourFormData(fd({ ...base, date: "", date__raw: "31.02.2026", startTime: "", startTime__raw: "8 Uhr" }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.fieldErrors.date).toMatch(/Ungültiges Datum/);
      expect(bad.fieldErrors.startTime).toMatch(/Uhrzeit/);
    }
    const hut = parseTourFormData(fd({ ...base, "hutdate-x": "", "hutdate-x__raw": "gestern" }));
    expect(hut.ok).toBe(false);
    if (!hut.ok) expect(hut.fieldErrors.huts).toMatch(/Hütten/);
    expect(parseTourFormData(fd({ ...base, date: "2026-07-01", date__raw: "1.7.26" })).ok).toBe(true);
  });

  it("Huettenbesuch: Fehler bei ungueltigem Datum", () => {
    const res = parseVisitFormData(fd({ hutRef: "hutres:1", date: "", date__raw: "30.02.2026", kind: "stop" }));
    expect(res).toMatchObject({ ok: false, message: expect.stringMatching(/Ungültiges Datum/) });
  });
});
