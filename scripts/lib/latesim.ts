// Late-game simulation (Sprint 3.5). Scripted playstyle bots drive the real economy, progress and
// expedition functions second by second, through Factory Expansions and Squish Worlds, and log every
// "meaningful new goal" so pacing can be checked. Used by scripts/sim-late.ts and scripts/seed-save.mjs.
import { MACHINES, SPIN, SQUISHIES, TUNING, UPGRADES, type SquishyId } from "../../src/data.ts";
import {
  MeterPace, buyMachine, buyUpgrade, canUnlock, chargeMeter, challengeReward, comboMult, earn, frenzyMult, isMastered, machineCost, masteryLevel, perSecond,
  perSqueeze, prestige, starsFromRun, upgradeCost, nextSquishy, worldOpen,
} from "../../src/economy.ts";
import * as exp from "../../src/expedition.ts";
import { levelSpec, mulberry32 } from "../../src/levels.ts";
import { CHALLENGES, LAB_MODS, RECIPES, WORLDS, type ChallengeId } from "../../src/meta.ts";
import {
  bestMedal, buyLabMod, buyStarUp, checkAchievements, checkLabUnlocks, checkSpinMilestones, checkWorlds, worldObjectives, grantVariantToken, labOpen, masteryBook, pendingSignatures, topLevel,
  unlockedVariantCount,
} from "../../src/progress.ts";
import { newState, type GameState } from "../../src/state.ts";

export type BotKind = "active" | "passive" | "challenge" | "collection";

interface BotPlan {
  /** Taps per second while squeezing, and the share of each minute spent squeezing. */
  taps: number; busy: number;
  /** Minutes between challenge slots (0 = never), expedition slots and recipe discoveries. */
  challengeEvery: number; expeditionEvery: number; recipeEvery: number;
  /** Gold / silver / bronze chances at the frontier level. */
  odds: [number, number, number];
  /** Equip the least-mastered toy instead of the newest. */
  masteryHunter: boolean;
}

export const PLANS: Record<BotKind, BotPlan> = {
  active: { taps: 3, busy: 0.67, challengeEvery: 12, expeditionEvery: 60, recipeEvery: 120, odds: [0.35, 0.35, 0.2], masteryHunter: false },
  passive: { taps: 0.3, busy: 1, challengeEvery: 0, expeditionEvery: 0, recipeEvery: 0, odds: [0, 0, 0], masteryHunter: false },
  challenge: { taps: 2.5, busy: 0.67, challengeEvery: 4, expeditionEvery: 30, recipeEvery: 90, odds: [0.45, 0.35, 0.15], masteryHunter: false },
  collection: { taps: 2.5, busy: 0.67, challengeEvery: 8, expeditionEvery: 30, recipeEvery: 45, odds: [0.35, 0.35, 0.2], masteryHunter: true },
};

export interface Goal { t: number; what: string }
export interface SimResult { kind: BotKind; state: GameState; goals: Goal[]; spins: { t: number; from: string }[]; t: number; samples: { t: number; book: number; lifetime: number }[] }

/**
 * Runs one bot for up to `maxSecs` of play, or until `stop(state)` returns true.
 * `onSecond` sees the state every simulated second (used to snapshot seeded saves).
 */
