/**
 * Prueflogik der Parser-Ueberwachung (`scripts/parser-canary.ts`, `npm run parser:canary`).
 * Rein und ohne Netz testbar: Abruf (`importFn`) und Pausen (`sleep`) werden injiziert.
 * Anleitung: `lib/importers/README.md`, Abschnitt "Parser-Ueberwachung".
 */
import { ImportError } from "./errors";
import type { ImportResult } from "./index";

export const CANARY_NUMBER_FIELDS = ["distanceM", "ascentM", "descentM", "durationS", "maxAltM"] as const;
export type CanaryNumberField = (typeof CANARY_NUMBER_FIELDS)[number];

export interface CanaryEntry {
  /** Importer-ID (`komoot`, `bergtour-online`, ...). */
  parser: string;
  url: string;
  expect: {
    /** Teilstring des Titels, ohne Gross-/Kleinschreibung. */
    title: string;
    /** Felder, die vorhanden und > 0 sein muessen. */
    numbers?: CanaryNumberField[];
    /** `true`: GPX muss geliefert werden; `false`: nicht geprueft. */
    gpx: boolean;
  };
}

export interface CanaryResult {
  entry: CanaryEntry;
  ok: boolean;
  /** Leer bei `ok`. Kurze deutsche Meldungen, z. B. `Feld fehlt: gpx`. */
  problems: string[];
  /** Importer, der tatsaechlich geparst hat (falls der Abruf gelang). */
  importerId?: string;
  ms: number;
}

export type ImportFn = (url: string) => Promise<ImportResult>;

