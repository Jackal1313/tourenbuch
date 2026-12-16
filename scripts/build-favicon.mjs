// Erzeugt app/favicon.ico (16/32/48 px, PNG-Frames im ICO-Container) aus app/icon.svg.
// Aufruf: node scripts/build-favicon.mjs
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const svg = await readFile(new URL("../app/icon.svg", import.meta.url));
const sizes = [16, 32, 48];
const pngs = [];
for (const s of sizes) {
  pngs.push(await sharp(svg, { density: 1536 }).resize(s, s).png().toBuffer());
}

const head = Buffer.alloc(6);
head.writeUInt16LE(0, 0);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = sizes.map((s, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(s, 0);
  e.writeUInt8(s, 1);
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(pngs[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += pngs[i].length;
  return e;
});
await writeFile(
  fileURLToPath(new URL("../app/favicon.ico", import.meta.url)),
  Buffer.concat([head, ...entries, ...pngs]),
);
console.log("app/favicon.ico", sizes.join("/"));
