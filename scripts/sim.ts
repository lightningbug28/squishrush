// Economy simulator: a scripted "average active player" buys greedily.
// Prints when each first-session beat happens so pacing can be checked against the design doc:
// first upgrade 15–30s, first machine 45–90s, Toastie 2–3min, first prestige 30–60min.
// Run: npm run sim
import { MACHINES, SQUISHIES, TUNING, UPGRADES } from "../src/data.ts";
import {
  buyMachine, buyUpgrade, comboMult, earn, frenzyMult, machineCost, perSecond, perSqueeze, starsFromRun, upgradeCost,
} from "../src/economy.ts";
import { newState } from "../src/state.ts";

const TAPS_PER_SEC = Number(process.argv[2] ?? 3);
const MINUTES = Number(process.argv[3] ?? 90);
const s = newState(0);
const beats = new Map<string, number>();
const mark = (k: string, t: number) => { if (!beats.has(k)) beats.set(k, t); };
let combo = 0;
let frenzyLeft = 0;
const fmt = (t: number) => `${Math.floor(t / 60)}m${String(Math.floor(t % 60)).padStart(2, "0")}s`;

for (let t = 0; t < MINUTES * 60; t += 1) {
  const now = t * 1000;
  // Active play: players squeeze in bursts — 40s on, 20s browsing/idle.
  const active = t % 60 < 40;
  if (active) {
    for (let i = 0; i < TAPS_PER_SEC; i++) {
      combo += 1;
      let gain = perSqueeze(s, now) * comboMult(s, combo);
      if (frenzyLeft > 0) gain *= frenzyMult(s);
      earn(s, gain);
      s.totalSqueezes += 1;
      s.mastery[s.equipped] += 1;
    }
    if (combo >= 100 && frenzyLeft <= 0) { frenzyLeft = TUNING.frenzyBaseSecs + s.upgrades.frenzy; combo = 0; mark("first frenzy", t); }
  } else {
    combo = Math.max(0, combo - TUNING.comboDecayPerSec);
  }
  frenzyLeft -= 1;
  earn(s, perSecond(s, now));

  // Squishies: buy when affordable within ~1 minute of income.
  for (const sq of SQUISHIES) {
    if (!s.owned.includes(sq.id) && s.coins >= sq.cost) { s.coins -= sq.cost; s.owned.push(sq.id); mark(`own ${sq.id}`, t); }
  }
  // Greedy: cheapest affordable upgrade or machine, repeated.
  for (let guard = 0; guard < 50; guard++) {
    const opts: { cost: number; buy: () => void; label: string }[] = [];
    for (const u of UPGRADES) if (s.upgrades[u.id] < u.max) opts.push({ cost: upgradeCost(s, u.id), buy: () => buyUpgrade(s, u.id), label: `upgrade ${u.id}` });
    for (const m of MACHINES) opts.push({ cost: machineCost(s, m.id, 1), buy: () => buyMachine(s, m.id, 1), label: `machine ${m.id}` });
    opts.sort((a, b) => a.cost - b.cost);
    const pick = opts[0];
    if (!pick || pick.cost > s.coins) break;
    pick.buy();
    mark(`first ${pick.label}`, t);
    if (pick.label.startsWith("upgrade")) mark("first upgrade", t);
    if (pick.label.startsWith("machine")) mark("first machine", t);
  }
  if (starsFromRun(s.runEarned) >= 1) mark("prestige available", t);
  if (t % 600 === 0 && t > 0) {
    console.log(`${fmt(t)}  coins/s=${perSecond(s, now).toFixed(1)}  perSqueeze=${perSqueeze(s, now).toFixed(1)}  owned=${s.owned.length}  stars-avail=${starsFromRun(s.runEarned)}`);
  }
}
console.log(`\nTaps/sec=${TAPS_PER_SEC}`);
for (const [k, t] of [...beats].sort((a, b) => a[1] - b[1])) console.log(`${fmt(t).padStart(7)}  ${k}`);
