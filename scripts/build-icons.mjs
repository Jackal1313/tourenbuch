// Erzeugt PNG-Icons aus public/logo.svg (Papier-Hintergrund, Logo zentriert).
// Aufruf: node scripts/build-icons.mjs
import { mkdir, readFile } from "node:fs/promises";
import sharp from "sharp";

const PAPER = "#F7F4EE";
const svg = await readFile(new URL("../public/logo.svg", import.meta.url));

/** `scale` = Anteil der Kantenlaenge, den das Logo einnimmt. */
async function render(file, size, scale) {
  const inner = Math.round(size * scale);
  const logo = await sharp(svg, { density: 384 }).resize(inner, inner).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: PAPER } })
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toFile(new URL(file, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  console.log(file, `${size}x${size}`);
}

await mkdir(new URL("../public/icons/", import.meta.url), { recursive: true });
await render("../app/apple-icon.png", 180, 0.78);
await render("../public/icons/icon-192.png", 192, 0.78);
await render("../public/icons/icon-512.png", 512, 0.78);
// Maskable: Logo innerhalb der Safe Zone (Kreis mit 80 % Durchmesser)
await render("../public/icons/icon-maskable-512.png", 512, 0.58);
