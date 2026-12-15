/**
 * `fetch`-Ersatz fuer Importer-Tests: liefert gespeicherte Fixtures statt echtem Netz.
 *
 *   const fetchFn = fakeFetch({
 *     "https://www.example.com/tour/1": "example/tour-1.html",            // Datei unter tests/fixtures/importers/
 *     "https://www.example.com/api/1": { file: "example/api-1.json" },
 *     "https://www.example.com/tour/1/gpx": { file: "example/tour-1.gpx", contentType: "application/gpx+xml" },
 *     "https://www.example.com/kaputt": { status: 500, body: "" },
 *     "https://www.example.com/inline": { body: "<html>...</html>" },
 *   });
 *   const tour = await importer.parse(new URL("https://www.example.com/tour/1"), fetchFn);
 *   fetchFn.calls // alle abgerufenen URLs (zum Pruefen, welche Seiten der Importer lud)
 *
 * Unbekannte URLs liefern 404. Query/Anker werden beim Vergleich zuerst exakt, dann ohne Anker und ohne
 * abschliessenden Slash verglichen.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const FIXTURE_ROOT = join(process.cwd(), "tests", "fixtures", "importers");

export type FakeEntry = string | { file?: string; body?: string | Uint8Array; status?: number; contentType?: string; headers?: Record<string, string> };

export type FakeFetch = typeof fetch & { calls: string[] };

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".gpx": "application/gpx+xml",
  ".xml": "application/xml",
  ".gz": "application/gzip",
};

export function readFixture(rel: string): Buffer {
  return readFileSync(join(FIXTURE_ROOT, rel));
}

const norm = (u: string) => u.replace(/#.*$/, "").replace(/\/$/, "");

export function fakeFetch(routes: Record<string, FakeEntry>): FakeFetch {
  const table = new Map(Object.entries(routes).map(([k, v]) => [k, v]));
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    const hit = table.get(url) ?? [...table].find(([k]) => norm(k) === norm(url))?.[1];
    if (hit === undefined) return new Response("Not found", { status: 404 });
    const e = typeof hit === "string" ? { file: hit } : hit;
    const body = e.file ? readFixture(e.file) : (e.body ?? "");
    const ext = e.file ? e.file.slice(e.file.lastIndexOf(".")).toLowerCase() : ".html";
    const res = new Response(typeof body === "string" ? body : new Uint8Array(body), {
      status: e.status ?? 200,
      headers: { "content-type": e.contentType ?? TYPES[ext] ?? "text/html; charset=utf-8", ...e.headers },
    });
    Object.defineProperty(res, "url", { value: url });
    return res;
  }) as FakeFetch;
  fn.calls = calls;
  return fn;
}
