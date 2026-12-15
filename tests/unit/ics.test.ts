import { describe, expect, it } from "vitest";
import { buildIcs, foldLine, icsDate, icsEscape, icsUtc } from "@/lib/ics";
import { appBaseUrl, icsFileName } from "@/lib/ics-http";

const NOW = new Date("2026-07-01T10:00:00Z");

describe("ics", () => {
  it("escaped Sonderzeichen", () => {
    expect(icsEscape("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
  });

  it("formatiert Zeitpunkte", () => {
    expect(icsUtc(new Date("2026-07-15T06:05:09Z"))).toBe("20260715T060509Z");
    expect(icsDate("2026-07-15")).toBe("20260715");
  });

  it("faltet lange Zeilen auf 75 Oktette, auch mit Umlauten", () => {
    const line = "DESCRIPTION:" + "Großglockner über den Stüdlgrat ".repeat(8);
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    const enc = new TextEncoder();
    parts.forEach((p, i) => {
      expect(enc.encode(p).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(p.startsWith(" ")).toBe(true);
    });
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
    expect(foldLine("kurz")).toBe("kurz");
  });

  it("ganztaegiger Termin mit exklusivem Ende, CRLF und Kalenderrahmen", () => {
    const ics = buildIcs([{ id: "t1", title: "Watzmann; Überschreitung", date: "2026-07-15" }], { now: NOW });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).not.toMatch(/[^\r]\n/);
    expect(ics).toContain("UID:tour-t1@tourenbuch");
    expect(ics).toContain("DTSTAMP:20260701T100000Z");
    expect(ics).toContain("DTSTART;VALUE=DATE:20260715");
    expect(ics).toContain("DTEND;VALUE=DATE:20260716");
    expect(ics).toContain("SUMMARY:Watzmann\\; Überschreitung");
  });

  it("Mehrtagestour endet am Folgetag des letzten Tags (Monatswechsel)", () => {
    const ics = buildIcs([{ id: "t2", title: "Hüttentour", date: "2026-07-30", endDate: "2026-07-31" }], { now: NOW });
    expect(ics).toContain("DTSTART;VALUE=DATE:20260730");
    expect(ics).toContain("DTEND;VALUE=DATE:20260801");
  });

  it("Termin mit Startzeit nutzt UTC und die geplante Dauer", () => {
    const ics = buildIcs(
      [{ id: "t3", title: "Früh los", date: "2026-07-15", startedAt: new Date("2026-07-15T04:30:00Z"), durationS: 5.5 * 3600 }],
      { now: NOW },
    );
    expect(ics).toContain("DTSTART:20260715T043000Z");
    expect(ics).toContain("DTEND:20260715T100000Z");
    expect(ics).not.toContain("VALUE=DATE");
  });

  it("Beschreibung mit Gipfeln, Kennzahlen, Link und GEO; mehrere Termine", () => {
    const ics = buildIcs(
      [
        { id: "a", title: "A", date: "2026-07-15", type: "alpine", peaks: ["Großglockner"], distanceM: 12500, ascentM: 1800, start: [12.69, 47.07], ownerName: "Anna", notes: "Seil mit" },
        { id: "b", title: "B", date: "2026-07-16" },
      ],
      { now: NOW, baseUrl: "https://tourenbuch.example/" },
    );
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(2);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("Tourtyp: Hochtour");
    expect(unfolded).toContain("Gipfel: Großglockner");
    expect(unfolded).toContain("12\\,5 km");
    expect(unfolded).toContain("1800 Hm Aufstieg");
    expect(unfolded).toContain("GEO:47.070000;12.690000");
    expect(unfolded).toContain("URL:https://tourenbuch.example/tours/a");
    expect(unfolded).toContain("Seil mit");
    expect(unfolded).toContain("DESCRIPTION:https://tourenbuch.example/tours/b");
  });

  it("leerer Feed ist ein gueltiger Kalender", () => {
    const ics = buildIcs([], { now: NOW });
    expect(ics).not.toContain("VEVENT");
    expect(ics).toContain("END:VCALENDAR");
  });

  it("Dateiname und Basis-URL", () => {
    expect(icsFileName("Großglockner über Stüdlgrat!")).toBe("Grossglockner-uber-Studlgrat");
    expect(icsFileName("???")).toBe("tour");
    const req = new Request("https://x.example/api/tours/1/ics");
    expect(appBaseUrl(req, "https://app.example/")).toBe("https://app.example");
    expect(appBaseUrl(req, "")).toBe("https://x.example");
  });
});
