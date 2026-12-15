/**
 * Huettenkatalog bauen: Hutres-Export + OSM-Huetten -> `data/huts.json.gz`.
 *
 *   npm run data:huts                                  # nur OSM (kein Hutres-Export angegeben)
 *   npm run data:huts -- --export pfad/zum/export.json  # mit Hutres-Export
 *   HUTRES_EXPORT=pfad/zum/export.json npm run data:huts
 *
 * Optionen: --out <Datei> (Standard data/huts.json.gz), --osm <Datei> (Standard data/huts-osm.json.gz),
 * --warden (Huettenwirt-Namen uebernehmen; Standard: weglassen, personenbezogen).
 * Format des Exports: docs/hutres-export.md. Regeln der Zusammenfuehrung: lib/huts-merge.ts.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { mergeHuts, parseHutresExport, toCatalogFile, type OsmRaw } from "../lib/huts-merge";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const root = process.cwd();
const exportPath = arg("export") ?? process.env.HUTRES_EXPORT;
const outPath = resolve(root, arg("out") ?? join("data", "huts.json.gz"));
const osmPath = resolve(root, arg("osm") ?? join("data", "huts-osm.json.gz"));
const includeWarden = process.argv.includes("--warden");

const osm = JSON.parse(gunzipSync(readFileSync(osmPath)).toString("utf8")) as OsmRaw[];
let hutres: ReturnType<typeof parseHutresExport>["huts"] = [];
if (exportPath) {
  const file = resolve(root, exportPath);
  if (!existsSync(file)) {
    console.error(`Hutres-Export nicht gefunden: ${file}`);
    process.exit(1);
  }
  const parsed = parseHutresExport(JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")));
  hutres = parsed.huts;
  if (parsed.warnings.length) {
    console.warn(`${parsed.warnings.length} Warnungen beim Lesen des Exports, z. B.: ${parsed.warnings.slice(0, 3).join("; ")}`);
  }
  console.log(`Hutres-Export: ${hutres.length} Eintraege aus ${file}`);
} else {
  console.log("Kein Hutres-Export angegeben (--export / HUTRES_EXPORT): Katalog nur aus OSM.");
}

const { huts, stats } = mergeHuts(hutres, osm, { includeWarden });
const json = JSON.stringify(toCatalogFile(huts, hutres.length > 0));
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, gzipSync(Buffer.from(json, "utf8"), { level: 9 }));
console.log(JSON.stringify(stats, null, 2));
console.log(`${outPath}: ${huts.length} Huetten, ${Math.round(statSync(outPath).size / 1024)} KB`);
