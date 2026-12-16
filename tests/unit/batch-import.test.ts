import { describe, expect, it } from "vitest";
import {
  checkBatchFile,
  findBatchInternalDuplicates,
  isLikelyDuplicate,
  limitBatchFiles,
  MAX_BATCH_FILES,
  parseBatchKind,
  suggestTitle,
  titleFromFileName,
  validateBatchRow,
} from "@/lib/batch-import";

describe("Dateipruefung", () => {
  it("erlaubt GPX/FIT (auch .gz), lehnt Rest, leere und zu grosse Dateien ab", () => {
    expect(checkBatchFile("a.gpx", 100)).toBeNull();
    expect(checkBatchFile("A.FIT", 100)).toBeNull();
    expect(checkBatchFile("a.gpx.gz", 100)).toBeNull();
    expect(checkBatchFile("a.jpg", 100)).toMatch(/GPX|FIT/);
    expect(checkBatchFile("a.gpx", 0)).toMatch(/leer/);
    expect(checkBatchFile("a.gpx", 16 * 1024 * 1024)).toMatch(/15 MB/);
  });

  it("begrenzt die Anzahl je Durchgang", () => {
    const files = Array.from({ length: 25 }, (_, i) => i);
    expect(limitBatchFiles(files)).toMatchObject({ skipped: 5 });
    expect(limitBatchFiles(files).accepted).toHaveLength(MAX_BATCH_FILES);
    expect(limitBatchFiles(files, 18)).toMatchObject({ skipped: 23, accepted: [0, 1] });
    expect(limitBatchFiles([1], 20)).toEqual({ accepted: [], skipped: 1 });
  });

  it("parseBatchKind: Standard Idee", () => {
    expect(parseBatchKind(undefined)).toBe("idea");
    expect(parseBatchKind("done")).toBe("done");
    expect(parseBatchKind(["done", "idea"])).toBe("done");
    expect(parseBatchKind("quatsch")).toBe("idea");
  });
});

describe("Titelvorschlag", () => {
  it("bereinigt Dateinamen", () => {
    expect(titleFromFileName("Mein_Gipfel-Tag.gpx.gz")).toBe("Mein Gipfel-Tag");
    expect(titleFromFileName("x.FIT")).toBe("x");
  });

  it("nimmt GPX-Namen, sonst Dateinamen, sonst Gipfel", () => {
    expect(suggestTitle("Zugspitze Gipfeltour", "a.gpx")).toBe("Zugspitze Gipfeltour");
    expect(suggestTitle(null, "Watzmann_Ueberschreitung.gpx")).toBe("Watzmann Ueberschreitung");
    expect(suggestTitle("Track 1", "activity_123.fit", ["Hocheck"])).toBe("Hocheck-Tour");
    expect(suggestTitle(null, "route.gpx", [])).toBe("route");
    expect(suggestTitle("  ", "", [])).toBe("Tour");
  });
});

describe("Dubletten", () => {
  const a = { date: "2026-07-12", distanceM: 10_000 };
  it("gleiches Datum und Distanz innerhalb 5 %", () => {
    expect(isLikelyDuplicate(a, { date: "2026-07-12", distanceM: 10_400 })).toBe(true);
    expect(isLikelyDuplicate(a, { date: "2026-07-12", distanceM: 9_600 })).toBe(true);
    expect(isLikelyDuplicate(a, { date: "2026-07-12", distanceM: 10_600 })).toBe(false);
    expect(isLikelyDuplicate(a, { date: "2026-07-13", distanceM: 10_000 })).toBe(false);
  });

  it("ohne Datum oder Distanz nie", () => {
    expect(isLikelyDuplicate({ date: null, distanceM: 10_000 }, { date: null, distanceM: 10_000 })).toBe(false);
    expect(isLikelyDuplicate(a, { date: "2026-07-12", distanceM: null })).toBe(false);
    expect(isLikelyDuplicate(a, { date: "2026-07-12", distanceM: 0 })).toBe(false);
  });

  it("findet Dubletten innerhalb eines Durchgangs", () => {
    const map = findBatchInternalDuplicates([
      { key: "a", date: "2026-07-12", distanceM: 10_000 },
      { key: "b", date: "2026-07-12", distanceM: 10_100 },
      { key: "c", date: "2026-07-12", distanceM: 20_000 },
      { key: "d", date: null, distanceM: 10_000 },
    ]);
    expect(map.get("a")).toEqual(["b"]);
    expect(map.get("b")).toEqual(["a"]);
    expect(map.has("c")).toBe(false);
    expect(map.has("d")).toBe(false);
  });
});

describe("Zeilenvalidierung", () => {
  const base = { title: " Tour ", date: "2026-07-12", type: "hike", peaks: [], huts: [] };
  it("gemacht braucht ein Datum, Idee nicht", () => {
    expect(validateBatchRow("done", base)).toMatchObject({ ok: true, row: { title: "Tour" } });
    expect(validateBatchRow("done", { ...base, date: null })).toMatchObject({ ok: false, error: expect.stringContaining("Datum") });
    expect(validateBatchRow("idea", { ...base, date: null })).toMatchObject({ ok: true, row: { date: null } });
    expect(validateBatchRow("idea", { ...base, date: "" })).toMatchObject({ ok: false });
  });

  it("lehnt leeren Titel, ungueltiges Datum, Typ und Huette ab", () => {
    expect(validateBatchRow("idea", { ...base, title: "  " })).toMatchObject({ ok: false });
    expect(validateBatchRow("done", { ...base, date: "2026-02-31" })).toMatchObject({ ok: false });
    expect(validateBatchRow("done", { ...base, type: "flug" })).toMatchObject({ ok: false });
    expect(validateBatchRow("done", { ...base, huts: [{ ref: "kaputt" }] })).toMatchObject({ ok: false });
    expect(validateBatchRow("done", null)).toMatchObject({ ok: false });
  });
});

describe("Mehrfach-Import: Begleitung je Zeile", () => {
  const baseRow = { title: "Tour", date: "2026-07-01", type: "mountain_hike" };
  it("uebernimmt bereinigte Begleitung", () => {
    const r = validateBatchRow("done", { ...baseRow, companions: [{ userId: "u1" }, { name: " Karl " }, { name: "KARL" }, { bad: true }] });
    expect(r).toMatchObject({ ok: true, row: { companions: [{ userId: "u1" }, { name: "Karl" }] } });
  });
  it("ohne Feld: leere Begleitung", () => {
    expect(validateBatchRow("done", baseRow)).toMatchObject({ ok: true, row: { companions: [] } });
  });
  it("lehnt zu viele Eintraege oder falsche Form ab", () => {
    expect(validateBatchRow("done", { ...baseRow, companions: Array.from({ length: 40 }, (_, i) => ({ name: "P" + i })) }).ok).toBe(false);
    expect(validateBatchRow("done", { ...baseRow, companions: "Karl" }).ok).toBe(false);
  });
});
