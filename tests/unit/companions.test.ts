import { describe, expect, it } from "vitest";
import { addCompanion, chipsToInput, MAX_COMPANIONS, normalizeCompanions, parseCompanionInput, parseCompanionJson } from "@/lib/companions";

describe("Begleitung: Eingabe-Parsing", () => {
  it("nimmt App-Nutzer und Namen, verwirft Muell, Doppelte und den Besitzer", () => {
    const out = parseCompanionInput(
      [{ userId: "u1" }, { userId: "u1" }, { userId: "owner" }, { name: "  Max   Muster " }, { name: "max muster" }, { name: "   " }, null, 5, { foo: 1 }, { userId: 7 }],
      "owner",
    );
    expect(out).toEqual([{ userId: "u1" }, { name: "Max Muster" }]);
  });

  it("kein Array oder leer ergibt eine leere Liste", () => {
    expect(parseCompanionInput(undefined)).toEqual([]);
    expect(parseCompanionInput({ userId: "x" })).toEqual([]);
    expect(parseCompanionInput([])).toEqual([]);
  });

  it("begrenzt auf die Hoechstzahl und kuerzt lange Namen", () => {
    const many = Array.from({ length: MAX_COMPANIONS + 10 }, (_, i) => ({ name: `Person ${i}` }));
    expect(parseCompanionInput(many)).toHaveLength(MAX_COMPANIONS);
    const [long] = parseCompanionInput([{ name: "x".repeat(300) }]);
    expect(long && "name" in long && long.name!.length).toBe(80);
  });

  it("JSON-Text: leer ist leer, kaputtes JSON ist null", () => {
    expect(parseCompanionJson(null)).toEqual([]);
    expect(parseCompanionJson("")).toEqual([]);
    expect(parseCompanionJson("  ")).toEqual([]);
    expect(parseCompanionJson("{kaputt")).toBeNull();
    expect(parseCompanionJson('[{"userId":"a"},{"name":"Bea"}]')).toEqual([{ userId: "a" }, { name: "Bea" }]);
  });

  it("normalizeCompanions entfernt Duplikate ohne Beachtung der Schreibweise", () => {
    expect(normalizeCompanions([{ name: "Bea" }, { name: "BEA" }, { userId: "u" }, { userId: "u" }], "o")).toEqual([{ name: "Bea" }, { userId: "u" }]);
  });
});

describe("Begleitung: Chips im Editor", () => {
  it("addCompanion verhindert Doppelte und leere Namen", () => {
    let l = addCompanion([], { userId: "u1", name: "Bea Berger" });
    l = addCompanion(l, { userId: "u1", name: "Bea Berger" });
    l = addCompanion(l, { userId: null, name: "  Karl " });
    l = addCompanion(l, { userId: null, name: "karl" });
    l = addCompanion(l, { userId: null, name: "   " });
    expect(l).toEqual([
      { userId: "u1", name: "Bea Berger" },
      { userId: null, name: "Karl" },
    ]);
  });

  it("addCompanion stoppt bei der Hoechstzahl", () => {
    let l: ReturnType<typeof addCompanion> = [];
    for (let i = 0; i < MAX_COMPANIONS + 5; i++) l = addCompanion(l, { userId: null, name: `P${i}` });
    expect(l).toHaveLength(MAX_COMPANIONS);
  });

  it("chipsToInput: App-Nutzer per ID, Freitext per Name", () => {
    expect(chipsToInput([{ userId: "u1", name: "Bea" }, { userId: null, name: "Karl" }])).toEqual([{ userId: "u1" }, { name: "Karl" }]);
  });
});
