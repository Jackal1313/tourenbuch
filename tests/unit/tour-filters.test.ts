import { describe, expect, it } from "vitest";
import { gradesFrom, parseTourFilters, tourFiltersToSearchParams } from "@/lib/tour-filters";

describe("Tour-Filter aus URL", () => {
  it("liest alle Filter", () => {
    const f = parseTourFilters(
      new URLSearchParams("status=done&status=idea&type=alpine&year=2026&q=%20glockner%20&person=u1&scale=sac_alpine&grade=ZS&sort=date_asc&tab=done&aborted=1"),
    );
    expect(f).toEqual({
      tab: "done",
      aborted: true,
      status: ["done", "idea"],
      type: ["alpine"],
      year: [2026],
      search: "glockner",
      person: "u1",
      difficultyScale: "sac_alpine",
      gradeFrom: "ZS",
      sort: "date_asc",
    });
  });

  it("ignoriert ungueltige Werte", () => {
    const f = parseTourFilters({ status: "kaputt", type: "x", year: "abc", scale: "unbekannt", grade: "ZS", sort: "zufall", tab: "alle", aborted: "vielleicht" });
    expect(f).toEqual({});
  });

  it("verwirft Grad, der nicht zur Skala passt", () => {
    expect(parseTourFilters({ scale: "sac_hiking", grade: "ZS" })).toEqual({ difficultyScale: "sac_hiking" });
  });

  it("akzeptiert Komma-getrennte Status und Objekt-Parameter", () => {
    expect(parseTourFilters({ status: "done,idea,planned" }).status).toEqual(["done", "idea"]);
    expect(parseTourFilters({ aborted: "0" }).aborted).toBe(false);
  });

  it("Roundtrip Filter -> Query -> Filter", () => {
    const f = parseTourFilters(new URLSearchParams("status=done&year=2025&q=a&scale=sac_hiking&grade=T3&tab=shared&aborted=0"));
    expect(parseTourFilters(tourFiltersToSearchParams(f))).toEqual(f);
  });

  it("Mehrfachauswahl fuer Jahre, Typen und Tourenpartner", () => {
    const f = parseTourFilters(new URLSearchParams([["year", "2025"], ["year", "2024"], ["type", "alpine"], ["type", "hike"], ["with", "u:abc"], ["with", "n:Huber, Hans"], ["with", "x:kaputt"]]));
    expect(f.year).toEqual([2025, 2024]);
    expect(f.companion).toEqual(["u:abc", "n:Huber, Hans"]);
    expect(parseTourFilters(tourFiltersToSearchParams(f))).toEqual(f);
  });

  it("Grade ab einem Mindestgrad", () => {
    expect(gradesFrom("sac_hiking", "T4")).toEqual(["T4", "T5", "T6"]);
    expect(gradesFrom("free", "x")).toEqual(["x"]);
  });
});
