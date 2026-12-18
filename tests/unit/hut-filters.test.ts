import { describe, expect, it } from "vitest";
import { filterHuts, hasActiveHutFilters, hutFiltersToSearchParams, parseHutFilters, type OwnVisitIndex } from "@/lib/hut-filters";
import type { HutView } from "@/lib/hut-utils";

const h = (ref: string, name: string, o: Partial<HutView> = {}): HutView => ({ ref: ref as HutView["ref"], src: "hr", name, lat: 47, lon: 12, ele: 2000, beds: 40, selfCatering: false, booking: "hut-reservation", ...o });
const HUTS: HutView[] = [
  h("hutres:1", "Stüdlhütte", { range: "Glocknergruppe", club: "Deutscher Alpenverein", booking: "direct", src: "caa" }),
  h("hutres:2", "Hohganthütte SAC", { range: "Berner Alpen", club: "SAC Emmental" }),
  h("hutres:10003", "Biwak Nord", { range: "Glocknergruppe", selfCatering: true, booking: "direct", src: "caa" }),
  h("osm:n1", "Notunterkunft", { src: "osm", booking: "direct", selfCatering: null }),
];
const own: OwnVisitIndex = new Map([
  ["hutres:1", [{ kind: "overnight", season: "summer" }, { kind: "stop", season: "winter" }]],
  ["hutres:2", [{ kind: "stop", season: "summer" }]],
]);
const refs = (f: string) => filterHuts(HUTS, parseHutFilters(new URLSearchParams(f)), own).map((x) => x.ref);

describe("Huetten-Filter", () => {
  it("besucht / unbesucht / alle", () => {
    expect(refs("visited=yes")).toEqual(["hutres:1", "hutres:2"]);
    expect(refs("visited=no")).toEqual(["hutres:10003", "osm:n1"]);
    expect(refs("visited=all")).toEqual(["hutres:1", "hutres:2", "hutres:10003", "osm:n1"]);
  });
  it("ohne visited-Parameter gilt der Standard 'nur besucht'", () => {
    expect(refs("")).toEqual(["hutres:1", "hutres:2"]);
    expect(refs("q=biwak")).toEqual([]);
    expect(refs("visited=vielleicht")).toEqual(["hutres:1", "hutres:2"]);
    expect(parseHutFilters(new URLSearchParams("")).visited).toBe("yes");
  });
  it("Standard zaehlt nicht als aktiver Filter, 'alle' und 'unbesucht' schon", () => {
    expect(hasActiveHutFilters(parseHutFilters(new URLSearchParams("")))).toBe(false);
    expect(hasActiveHutFilters(parseHutFilters(new URLSearchParams("visited=yes")))).toBe(false);
    expect(hasActiveHutFilters(parseHutFilters(new URLSearchParams("visited=all")))).toBe(true);
    expect(hasActiveHutFilters(parseHutFilters(new URLSearchParams("visited=no")))).toBe(true);
    expect(hasActiveHutFilters(parseHutFilters(new URLSearchParams("sc=yes")))).toBe(true);
  });
  it("Auswahl 'alle' bleibt in der URL erhalten, Standard wird nicht geschrieben", () => {
    expect(hutFiltersToSearchParams(parseHutFilters(new URLSearchParams("visited=all"))).get("visited")).toBe("all");
    expect(hutFiltersToSearchParams(parseHutFilters(new URLSearchParams("visited=no"))).get("visited")).toBe("no");
    expect(hutFiltersToSearchParams(parseHutFilters(new URLSearchParams(""))).has("visited")).toBe(false);
    expect(parseHutFilters(hutFiltersToSearchParams(parseHutFilters(new URLSearchParams("visited=all")))).visited).toBe("all");
  });
  it("Uebernachtung/Einkehr und Saison beziehen sich auf eigene Besuche (gemeinsam am selben Besuch)", () => {
    expect(refs("kind=overnight")).toEqual(["hutres:1"]);
    expect(refs("kind=stop")).toEqual(["hutres:1", "hutres:2"]);
    expect(refs("season=winter")).toEqual(["hutres:1"]);
    expect(refs("kind=overnight&season=winter")).toEqual([]);
    expect(refs("kind=stop&season=winter")).toEqual(["hutres:1"]);
  });
  it("Gebirge, Selbstversorger, buchbar ueber, Verein, Name", () => {
    expect(refs("range=Glocknergruppe&visited=all")).toEqual(["hutres:1", "hutres:10003"]);
    expect(refs("range=Glocknergruppe")).toEqual(["hutres:1"]);
    expect(refs("sc=yes&visited=all")).toEqual(["hutres:10003"]);
    expect(refs("sc=no")).toEqual(["hutres:1", "hutres:2"]);
    expect(refs("booking=hut-reservation")).toEqual(["hutres:2"]);
    expect(refs("club=alpenverein")).toEqual(["hutres:1"]);
    expect(refs("q=studlhutte")).toEqual(["hutres:1"]);
    expect(refs("q=Stüdl")).toEqual(["hutres:1"]);
    expect(refs("q=biwak&visited=no")).toEqual(["hutres:10003"]);
  });
  it("ungueltige Werte werden ignoriert, Parameter laufen hin und zurueck", () => {
    expect(parseHutFilters(new URLSearchParams("visited=vielleicht&kind=x&season=y&sc=z&booking=q&page=-3"))).toEqual({ visited: "yes" });
    const f = parseHutFilters(new URLSearchParams("q=a&visited=yes&kind=stop&season=winter&range=R&sc=yes&booking=email&club=C&page=2"));
    expect(parseHutFilters(hutFiltersToSearchParams(f))).toEqual(f);
  });
});
