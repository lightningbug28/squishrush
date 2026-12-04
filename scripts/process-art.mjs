// art-src/*.png (magenta or transparent background) → public/assets/*.webp
// Keys out #FF00FF with a soft edge, removes magenta spill, trims, pads to a square,
// and resizes to power-of-two sizes (squishies need POT for WebGL mipmaps).
// Run: npm run art
import sharp from "sharp";
import { mkdirSync, readdirSync } from "node:fs";

const SRC = "art-src";
const OUT = "public/assets";
mkdirSync(OUT, { recursive: true });

const INK = [74, 21, 38], WHITE = [255, 255, 255];
const INKED = new Set(["squishy_bunny", "pet_pom"]); // drawn with the bold outline already

const sizeFor = (name) => (name.startsWith("squishy_") ? 512 : name.startsWith("pet_") ? 256 : 128);
// Squishies get a margin so stretching never reaches the texture edge.
const marginFor = (name) => (name.startsWith("squishy_") ? 0.14 : 0.04);

async function key(file) {
  const { data, info } = await sharp(`${SRC}/${file}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = info.width * info.height;
  for (let i = 0; i < px; i++) {
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const magenta = Math.min(r, b) - g; // 255 for pure #FF00FF, ~0–60 for pastel art
    const keep = Math.min(1, Math.max(0, (175 - magenta) / 85));
    data[o + 3] = Math.round(data[o + 3] * keep);
    if (keep < 1 || magenta > 30) {
      // Despill: pull red/blue down toward green on the fringe.
      const spill = Math.max(0, magenta - 25) * (1 - keep * 0.5);
      data[o] = Math.max(0, r - spill);
      data[o + 2] = Math.max(0, b - spill);
    }
  }
  return sharp(data, { raw: info });
}

const files = readdirSync(SRC).filter((f) => f.endsWith(".png"));
for (const file of files) {
  try {
    await processOne(file);
  } catch (e) {
    console.log(`skipped ${file}: ${e.message}`);
  }
}

/** A flat silhouette of the art grown outward by about `grow` pixels. */
async function silhouette(art, size, grow, [r, g, b]) {
  const soft = await sharp(art).extractChannel("alpha").blur(grow).raw().toBuffer();
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    out.set([r, g, b, Math.max(0, Math.min(255, (soft[i] - 22) * 24))], i * 4);
  }
  return sharp(out, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer();
}
async function processOne(file) {
  const name = file.replace(/\.png$/, "");
  const size = sizeFor(name);
  const keyed = await (await key(file)).png().toBuffer();
  const trimmed = await sharp(keyed).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
  const { width, height } = trimmed.info;
  const inner = Math.round(size * (1 - marginFor(name) * 2));
  const scale = inner / Math.max(width, height);
  const w = Math.round(width * scale), h = Math.round(height * scale);
  // Squishies sit on the bottom margin so the squash pivot lands on their base.
  const top = name.startsWith("squishy_") ? size - h - Math.round(size * 0.075) : Math.round((size - h) / 2);
  const resized = await sharp(trimmed.data).resize(w, h, { kernel: "lanczos3" }).toBuffer();
  const blank = { create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } };
  const placed = await sharp(blank).composite([{ input: resized, left: Math.round((size - w) / 2), top }]).png().toBuffer();
  // Toys and pets share one ink outline and an even white sticker edge, so they stand out from the painted scenes.
  const layers = [{ input: placed }];
  if (/^(squishy|pet)_/.test(name)) {
    let body = placed;
    if (!INKED.has(name)) {
      body = await silhouette(placed, size, size * 0.0085, INK);
      layers.unshift({ input: body });
    }
    layers.unshift({ input: await silhouette(body, size, size * 0.012, WHITE) });
  }
  await sharp(blank)
    .composite(layers)
    .webp({ quality: 90, alphaQuality: 100, effort: 6 })
    .toFile(`${OUT}/${name}.webp`);
  console.log(`${name}.webp ${size}px`);
}