export function simulate(kind: BotKind, maxSecs: number, seed = 1, onSecond?: (s: GameState, t: number) => boolean | void): SimResult {
  const plan = PLANS[kind];
  const rand = mulberry32(seed);
  const s = newState(0);
  const goals: Goal[] = [];
  /** Spins earned, by source. The bot uses each one at once. */
  const spins: { t: number; from: string }[] = [];
  const spin = (t: number, from: string) => spins.push({ t, from });
  const pace = new MeterPace();
  const goal = (t: number, what: string) => goals.push({ t, what });
  const samples: SimResult["samples"] = [];
  let combo = 0, frenzyLeft = 0, busyUntil = 0;
  let lastVariants = 0, lastBook = 0, lastObjectives = 0, runStart = 0;
  const seenGold = new Set<string>();
  let rr = 0; // round-robin over challenges

  const equipBest = () => {
    const owned = s.owned;
    if (plan.masteryHunter) {
      const open = owned.filter((id) => !isMastered(s, id));
      s.equipped = (open.length ? open : owned).reduce((a, b) => (s.mastery[a] <= s.mastery[b] ? a : b));
    } else s.equipped = owned[owned.length - 1];
  };

  const squeeze = (n: number, t: number) => {
    const eq = s.equipped, st = s.sq[eq];
    const lvlBefore = masteryLevel(s.mastery[eq]);
    for (let i = 0; i < n; i++) {
      combo += 1;
      let gain = perSqueeze(s, 0) * comboMult(s, combo);
      if (frenzyLeft > 0) gain *= frenzyMult(s);
      earn(s, gain);
      s.totalSqueezes += 1;
      s.mastery[eq] += 1;
      st.squeezes += 1;
      // A mix of gestures: some holds/perfects, stretches and pops, by playstyle.
      const r = rand();
      if (chargeMeter(s, pace.take(r < 0.12 ? SPIN.perfectPoints : r < 0.18 ? SPIN.stretchPoints : 1))) { s.spins = 0; spin(t, "meter"); }
      if (r < 0.12) { st.holds += 1; st.perfects += 1; s.perfects += 1; st.risen += 1; }
      else if (r < 0.18) st.maxStretch += 1;
      else if (r < 0.24) st.pops += 1;
      st.bestCombo = Math.max(st.bestCombo, combo);
      st.perfectStreak = Math.max(st.perfectStreak, plan.taps >= 2 ? 22 : 4);
    }
    // The game celebrates each mastery level ("Mastery N!").
    const lvl = masteryLevel(s.mastery[eq]);
    if (lvl > lvlBefore) goal(t, `mastery ${eq} ${lvl}`);
    if (combo >= 100 && frenzyLeft <= 0) {
      frenzyLeft = TUNING.frenzyBaseSecs + s.upgrades.frenzy;
      combo = 0;
      st.frenzies += 1;
      s.stats.frenzies = (s.stats.frenzies ?? 0) + 1;
    }
  };

  const playChallenge = (t: number) => {
    // Signature runs first (collection and challenge players clear them as toys arrive).
    const sig = pendingSignatures(s).at(-1);
    if (sig && kind !== "active") {
      if (rand() < 0.7) {
        s.sigDone.push(sig);
        s.variantGrants.push(`${sig}:pastel`);
        goal(t, `signature ${sig}`);
      }
      return;
    }
    // Half the slots chase a Gold a world objective asks for (shown in the collection); the rest push
    // the newest open level, round-robin.
    const wanted = WORLDS.filter((w) => worldOpen(s, w.id)).flatMap((w) => w.objectives)
      .filter((o): o is Extract<typeof o, { kind: "gold" }> => o.kind === "gold" && bestMedal(s, o.ch, o.level) < 3 && o.level <= topLevel(s, o.ch));
    const target = wanted.length && rand() < 0.5 ? wanted[Math.floor(rand() * wanted.length)] : null;
    const c = target ? CHALLENGES.find((x) => x.id === target.ch)! : CHALLENGES[rr++ % CHALLENGES.length];
    const level = target ? target.level : topLevel(s, c.id);
    const spec = levelSpec(c.id, level);
    const r = rand();
    const medal = r < plan.odds[0] ? 3 : r < plan.odds[0] + plan.odds[1] ? 2 : r < plan.odds[0] + plan.odds[1] + plan.odds[2] ? 1 : 0;
    s.stats[`tries:${c.id}:${level}`] = (s.stats[`tries:${c.id}:${level}`] ?? 0) + 1;
    const prev = bestMedal(s, c.id, level);
    if (medal > 0) {
      const arr = s.ch[c.id];
      while (arr.length < level) arr.push(0);
      arr[level - 1] = Math.max(arr[level - 1], spec.medals[medal - 1]);
      earn(s, challengeReward(s, medal, level));
      if (medal >= 2 && !s.stats[`firstMedal_${c.id}_2`]) { s.stats[`firstMedal_${c.id}_2`] = 1; grantVariantToken(s, rand); }
    }
    // A newly opened level is announced on the results screen ("Level N is open").
    if (topLevel(s, c.id) > level && !(medal === 3 && prev < 3)) goal(t, `${c.name} L${topLevel(s, c.id)} open`);
    const key = `${c.id}:${level}`;
    if (medal === 3 && prev < 3 && !seenGold.has(key)) { seenGold.add(key); goal(t, `gold ${c.name} L${level}`); }
  };

  const playExpedition = (t: number) => {
    const run = exp.newExpedition(s.equipped, null, (rand() * 2 ** 32) >>> 0);
    s.exp.run = run;
    for (let i = 0; i < 3; i++) {
      const { spec } = exp.stageFor(run, i);
      exp.finishStage(run, spec.medals[2] * (0.6 + rand() * 0.6), spec);
      if (run.offers.length) exp.pickPerk(run, run.offers[0]);
    }
    const best = s.exp.best;
    exp.completeExpedition(s, rand);
    goal(t, `expedition ${s.exp.done}${s.exp.best > best ? " (record)" : ""}`);
  };

  const shopping = (t: number) => {
    // Lab mods bought with coins are collection goals too (the Lab lists them).
    for (const m of LAB_MODS) if (!m.unlock && !s.labOwned.includes(m.id) && labOpen(s) && s.coins >= m.cost * 2 && buyLabMod(s, m.id)) goal(t, `lab mod ${m.name}`);
    for (const q of SQUISHIES) {
      if (!s.owned.includes(q.id) && canUnlock(s, q) && s.coins >= q.cost) {
        s.coins -= q.cost;
        s.owned.push(q.id);
        goal(t, `own ${q.id}`);
        equipBest();
      }
    }
    // Save up for the next squishy once it is within 3 minutes of income, or a quarter of the run so far
    // (late in a run, machines matter less than the next toy).
    const next = nextSquishy(s);
    const income = perSecond(s, 0) + perSqueeze(s, 0) * plan.taps * plan.busy;
    const window = Math.max(3 * 60, 0.25 * (t - runStart));
    const reserve = next && (next.cost - s.coins) / Math.max(1, income) < window ? next.cost : 0;
    for (let guard = 0; guard < 60; guard++) {
      let best: { cost: number; buy: () => void } | null = null;
      for (const u of UPGRADES) if (s.upgrades[u.id] < u.max) { const c = upgradeCost(s, u.id); if (!best || c < best.cost) best = { cost: c, buy: () => buyUpgrade(s, u.id) }; }
      for (const m of MACHINES) { const c = machineCost(s, m.id, 1); if (!best || c < best.cost) best = { cost: c, buy: () => buyMachine(s, m.id, 1) }; }
      if (!best || best.cost > s.coins - reserve) break;
      best.buy();
    }
  };

  const maybePrestige = (t: number) => {
    const gain = starsFromRun(s.runEarned);
    // Expand when it at least doubles your stars, or at +50% once nothing is left to buy in open worlds.
    const next = nextSquishy(s);
    if (gain < Math.max(1, next ? s.stars : Math.ceil(s.stars * 0.5))) return;
    // ...and only when the next squishy is 15+ minutes of income away.
    const income = perSecond(s, 0) + perSqueeze(s, 0) * plan.taps * plan.busy;
    if (next && (next.cost - s.coins) / Math.max(1, income) < 15 * 60) return;
    const before = WORLDS.filter((w) => worldOpen(s, w.id)).length;
    prestige(s);
    spin(t, "expansion");
    runStart = t;
    goal(t, `expansion ${s.expansions}`);
    if (WORLDS.filter((w) => worldOpen(s, w.id)).length > before) goal(t, `world open: ${WORLDS.filter((w) => worldOpen(s, w.id)).at(-1)!.name}`);
    // Star upgrades first (kit, Lab slot, mastery), then specs are ignored by the sim.
    for (const id of ["kit", "labSlot", "mastery"] as const) while (buyStarUp(s, id));
  };

  let t = 0;
  for (; t < maxSecs; t++) {
    pace.tick(1);
    if (t >= busyUntil) {
      if (t % 60 < 60 * plan.busy) squeeze(Math.floor(plan.taps) + (rand() < plan.taps % 1 ? 1 : 0), t);
      else combo = Math.max(0, combo - TUNING.comboDecayPerSec);
    }
    frenzyLeft -= 1;
    earn(s, perSecond(s, 0));
    const min = t / 60;
    if (t % 60 === 0) {
      if (plan.challengeEvery && min > 3 && min % plan.challengeEvery === 0) { playChallenge(t); busyUntil = t + 45; }
      if (plan.expeditionEvery && exp && s.expansions >= 2 && min % plan.expeditionEvery === 0) { playExpedition(t); busyUntil = t + 150; }
      if (plan.recipeEvery && labOpen(s) && min > 0 && min % plan.recipeEvery === 0) {
        const r = RECIPES.find((x) => !s.recipesFound.includes(x.id));
        if (r) { s.recipesFound.push(r.id); goal(t, `recipe ${r.name}`); }
      }
      // Each world objective ticked off in the collection is a goal too.
      const objDone = WORLDS.filter((w) => worldOpen(s, w.id)).reduce((n, w) => n + worldObjectives(s, w).filter((o) => o.done).length, 0);
      if (objDone > lastObjectives) { goal(t, `world objective (${objDone})`); lastObjectives = objDone; }
      for (const r of checkWorlds(s, rand)) { spin(t, "world"); goal(t, `world complete: ${r.world.name}`); }
      for (const m of checkLabUnlocks(s)) goal(t, `lab unlock ${m}`); // toasted in game
      for (const a of checkAchievements(s)) goal(t, `achievement ${a}`);
      for (const _ of checkSpinMilestones(s)) spin(t, "milestone");
      if (plan.masteryHunter && min % 5 === 0) equipBest();
      const v = unlockedVariantCount(s);
      if (v > lastVariants) { goal(t, `variant (${v})`); lastVariants = v; }
      const book = masteryBook(s).pct;
      if (Math.floor(book / 5) > Math.floor(lastBook / 5)) goal(t, `book ${book}%`);
      lastBook = book;
      if (min % 15 === 0) samples.push({ t, book, lifetime: s.lifetimeEarned });
      maybePrestige(t);
    }
    shopping(t);
    if (onSecond && onSecond(s, t)) break;
  }
  s.lastSavedAt = 0;
  return { kind, state: s, goals, spins, t, samples };
}

/** The longest stretch without a new goal between `from` and `to` seconds. */
export function longestGap(goals: Goal[], from: number, to: number): { gap: number; at: number } {
  const ts = [from, ...goals.map((g) => g.t).filter((x) => x > from && x < to), to].sort((a, b) => a - b);
  let gap = 0, at = from;
  for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] > gap) { gap = ts[i] - ts[i - 1]; at = ts[i - 1]; }
  return { gap, at };
}

export const SQUISHY_COUNT = SQUISHIES.length;
export type { SquishyId, ChallengeId };
