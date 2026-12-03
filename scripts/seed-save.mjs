// Writes late-game test saves for agent playtests (Sprint 3.5): the challenge-focused bot from the
// late-game sim is snapshotted when its lifetime earnings cross 10T, 100T and 1Qa.
// Output: saves/seed-10T.json, saves/seed-100T.json, saves/seed-1Qa.json (+ saves/README.md).
// Run: npm run seed-saves
import { mkdirSync, writeFileSync } from "node:fs";
import { simulate } from "./lib/latesim.ts";
import { serialize } from "../src/state.ts";

const MARKS = [["10T", 1e13], ["100T", 1e14], ["1Qa", 1e15]];
mkdirSync("saves", { recursive: true });
const done = new Set();
simulate("challenge", 96 * 3600, 7, (s, t) => {
  for (const [name, v] of MARKS) {
    if (done.has(name) || s.lifetimeEarned < v) continue;
    done.add(name);
    const copy = JSON.parse(serialize(s));
    copy.lastSavedAt = 0; // the loader stamps the load time, so no surprise offline earnings
    writeFileSync(`saves/seed-${name}.json`, JSON.stringify(copy));
    console.log(`seed-${name}.json  at ${(t / 3600).toFixed(1)} h of play · expansions ${s.expansions} · owned ${s.owned.length} · worlds done ${s.worldsDone.length} · ${JSON.stringify(copy).length} bytes`);
  }
  return done.size === MARKS.length;
});

writeFileSync("saves/README.md", `# Seeded test saves

Late-game saves from the challenge-focused sim bot (scripts/seed-save.mjs), for agent playtests.
Regenerate with \`npm run seed-saves\` after economy changes.

| File | Lifetime coins |
|---|---|
| seed-10T.json | 10 trillion |
| seed-100T.json | 100 trillion |
| seed-1Qa.json | 1 quadrillion |

Load one on a **test port only** (never your real save on 5173). In the browser console:

\`\`\`js
const s = await (await fetch("/saves/seed-100T.json")).json(); // or paste the JSON
s.lastSavedAt = Date.now();
localStorage.setItem("squishrush-save", JSON.stringify(s));
location.reload();
\`\`\`

The fetch path works when the dev server serves the project root; otherwise paste the file's JSON.
`);
if (done.size < MARKS.length) { console.log("Not every mark was reached"); process.exitCode = 1; }
