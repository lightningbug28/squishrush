// art-src/ui → public/assets: icon sheets (on flat green), world props and scene backgrounds.
// Run: npm run art (after process-art.mjs)
import sharp from "sharp";
import { existsSync } from "node:fs";

const SRC = "art-src/ui", OUT = "public/assets";
const SHEETS = {
  icons_sheet_a: ["paw", "wand", "flame", "spring", "star", "bolt", "bunny", "stall", "clipboard", "bunting", "gem", "heart", "coin", "gift", "calendar", "trophy"],
  icons_sheet_b: ["gear", "scroll", "refresh", "rocket", "flask", "book", "egg", "medal", "headphones", "map", "wheel", "crown", "lock", "coins", "play", "hammer"],
  icons_wheel: ["shard", "squeeze", "palette", "double"], // 2×2
  props: ["prop_toyShop_r", "prop_toyShop_l", "prop_candyland_l", "prop_candyland_r", "prop_ocean_r", "prop_ocean_l", "prop_cosmic_r", "prop_cosmic_l", "prop_dreamland_l", "prop_dreamland_r"],
};
const SKIP = new Set(["hammer", "play"]); // drawn but unused

/** Keys out the flat green background with a soft edge and removes green spill on the fringe. */
async function keyGreen(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let o = 0; o < data.length; o += 4) {
    const top = Math.max(data[o], data[o + 2]);
    const green = data[o + 1] - top; // 255 on the key colour, ≤ 40 inside the art
    const keep = Math.min(1, Math.max(0, (170 - green) / 110));
    data[o + 3] = Math.round(255 * keep);
    if (green > 45) data[o + 1] = top;
  }
  return sharp(data, { raw: info }).png().toBuffer({ resolveWithObject: true });
}

for (const [sheet, names] of Object.entries(SHEETS)) {
  const file = `${SRC}/${sheet}.png`;
  if (!existsSync(file)) { console.log(`missing ${file}`); continue; }
  const { data, info } = await keyGreen(file);
  const cols = names.length === 4 ? 2 : 4;
  const cell = info.width / cols;
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (SKIP.has(name)) continue;
    const size = name.startsWith("prop_") ? 192 : name === "coin" ? 128 : 112;
    const art = await sharp(data).extract({ left: Math.round((i % cols) * cell), top: Math.round(Math.floor(i / cols) * cell), width: Math.floor(cell), height: Math.floor(cell) }).png().toBuffer();
    await sharp(await sharp(art).trim({ threshold: 8 }).toBuffer())
      .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: "lanczos3" })
      .webp({ quality: 88, alphaQuality: 100, effort: 6 })
      .toFile(`${OUT}/${name === "coin" ? "coin" : name.startsWith("prop_") ? name : `ui_${name}`}.webp`);
  }
  console.log(`${sheet}: ${names.length} cells`);
}

for (const world of ["toyShop", "candyland", "ocean", "cosmic", "dreamland"]) {
  for (const [src, out] of [["wide", "wide"], ["portrait", "tall"]]) {
    const file = `${SRC}/${world}_${src}.png`;
    if (!existsSync(file)) { console.log(`missing ${file}`); continue; }
    const r = await sharp(file).webp({ quality: 84, effort: 6, smartSubsample: true }).toFile(`${OUT}/scene_${world}_${out}.webp`);
    console.log(`scene_${world}_${out}.webp ${(r.size / 1024).toFixed(0)} KB`);
  }
}
