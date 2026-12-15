import { describe, expect, it } from "vitest";
import { parseDateDE, parseTimeDE } from "@/components/ui/de-date-time-input";

describe("deutsche Datums-/Zeiteingabe", () => {
  it("parst Datum", () => {
    expect(parseDateDE("01.07.2026")).toBe("2026-07-01");
    expect(parseDateDE("1.7.26")).toBe("2026-07-01");
    expect(parseDateDE("31.02.2026")).toBeNull();
    expect(parseDateDE("2026-07-01")).toBeNull();
  });
  it("parst Uhrzeit", () => {
    expect(parseTimeDE("8:30")).toBe("08:30");
    expect(parseTimeDE("0830")).toBe("08:30");
    expect(parseTimeDE("24:00")).toBeNull();
  });
});