/** Liest und validiert `tests/canary/urls.json` (bereits geparstes JSON). Wirft bei Formfehlern. */
export function parseCanaryConfig(json: unknown): CanaryEntry[] {
  const list = (json as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(list) || list.length === 0) throw new Error("urls.json: `entries` fehlt oder ist leer.");
  return list.map((raw, i): CanaryEntry => {
    const e = raw as Partial<CanaryEntry> | null;
    const where = `urls.json: entries[${i}]`;
    if (!e || typeof e.parser !== "string" || !e.parser) throw new Error(`${where}: \`parser\` fehlt.`);
    if (typeof e.url !== "string" || !/^https?:\/\//.test(e.url)) throw new Error(`${where}: \`url\` ist keine http(s)-Adresse.`);
    const x = e.expect;
    if (!x || typeof x.title !== "string" || !x.title) throw new Error(`${where}: \`expect.title\` fehlt.`);
    if (typeof x.gpx !== "boolean") throw new Error(`${where}: \`expect.gpx\` muss true/false sein.`);
    const numbers = x.numbers ?? [];
    for (const n of numbers) if (!(CANARY_NUMBER_FIELDS as readonly string[]).includes(n)) throw new Error(`${where}: unbekanntes Zahlenfeld "${n}".`);
    return { parser: e.parser, url: e.url, expect: { title: x.title, numbers, gpx: x.gpx } };
  });
}

/** Vergleicht ein Importergebnis mit den Erwartungen; liefert die Abweichungen (leer = alles gut). */
export function checkResult(entry: CanaryEntry, result: ImportResult): string[] {
  const problems: string[] = [];
  if (result.importerId !== entry.parser) {
    problems.push(`Fallback: ${result.importerId} statt ${entry.parser} (Parser fehlgeschlagen)`);
  }
  const { tour } = result;
  if (!tour.title.toLowerCase().includes(entry.expect.title.toLowerCase())) {
    problems.push(`Titel abweichend: "${tour.title}" enthaelt nicht "${entry.expect.title}"`);
  }
  for (const f of entry.expect.numbers ?? []) {
    const v = tour[f];
    if (typeof v !== "number" || !(v > 0)) problems.push(`Feld fehlt: ${f}`);
  }
  if (entry.expect.gpx && !tour.gpx?.trim()) problems.push("Feld fehlt: gpx");
  return problems;
}

/** Netzfehler/Timeout lohnen einen zweiten Versuch; Parser- oder HTTP-Fehler (z. B. 403) nicht. */
export function isRetryable(e: unknown): boolean {
  return e instanceof CanaryTimeoutError || (e instanceof ImportError && e.code === "unreachable");
}

export class CanaryTimeoutError extends Error {
  constructor(ms: number) {
    super(`Zeitueberschreitung nach ${Math.round(ms / 1000)} s`);
    this.name = "CanaryTimeoutError";
  }
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CanaryTimeoutError(ms)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

function describeError(e: unknown): string {
  if (e instanceof ImportError) return `Abruf fehlgeschlagen (${e.code}): ${e.message}`;
  return `Abruf fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`;
}

export interface RunOptions {
  importFn: ImportFn;
  /** Pause zwischen zwei Abrufen (hoeflich), Standard 3 s. */
  pauseMs?: number;
  /** Pause vor dem Wiederholungsversuch, Standard 5 s. */
  retryDelayMs?: number;
  /** Zeitlimit je Abruf, Standard 45 s. */
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export async function runCanary(entries: readonly CanaryEntry[], opts: RunOptions): Promise<CanaryResult[]> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const pauseMs = opts.pauseMs ?? 3000;
  const retryDelayMs = opts.retryDelayMs ?? 5000;
  const timeoutMs = opts.timeoutMs ?? 45_000;
  const out: CanaryResult[] = [];
  for (const [i, entry] of entries.entries()) {
    if (i > 0) await sleep(pauseMs);
    const t0 = now();
    let problems: string[];
    let importerId: string | undefined;
    try {
      let result: ImportResult;
      try {
        result = await withTimeout(opts.importFn(entry.url), timeoutMs);
      } catch (e) {
        if (!isRetryable(e)) throw e;
        await sleep(retryDelayMs);
        result = await withTimeout(opts.importFn(entry.url), timeoutMs);
      }
      importerId = result.importerId;
      problems = checkResult(entry, result);
    } catch (e) {
      problems = [describeError(e)];
    }
    out.push({ entry, ok: problems.length === 0, problems, importerId, ms: now() - t0 });
  }
  return out;
}

export function shortUrl(url: string, max = 60): string {
  const s = url.replace(/^https?:\/\/(www\.)?/, "");
  return s.length <= max ? s : `${s.slice(0, max - 1)}\u2026`;
}

/** Konsolen-Tabelle: Seite, URL (gekuerzt), Status, Abweichung. */
export function formatTable(results: readonly CanaryResult[]): string {
  const rows = results.map((r) => [r.entry.parser, shortUrl(r.entry.url), r.ok ? "ok" : "FEHLER", r.problems.join("; ")]);
  const head = ["Seite", "URL", "Status", "Abweichung"];
  const widths = head.map((h, c) => Math.max(h.length, ...rows.map((row) => row[c].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  return [line(head), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

/** Markdown fuer `$GITHUB_STEP_SUMMARY`. */
export function formatMarkdown(results: readonly CanaryResult[]): string {
  const failed = results.filter((r) => !r.ok);
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  const lines = [
    "## Parser-Gesundheit",
    "",
    failed.length === 0 ? `Alle ${results.length} Beispiel-URLs ok.` : `**${failed.length} von ${results.length} Beispiel-URLs weichen ab.**`,
    "",
    "| Seite | URL | Status | Abweichung |",
    "|---|---|---|---|",
    ...results.map((r) => `| ${r.entry.parser} | ${esc(shortUrl(r.entry.url))} | ${r.ok ? "ok" : "FEHLER"} | ${esc(r.problems.join("; "))} |`),
  ];
  if (failed.length) lines.push("", "Vorgehen bei Ausfall: `lib/importers/README.md`, Abschnitt \"Parser-Ueberwachung\".");
  return lines.join("\n") + "\n";
}
