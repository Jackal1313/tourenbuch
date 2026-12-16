import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { importFromUrl } from "@/lib/importers";
import { ImportError } from "@/lib/importers/errors";
import { checkResult, formatMarkdown, formatTable, parseCanaryConfig, runCanary, type CanaryEntry } from "@/lib/importers/canary";
import { fakeFetch } from "./fake-fetch";

const B = "https://www.bergtour-online.de";
const WALLBERG = `${B}/bergtouren/bergwanderungen/leicht/wallberg/`;
const entry: CanaryEntry = {
  parser: "bergtour-online",
  url: WALLBERG,
  expect: { title: "wallberg", numbers: ["distanceM", "ascentM"], gpx: true },
};
const routes = {
  [WALLBERG]: "bergtour-online/wallberg.html",
  [`${B}/wp-content/uploads/gpx/wallberg-von-wallbergmoosalm.gpx`]: { file: "bergtour-online/wallberg-von-wallbergmoosalm.gpx" },
};
const noSleep = async () => {};

describe("Parser-Canary", () => {
  it("urls.json ist gueltig und deckt alle Parser ausser den sperrenden Seiten ab", () => {
    const entries = parseCanaryConfig(JSON.parse(readFileSync(join(process.cwd(), "tests", "canary", "urls.json"), "utf8")));
    expect(new Set(entries.map((e) => e.parser))).toEqual(new Set(["komoot", "bergfex", "bergsteigen", "bergtour-online", "hoehenrausch", "tourentipp"]));
  });

  it("parseCanaryConfig lehnt kaputte Eintraege ab", () => {
    expect(() => parseCanaryConfig({})).toThrow(/entries/);
    expect(() => parseCanaryConfig({ entries: [{ parser: "x", url: "ftp://a", expect: { title: "t", gpx: true } }] })).toThrow(/url/);
    expect(() => parseCanaryConfig({ entries: [{ parser: "x", url: "https://a.de", expect: { title: "t", gpx: true, numbers: ["foo"] } }] })).toThrow(/foo/);
  });

  it("ok: Fixture-Seite erfuellt alle Erwartungen", async () => {
    const [r] = await runCanary([entry], { importFn: (u) => importFromUrl(u, { fetchFn: fakeFetch(routes) }), sleep: noSleep });
    expect(r).toMatchObject({ ok: true, problems: [], importerId: "bergtour-online" });
  });

  it("meldet fehlendes GPX und fehlende Zahlenfelder", async () => {
    const { [`${B}/wp-content/uploads/gpx/wallberg-von-wallbergmoosalm.gpx`]: _gpx, ...noGpx } = routes;
    void _gpx;
    const strict: CanaryEntry = { ...entry, expect: { ...entry.expect, numbers: ["distanceM", "descentM", "durationS"] } };
    const result = await importFromUrl(WALLBERG, { fetchFn: fakeFetch(noGpx) });
    const problems = checkResult(strict, result);
    expect(problems).toContain("Feld fehlt: gpx");
    expect(problems.some((p) => p.startsWith("Feld fehlt: descentM"))).toBe(!result.tour.descentM);
  });

  it("OpenGraph-Fallback zaehlt als Parser-Fehler", async () => {
    const html = '<html><head><meta property="og:title" content="Wallberg"></head><body></body></html>';
    const [r] = await runCanary([{ ...entry, expect: { title: "wallberg", gpx: false } }], {
      importFn: (u) => importFromUrl(u, { fetchFn: fakeFetch({ [WALLBERG]: { body: html } }) }),
      sleep: noSleep,
    });
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/Fallback: opengraph statt bergtour-online/);
  });

  it("falscher Titel wird gemeldet", () => {
    const result = { importerId: "bergtour-online", importerLabel: "x", warnings: [], tour: { title: "Etwas anderes", sourceUrl: WALLBERG } };
    expect(checkResult({ ...entry, expect: { title: "Wallberg", gpx: false } }, result).join()).toMatch(/Titel abweichend/);
  });

  it("wiederholt einmal bei Netzfehler, nicht bei HTTP-Fehler; Pause zwischen URLs", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const flaky = async (u: string) => {
      calls++;
      if (calls === 1) throw new ImportError("unreachable", "weg");
      return importFromUrl(u, { fetchFn: fakeFetch(routes) });
    };
    const results = await runCanary([entry, entry], { importFn: flaky, pauseMs: 111, retryDelayMs: 7, sleep: async (ms) => void sleeps.push(ms) });
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    expect(calls).toBe(3);
    expect(sleeps).toEqual([7, 111]);

    let httpCalls = 0;
    const [bad] = await runCanary([entry], {
      importFn: async () => {
        httpCalls++;
        throw new ImportError("http_error", "Die Seite antwortet mit 403.");
      },
      sleep: noSleep,
    });
    expect(httpCalls).toBe(1);
    expect(bad.ok).toBe(false);
    expect(bad.problems[0]).toMatch(/http_error/);
  });

  it("Zeitlimit liefert Fehler nach einem Wiederholungsversuch", async () => {
    let calls = 0;
    const [r] = await runCanary([entry], { importFn: () => (calls++, new Promise(() => {})), timeoutMs: 5, sleep: noSleep });
    expect(calls).toBe(2);
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toMatch(/Zeitueberschreitung/);
  });

  it("Tabelle und Markdown nennen Seite, Status und fehlendes Feld", () => {
    const results = [
      { entry, ok: true, problems: [], ms: 1 },
      { entry: { ...entry, parser: "komoot" }, ok: false, problems: ["Feld fehlt: gpx"], ms: 1 },
    ];
    expect(formatTable(results)).toMatch(/komoot\s+\S+\s+FEHLER\s+Feld fehlt: gpx/);
    const md = formatMarkdown(results);
    expect(md).toContain("| komoot |");
    expect(md).toContain("1 von 2");
  });
});
