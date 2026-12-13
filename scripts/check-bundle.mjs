// Checks each dist/<platform> build against the YouTube Playables and CrazyGames bundle rules.
// Run after `npm run build`: npm run check:bundle
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const KiB = 1024, MiB = 1024 * KiB;
let failed = false;
const fail = (m) => { failed = true; console.log(`  FAIL ${m}`); };
const ok = (m) => console.log(`  ok   ${m}`);

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

for (const platform of ["standalone", "crazygames", "youtube"]) {
  const root = `dist/${platform}`;
  console.log(`\n${platform}`);
  if (!existsSync(root)) { fail("build missing"); continue; }
  const files = walk(root);
  const html = readFileSync(join(root, "index.html"), "utf8");
  const js = files.filter((f) => f.endsWith(".js")).map((f) => readFileSync(f, "utf8")).join("\n");

  // File names: alphanumeric plus _ - . only (YouTube), count limits (CG 1500, YT 8000).
  const badNames = files.filter((f) => relative(root, f).split(/[\\/]/).some((seg) => !/^[A-Za-z0-9_.-]+$/.test(seg)));
  badNames.length ? fail(`bad file names: ${badNames.join(", ")}`) : ok("file names alphanumeric/_-.");
  files.length <= 1500 ? ok(`${files.length} files`) : fail(`${files.length} files > 1500`);

  // Sizes
  let total = 0, initialGz = 0;
  for (const f of files) {
    const size = statSync(f).size;
    total += size;
    if (size > 30 * MiB) fail(`${f} > 30 MiB`);
    else if (size > 512 * KiB) console.log(`  warn ${relative(root, f)} ${(size / KiB).toFixed(0)} KiB > 512 KiB recommended`);
  }
  // Initial load = html + js + css + equipped squishy + coin.
  for (const f of files) {
    const rel = relative(root, f).replace(/\\/g, "/");
    if (rel.endsWith("folder-art.js")) continue; // only loaded when opened from a folder
    if (/\.(html|js|css)$/.test(rel) || rel === "assets/squishy_bunny.webp" || rel === "assets/coin.webp") {
      initialGz += gzipSync(readFileSync(f)).length;
    }
  }
  ok(`total ${(total / KiB).toFixed(0)} KiB, initial ≈ ${(initialGz / KiB).toFixed(0)} KiB gzipped`);
  if (initialGz > 15 * MiB) fail("initial bundle > 15 MiB");

  // Relative paths only (both platforms). SDK script URLs are the documented exception.
  const absRefs = [...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]);
  absRefs.length ? fail(`absolute paths in index.html: ${absRefs.join(", ")}`) : ok("relative paths only");
  if (/["'`]\/assets\//.test(js)) fail("absolute /assets/ reference in JS");

  // Autoplaytest hooks are development-only.
  /__playtest|playtestEvent/.test(js) ? fail("autoplaytest hooks in the build") : ok("no autoplaytest hooks");

  // SDK presence and order.
  const sdkUrl = { youtube: "https://www.youtube.com/game_api/v1", crazygames: "https://sdk.crazygames.com/crazygames-sdk-v3.js" }[platform];
  const moduleAt = html.search(/<script[^>]*\.\/assets\//);
  if (sdkUrl) {
    const at = html.indexOf(sdkUrl);
    at >= 0 && at < moduleAt ? ok("platform SDK loads before game code") : fail("platform SDK missing or after game code");
  } else if (/game_api|crazygames-sdk/.test(html)) fail("standalone build contains a platform SDK");
  else ok("no platform SDK in standalone");

  // Platform-specific forbidden APIs.
  if (platform === "youtube") {
    /visibilitychange|visibilityState/.test(js) ? fail("uses Page Visibility API (YouTube forbids it)") : ok("no Page Visibility API");
    /localStorage/.test(js) ? fail("uses localStorage (YouTube requires cloud save only)") : ok("no localStorage");
    /requestFullscreen/.test(js) ? fail("fullscreen API present") : ok("no fullscreen API");
    /crazygames/i.test(js) ? fail("contains CrazyGames code") : ok("no CrazyGames code");
  }
  if (platform === "crazygames") {
    /localStorage/.test(js) ? fail("uses localStorage (CrazyGames: rely on Data module)") : ok("no localStorage");
    /requestFullscreen/.test(js) ? fail("custom fullscreen (CrazyGames prohibits it)") : ok("no fullscreen API");
    /ytgame/.test(js) ? fail("contains YouTube code") : ok("no YouTube code");
  }
}
console.log(failed ? "\nBUNDLE CHECK FAILED" : "\nBUNDLE CHECK PASSED");
process.exit(failed ? 1 : 0);
