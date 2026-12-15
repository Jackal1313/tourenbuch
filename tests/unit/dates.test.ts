import { describe, expect, it } from "vitest";
import { addDays, berlinDate, berlinLocalToDate, berlinTime, daysBetween, formatDateDE, formatDuration, isIsoDate, parseDuration } from "@/lib/dates";

describe("Datums-Helfer", () => {
  it("validiert ISO-Daten", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("26-02-28")).toBe(false);
  });
  it("rechnet Berliner Ortszeit (Sommer/Winter)", () => {
    expect(berlinLocalToDate("2026-07-01", "08:30").toISOString()).toBe("2026-07-01T06:30:00.000Z");
    expect(berlinLocalToDate("2026-01-15", "08:30").toISOString()).toBe("2026-01-15T07:30:00.000Z");
  });
  it("Hin- und Rueckweg stimmen", () => {
    const d = berlinLocalToDate("2026-07-01", "23:30");
    expect(berlinDate(d)).toBe("2026-07-01");
    expect(berlinTime(d)).toBe("23:30");
    expect(berlinDate(new Date("2026-07-01T22:30:00Z"))).toBe("2026-07-02");
  });
  it("Tage rechnen", () => {
    expect(daysBetween("2026-12-10", "2026-12-15")).toBe(5);
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
  it("formatiert Datum und Dauer", () => {
    expect(formatDateDE("2026-07-01")).toBe("01.07.2026");
    expect(formatDuration(19800)).toBe("5:30");
    expect(formatDuration(3599)).toBe("1:00");
    expect(formatDuration(null)).toBe("");
  });
  it("liest Dauer-Eingaben", () => {
    expect(parseDuration("5:30")).toBe(19800);
    expect(parseDuration("5,5")).toBe(19800);
    expect(parseDuration("6")).toBe(21600);
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("abc")).toBeNull();
    expect(parseDuration("5:75")).toBeNull();
  });
});
