// Late-game pacing report (Sprint 3.5). Runs the four playstyle bots and checks the pass conditions:
//  1. every bot gets a meaningful new goal at least every 15 minutes up to 4 hours;
//  2. passive-only never beats challenge-focused by more than 2× on collection progress (Mastery Book %).
// Also reports when each bot reaches 10T, 100T and 1Qa lifetime coins.
// Run: npm run sim:late [hours=24]
import { longestGap, simulate, type BotKind } from "./lib/latesim.ts";

const HOURS = Number(process.argv[2] ?? 24);
const fmtT = (t: number) => `${Math.floor(t / 3600)}h${String(Math.floor((t % 3600) / 60)).padStart(2, "0")}m`;
const MARKS: [string, number][] = [["10T", 1e13], ["100T", 1e14], ["1Qa", 1e15]];

const results = (["active", "passive", "challenge", "collection"] as BotKind[]).map((kind) => {
  const reached = new Map<string, number>();
  const r = simulate(kind, HOURS * 3600, 7, (s, t) => {
    for (const [name, v] of MARKS) if (!reached.has(name) && s.lifetimeEarned >= v) reached.set(name, t);
    return reached.size === MARKS.length && t >= 4 * 3600;
  });
  return { ...r, reached };
});

let pass = true;
for (const r of results) {
  const g = longestGap(r.goals, 0, Math.min(4 * 3600, r.t));
  const ok = g.gap <= 15 * 60;
  pass &&= ok;
  const at4 = r.samples.find((x) => x.t >= 4 * 3600) ?? r.samples.at(-1)!;
  console.log(`\n== ${r.kind} ==`);
  console.log(`  goals in 4h: ${r.goals.filter((x) => x.t <= 4 * 3600).length} · longest gap ${Math.round(g.gap / 60)} min at ${fmtT(g.at)} ${ok ? "PASS" : "FAIL"}`);
  console.log(`  at 4h: book ${at4.book}% · lifetime ${at4.lifetime.toExponential(2)}`);
  console.log(`  end (${fmtT(r.t)}): expansions ${r.state.expansions} · owned ${r.state.owned.length} · worlds done ${r.state.worldsDone.join(", ") || "none"} · stars ${r.state.stars}`);
  console.log(`  lifetime marks: ${MARKS.map(([n]) => `${n} ${r.reached.has(n) ? fmtT(r.reached.get(n)!) : "not reached"}`).join(" · ")}`);
  const firsts = r.goals.filter((x) => /expansion|world|own (marshmallow|jellyfish|planet|cloud)/.test(x.what)).slice(0, 14);
  console.log(`  milestones: ${firsts.map((x) => `${fmtT(x.t)} ${x.what}`).join(" | ")}`);
}

const passive = results.find((r) => r.kind === "passive")!, challenge = results.find((r) => r.kind === "challenge")!;
let ratioOk = true, worst = 0;
for (const p of passive.samples) {
  const c = challenge.samples.find((x) => x.t === p.t);
  if (!c || p.t === 0) continue;
  const ratio = p.book / Math.max(1, c.book);
  worst = Math.max(worst, ratio);
  if (ratio > 2) ratioOk = false;
}
pass &&= ratioOk;
console.log(`\nPassive vs challenge-focused collection: worst ratio ${worst.toFixed(2)}× ${ratioOk ? "PASS" : "FAIL"} (limit 2×)`);
console.log(pass ? "\nALL PASS" : "\nSOME CHECKS FAILED");
process.exitCode = pass ? 0 : 1;
