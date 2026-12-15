// drizzle-kit setzt Custom-Typen wie geography(Point,4326) in Anfuehrungszeichen,
// was Postgres als (nicht existierenden) Typnamen liest. Dieses Skript entfernt die
// Quotes in allen Migrationen; laeuft automatisch nach `npm run db:generate`.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.cwd(), "drizzle");
const pattern = /"(geography|geometry)\(([A-Za-z]+),\s*(\d+)\)"/g;
let changed = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
  const path = join(dir, file);
  const before = readFileSync(path, "utf8");
  const after = before.replace(pattern, "$1($2,$3)");
  if (after !== before) {
    writeFileSync(path, after);
    changed++;
    console.log(`fix-geography-sql: ${file} angepasst`);
  }
}
if (!changed) console.log("fix-geography-sql: nichts zu tun");
