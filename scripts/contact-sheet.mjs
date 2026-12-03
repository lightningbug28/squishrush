// Builds a contact sheet of art-src PNGs for quick visual review.
import sharp from "sharp";
import { readdirSync } from "node:fs";
const dir = process.argv[2], out = process.argv[3];
const files = readdirSync(dir).filter((f) => f.endsWith(".png")).sort();
const T = 256, cols = 5, rows = Math.ceil(files.length / cols);
const tiles = await Promise.all(files.map(async (f, i) => ({
  input: await sharp(`${dir}/${f}`).resize(T, T).png().toBuffer(),
  left: (i % cols) * T, top: Math.floor(i / cols) * T,
})));
await sharp({ create: { width: cols * T, height: rows * T, channels: 3, background: "#808080" } }).composite(tiles).png().toFile(out);
console.log(files.join("\n"));
