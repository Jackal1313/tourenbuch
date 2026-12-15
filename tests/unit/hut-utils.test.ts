import { describe, expect, it } from "vitest";
import {
  applyOverrides,
  bookingLinks,
  mailHref,
  parseOverrideValue,
  refToSlug,
  safeWebsite,
  selfCateringFromCategory,
  slugToRef,
  suggestSeason,
  telHref,
  type HutView,
} from "@/lib/hut-utils";

const hut = (o: Partial<HutView> = {}): HutView => ({ ref: "hutres:1", src: "hr", name: "Testhütte", lat: 47, lon: 12, ele: 2000, beds: 50, selfCatering: false, booking: "hut-reservation", ...o });

describe("Saison-Vorschlag", () => {
  it("Dezember bis April = Winter, sonst Sommer", () => {
    expect(suggestSeason("2026-07-15")).toBe("summer");
    expect(suggestSeason("2026-05-01")).toBe("summer");
    expect(suggestSeason("2026-11-30")).toBe("summer");
    expect(suggestSeason("2026-12-01")).toBe("winter");
    expect(suggestSeason("2027-02-10")).toBe("winter");
    expect(suggestSeason("2027-04-30")).toBe("winter");
  });
  it("Ski- und Schneeschuhtouren sind immer Winter; ohne Datum null", () => {
    expect(suggestSeason("2026-05-20", "ski_tour")).toBe("winter");
    expect(suggestSeason("2026-10-20", "snowshoe")).toBe("winter");
    expect(suggestSeason("2026-07-20", "hike")).toBe("summer");
    expect(suggestSeason(null)).toBeNull();
    expect(suggestSeason("kaputt")).toBeNull();
  });
});

describe("Selbstversorger aus Kategorie", () => {
  it.each([
    ["Biwak", true],
    ["Selbstversorgerhütte", true],
    ["Kategorie I", false],
    ["Kategorie III", false],
    ["Jugendherberge/Jugendheim", false],
    ["sonstige", null],
    ["-", null],
    [null, null],
  ])("%s -> %s", (cat, expected) => {
    expect(selfCateringFromCategory(cat)).toBe(expected);
  });
});

describe("Referenzen", () => {
  it("Slug-Rundreise ohne Doppelpunkt in der URL", () => {
    for (const ref of ["hutres:12", "osm:n123", "osm:w9", "custom:123e4567-e89b-12d3-a456-426614174000"]) {
      expect(refToSlug(ref)).not.toContain(":");
      expect(slugToRef(refToSlug(ref))).toBe(ref);
    }
    expect(slugToRef("quatsch")).toBeNull();
    expect(slugToRef("osm-123")).toBeNull();
  });
});

describe("Kontakt- und Buchungslinks", () => {
  it("tel/mailto/Website nur mit sinnvollen Werten", () => {
    expect(telHref("+43 (0)4876 / 8209")).toBe("tel:+4304876" + "8209");
    expect(telHref("12")).toBeNull();
    expect(mailHref("info@huette.at", "Anfrage")).toBe("mailto:info@huette.at?subject=Anfrage");
    expect(mailHref("kein mail")).toBeNull();
    expect(safeWebsite("www.huette.at")).toBe("https://www.huette.at/");
    expect(safeWebsite("javascript:alert(1)")).toBeNull();
    expect(safeWebsite("")).toBeNull();
  });

  it("hut-reservation.org: Buchungsassistent der Huette", () => {
    const links = bookingLinks(hut({ ref: "hutres:24" }));
    expect(links[0]).toMatchObject({ url: "https://www.hut-reservation.org/reservation/book-hut/24/wizard", external: true });
  });

  it("Huetten-Holiday: Slug; E-Mail-Anfrage: mailto; Hutres nur mit Basis-URL", () => {
    expect(bookingLinks(hut({ booking: "huetten-holiday", ref: "hutres:10024", slug: "memminger-huette" }))[0]!.url).toBe("https://www.huetten-holiday.com/huts/memminger-huette");
    expect(bookingLinks(hut({ booking: "huetten-holiday", ref: "hutres:10024", slug: "../boese" }))).toEqual([]);
    const mail = bookingLinks(hut({ booking: "email", ref: "hutres:10025", email: "a@b.at" }));
    expect(mail[0]).toMatchObject({ url: expect.stringContaining("mailto:a@b.at"), external: false });
    expect(bookingLinks(hut()).some((l) => l.label.includes("Hutres"))).toBe(false);
    const withBase = bookingLinks(hut(), "https://hutres.example.com");
    expect(withBase.at(-1)).toMatchObject({ label: "In Hutres öffnen", url: "https://hutres.example.com/" });
    expect(bookingLinks(hut(), "javascript:x").some((l) => l.label.includes("Hutres"))).toBe(false);
  });

  it("direkt: Website als Ausweichlink; OSM-Huette ohne Hutres-Link", () => {
    expect(bookingLinks(hut({ ref: "osm:n1", src: "osm", booking: "direct", website: "https://x.at" }), "https://hutres.example.com")).toEqual([
      { label: "Website der Hütte", url: "https://x.at/", external: true },
    ]);
  });
});

describe("Korrekturen (Overrides)", () => {
  it("wendet erlaubte Felder an, ohne die Eingabe zu veraendern", () => {
    const base = hut({ phone: "alt" });
    const out = applyOverrides(base, new Map<string, unknown>([["phone", "+43 1"], ["ele", 2100], ["selfCatering", true], ["notes", "Winterraum offen"], ["lat", 1], ["name", 5]]));
    expect(out).toMatchObject({ phone: "+43 1", ele: 2100, selfCatering: true, notes: "Winterraum offen", lat: 47, name: "Testhütte" });
    expect(out.overridden).toEqual(["phone", "ele", "selfCatering", "notes"]);
    expect(base.phone).toBe("alt");
    expect(base.overridden).toBeUndefined();
  });

  it("parseOverrideValue validiert je Feldtyp", () => {
    expect(parseOverrideValue("ele", "2.100")).toBeUndefined();
    expect(parseOverrideValue("ele", "2100")).toBe(2100);
    expect(parseOverrideValue("ele", 99999)).toBeUndefined();
    expect(parseOverrideValue("phone", "  +43 1 ")).toBe("+43 1");
    expect(parseOverrideValue("phone", "")).toBeNull();
    expect(parseOverrideValue("selfCatering", "false")).toBe(false);
    expect(parseOverrideValue("selfCatering", "vielleicht")).toBeUndefined();
    expect(parseOverrideValue("notes", "x".repeat(5000))).toBeUndefined();
  });
});
