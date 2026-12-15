import { describe, expect, it } from "vitest";
import { hutSuggestionMode, type HutSuggestionState } from "@/lib/hut-suggestions";

const base: HutSuggestionState = {
  userId: "u1",
  ownerId: "u1",
  status: "done",
  hasTrack: true,
  hutCount: 0,
  unvisitedCount: 0,
  dismissed: false,
};
const mode = (o: Partial<HutSuggestionState> = {}) => hutSuggestionMode({ ...base, ...o });

describe("hutSuggestionMode", () => {
  it("schlaegt bei Track ohne Huetten Track-Vorschlaege vor", () => {
    expect(mode()).toBe("track");
    expect(mode({ status: "planned" })).toBe("track");
  });
  it("nur fuer den Besitzer", () => {
    expect(mode({ userId: "u2" })).toBeNull();
    expect(mode({ userId: null })).toBeNull();
  });
  it("nichts ohne Track oder bei vorhandenen Huetten (ohne offene Besuche)", () => {
    expect(mode({ hasTrack: false })).toBeNull();
    expect(mode({ hutCount: 2 })).toBeNull();
  });
  it("Ablehnung bleibt", () => {
    expect(mode({ dismissed: true })).toBeNull();
    expect(mode({ dismissed: true, hutCount: 1, unvisitedCount: 1 })).toBeNull();
  });
  it("Besuchsbestaetigung nur bei gemachten Touren mit Huetten ohne Besuch", () => {
    expect(mode({ hutCount: 2, unvisitedCount: 1 })).toBe("confirm");
    expect(mode({ hutCount: 2, unvisitedCount: 1, status: "aborted" })).toBe("confirm");
    expect(mode({ hutCount: 2, unvisitedCount: 1, status: "planned" })).toBeNull();
    expect(mode({ hutCount: 2, unvisitedCount: 1, hasTrack: false })).toBe("confirm");
  });
});
