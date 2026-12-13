// Pure economy math. No DOM, no time source: callers pass `now` (and `rand` for rolls).
import {
  COMBO_TIERS, EGG_PITY, FRENZY_AT, MACHINES, MACHINE_GROWTH, MACHINE_MILESTONES, MATERIALS, WHEEL_BIG, WHEEL_PITY, PETS, PET_BY_ID, PET_MAX_LEVEL,
  RARITIES, RARITY_ORDER, SPIN, SQUISHIES, SQUISHY_BY_ID, TUNING, UPGRADES, WHEEL, petScale,
  type Ability, type Machine, type MachineId, type PetId, type PetPower, type Rarity, type Squishy, type SquishyId,
  type Upgrade, type UpgradeId, type WheelSlice, type WorldId,
} from "./data.ts";
import { MASTERY_OBJECTIVES, PET_STAGES, REBUILD_CAP, REBUILD_FROM, WORLD_BY_ID } from "./meta.ts";
import type { GameState } from "./state.ts";

export const upgradeById = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, Upgrade>;
export const machineById = Object.fromEntries(MACHINES.map((m) => [m.id, m])) as Record<MachineId, Machine>;

/** Short-lived multipliers set by live events (not saved). */
/** Temporary multipliers set by events, challenge levels and expedition perks (never saved). */
export const live = {
  machineMult: 1, payMult: 1,
  /** Hold charge time, perfect window, foam rise time, stretch reach, squash depth. */
  chargeMult: 1, windowMult: 1, recoveryMult: 1, stretchMult: 1, softMult: 1,
};
export function resetLiveTuning(): void {
  live.chargeMult = live.windowMult = live.recoveryMult = live.stretchMult = live.softMult = 1;
}

/** C(n) = C0 · g^n, summed for `count` purchases starting at `owned`. */
export function bulkCost(base: number, growth: number, owned: number, count: number): number {
  return (base * growth ** owned * (growth ** count - 1)) / (growth - 1);
}

export function maxAffordable(base: number, growth: number, owned: number, coins: number): number {
  const first = base * growth ** owned;
  if (coins < first) return 0;
  return Math.floor(Math.log((coins * (growth - 1)) / first + 1) / Math.log(growth));
}

export const upgradeCost = (s: GameState, id: UpgradeId) => {
  const u = upgradeById[id];
  return bulkCost(u.baseCost, u.growth, s.upgrades[id], 1);
};

export const machineCost = (s: GameState, id: MachineId, count: number) =>
  bulkCost(machineById[id].baseCost, MACHINE_GROWTH, s.machines[id], count);

export const machineMaxAffordable = (s: GameState, id: MachineId) =>
  maxAffordable(machineById[id].baseCost, MACHINE_GROWTH, s.machines[id], s.coins);

/** ×2 at each ownership milestone so buying the 10th, 25th… feels like a jump. */
export const milestoneMult = (owned: number) => 2 ** MACHINE_MILESTONES.filter((m) => owned >= m).length;

export const nextMilestone = (owned: number) => MACHINE_MILESTONES.find((m) => owned < m) ?? null;

// ---------- chapters, specializations, abilities ----------

export const chapterOf = (s: GameState) => Math.min(4, s.expansions);
export const starPoints = (s: GameState) => s.stars - s.starsSpent;

/** Active squishy abilities: the equipped one plus a fused one (Mega Factory chapter). */
export function abilities(s: GameState): Ability[] {
  const out = [SQUISHY_BY_ID[s.equipped].ability];
  if (s.fused && s.fused !== s.equipped && chapterOf(s) >= 3) out.push(SQUISHY_BY_ID[s.fused].ability);
  return out;
}

export function ability<K extends Ability["kind"]>(s: GameState, kind: K): Extract<Ability, { kind: K }> | null {
  return (abilities(s).find((a) => a.kind === kind) as Extract<Ability, { kind: K }> | undefined) ?? null;
}

// ---------- pets ----------

export function petStage(xp: number): number {
  let stage = 0;
  PET_STAGES.forEach((st, i) => { if (xp >= st.xp) stage = i; });
  return stage;
}

/** The equipped pet's power and its total effect scale (level × growth stage × specialization), or null. */
export function activePet(s: GameState): { power: PetPower; scale: number } | null {
  if (!s.pet || s.pets[s.pet] <= 0) return null;
  const lvl = Math.min(PET_MAX_LEVEL, s.pets[s.pet]);
  const scale = petScale(lvl) * PET_STAGES[petStage(s.petXp[s.pet])].effect * (1 + 0.1 * s.spec.petPower);
  return { power: PET_BY_ID[s.pet].power, scale };
}

function petPower<K extends PetPower["kind"]>(s: GameState, kind: K): { p: Extract<PetPower, { kind: K }>; scale: number } | null {
  const a = activePet(s);
  return a && a.power.kind === kind ? { p: a.power as Extract<PetPower, { kind: K }>, scale: a.scale } : null;
}

// ---------- mastery ----------

export function masteryLevel(squeezes: number): number {
  return TUNING.masteryThresholds.filter((t) => squeezes >= t).length;
}

export function objectiveProgress(s: GameState, id: SquishyId): { text: string; prog: number; target: number; done: boolean }[] {
  return MASTERY_OBJECTIVES[id].map((o) => {
    const prog = o.stat === "machine25" ? s.machines.tiny : o.stat === "squeezes" ? s.mastery[id] : s.sq[id][o.stat];
    return { text: o.text, prog: Math.min(prog, o.target), target: o.target, done: prog >= o.target };
  });
}

export const isMastered = (s: GameState, id: SquishyId) => objectiveProgress(s, id).every((o) => o.done);

// ---------- income ----------

export function globalMult(s: GameState, now: number): number {
  const collection = 1 + TUNING.collectionBonus * (s.owned.length - 1);
  const stars = 1 + TUNING.starBonus * s.stars;
  const boost = now < s.boostUntil ? TUNING.boostMult : 1;
  return collection * stars * boost * live.payMult;
}

export function machineRate(s: GameState, id: MachineId): number {
  const n = s.machines[id];
  return n * machineById[id].baseRate * milestoneMult(n);
}

export function perSecond(s: GameState, now: number): number {
  let total = 0;
  for (const m of MACHINES) total += machineRate(s, m.id);
  const sprout = petPower(s, "machines");
  const capy = ability(s, "passiveBonus");
  const overdrive = now < s.overdriveUntil ? TUNING.overdriveMult : 1;
  return total * globalMult(s, now) * (sprout ? 1 + sprout.p.bonus * sprout.scale : 1)
    * (1 + 0.2 * s.spec.production) * (capy ? capy.mult : 1) * overdrive * live.machineMult;
}

/** Coins for one plain squeeze before gesture / combo / event multipliers. */
export function perSqueeze(s: GameState, now: number): number {
  const lvl = s.upgrades.power;
  const base = (1 + lvl) * milestoneMult(lvl);
  const per = TUNING.masteryBonus + 0.01 * s.spec.masteryPower + 0.02 * s.starUps.mastery;
  const mastery = (1 + per * masteryLevel(s.mastery[s.equipped])) * (isMastered(s, s.equipped) ? 1.25 + 0.25 * s.starUps.mastery : 1);
  // Squeezes also scale with automation so active play stays relevant late in a run.
  // It's part of the base, so every gesture gets the same share per coin (no rapid-tap bias).
  const passiveShare = perSecond(s, now) * 0.02;
  return (base * mastery * globalMult(s, now)) + passiveShare;
}

/** What "N minutes of coins" means right now: passive income, or ~3 taps/s early on. */
export function incomeFor(s: GameState, now: number, minutes: number): number {
  return Math.max(perSecond(s, now), perSqueeze(s, now) * 3) * minutes * 60;
}

/**
 * Bonus coins (wheel, events, dailies). In the first chapter a bonus can't exceed 40% of what's
 * left on the next squishy, so luck can't skip the first collection milestones (playtest F1).
 */
export function bonusCoins(s: GameState, now: number, minutes: number): number {
  const raw = incomeFor(s, now, minutes);
  if (chapterOf(s) > 0) return raw;
  const next = nextSquishy(s);
  if (!next) return raw;
  const cap = Math.max((next.cost - s.coins) * 0.4, perSqueeze(s, now) * 10);
  return Math.min(raw, cap);
}

/**
 * Challenge coins scale with collection progress and level, never with passive income, so the same
 * performance pays the same whether you own 1K/s or 10M/s of machines.
 */
export function challengeReward(s: GameState, medal: number, level: number): number {
  const next = nextSquishy(s);
  const ownedMax = Math.max(...s.owned.map((id) => SQUISHY_BY_ID[id].cost));
  const value = next ? next.cost : Math.max(1000, ownedMax * 2);
  // Linear in level: endless levels must not turn into a coin printer.
  return Math.round(value * [0.01, 0.06, 0.12, 0.25][medal] * (1 + 0.35 * (Math.min(level, 60) - 1)));
}

export function comboMult(s: GameState, combo: number): number {
  let mult: number = COMBO_TIERS[0].mult;
  for (const t of COMBO_TIERS) if (combo >= t.at) mult = t.mult;
  const boost = MATERIALS[SQUISHY_BY_ID[s.equipped].material].comboBoost ?? 1;
  return 1 + (mult - 1) * (1 + 0.15 * s.upgrades.combo) * (1 + 0.15 * s.spec.comboPower) * boost;
}

export function comboTier(combo: number): number {
  let tier = 0;
  COMBO_TIERS.forEach((t, i) => { if (combo >= t.at) tier = i; });
  return combo >= FRENZY_AT ? COMBO_TIERS.length : tier;
}

export function comboGrace(s: GameState): number {
  const bunny = ability(s, "longCombo")?.graceMult ?? 1;
  const fizz = petPower(s, "combo");
  return TUNING.comboGrace * (1 + 0.12 * s.upgrades.elastic) * bunny * (fizz ? fizz.p.graceMult * fizz.scale : 1);
}

export function frenzyAt(s: GameState): number {
  return petPower(s, "frenzy")?.p.at ?? FRENZY_AT;
}
export const frenzyMult = (s: GameState) => {
  const whale = petPower(s, "frenzy");
  return (TUNING.frenzyBaseMult + 0.5 * s.upgrades.frenzy) * (whale ? whale.p.mult * whale.scale : 1) * (ability(s, "frenzyMult")?.mult ?? 1);
};
export const frenzySecs = (s: GameState) =>
  TUNING.frenzyBaseSecs + s.upgrades.frenzy + (petPower(s, "frenzy")?.p.secs ?? 0) + (ability(s, "frenzySecs")?.secs ?? 0);

/** The first Perfects are forgiving: ×2 window for the first 3, ×1.5 until the 5th. */
export const perfectWindow = (s: GameState) =>
  TUNING.perfectWindow * live.windowMult * (petPower(s, "perfect")?.p.window ?? 1) * (s.perfects < 3 ? 2 : s.perfects < 5 ? 1.5 : 1);
/** Before the first ever Perfect, a full charge waits for you (it can't be missed). */
export const practiceHold = (s: GameState) => s.perfects === 0 && s.hints >= 1;
/** Perfect releases that unlock Toastie for free (the earned first material). */
export const TOASTIE_PERFECTS = 3;
export const perfectMult = (s: GameState) => {
  const moth = petPower(s, "perfect");
  return 6 * (moth ? moth.p.mult * moth.scale : 1) * (1 + 0.2 * s.spec.perfectPower);
};
/**
 * Signature Move upgrade: boosts only the equipped material's signature gesture, so the best
 * strategy depends on the squishy you pick (no universally dominant gesture).
 */
export function signatureMult(s: GameState, gesture: "tap" | "risen" | "hold" | "perfect" | "stretch"): number {
  const sig = MATERIALS[SQUISHY_BY_ID[s.equipped].material].sig;
  const lvl = s.upgrades.perfect;
  if (sig === "all") return 1 + 0.125 * lvl;
  return sig === gesture ? 1 + 0.25 * lvl : 1;
}

/** Chance that any squeeze (every gesture, so no gesture is favoured) turns golden. */
export const goldenChance = (s: GameState) => {
  const glim = petPower(s, "golden");
  return (s.upgrades.golden === 0 ? 0 : (1 + 0.4 * s.upgrades.golden) / 100) + (glim ? glim.p.chance * glim.scale : 0);
};
export const goldenMult = (s: GameState) => TUNING.goldenMult * (ability(s, "goldenMult")?.mult ?? 1);
export const pokeEvery = (s: GameState) => {
  const pom = petPower(s, "poke");
  return pom ? pom.p.every / pom.scale : 0;
};
export const holdChargeTime = (s: GameState) => (TUNING.holdChargeTime * live.chargeMult) / (ability(s, "holdSpeed")?.mult ?? 1);

/** Stars available from this run. Square-root growth keeps prestige gains slowing. */
export function starsFromRun(runEarned: number): number {
  return Math.floor(Math.sqrt(runEarned / TUNING.prestigeUnit));
}

export function offlineEarnings(s: GameState, now: number): { secs: number; coins: number } {
  const secs = Math.min(Math.max(0, (now - s.lastSavedAt) / 1000), TUNING.offlineCapSecs);
  const cat = ability(s, "offlineBonus")?.mult ?? 1;
  // Boosts never apply offline.
  const rate = perSecond({ ...s, boostUntil: 0, overdriveUntil: 0 }, now);
  return { secs, coins: rate * secs * (TUNING.offlineRate + 0.1 * s.spec.automation) * cat };
}

export function earn(s: GameState, amount: number): void {
  s.coins += amount;
  s.runEarned += amount;
  s.lifetimeEarned += amount;
}

export function buyUpgrade(s: GameState, id: UpgradeId): boolean {
  const u = upgradeById[id];
  if (s.upgrades[id] >= u.max) return false;
  const cost = upgradeCost(s, id);
  if (s.coins < cost) return false;
  s.coins -= cost;
  s.upgrades[id] += 1;
  return true;
}

export function buyMachine(s: GameState, id: MachineId, count: number): number {
  const n = Math.min(count, machineMaxAffordable(s, id));
  if (n <= 0) return 0;
  s.coins -= machineCost(s, id, n);
  s.machines[id] += n;
  return n;
}

/** Factory Expansion: trade this run for permanent stars and the next chapter. */
export function prestige(s: GameState): number {
  const gained = starsFromRun(s.runEarned);
  if (gained < 1) return 0;
  s.stars += gained;
  s.expansions += 1;
  s.coins = 0;
  s.runEarned = 0;
  for (const k of Object.keys(s.upgrades) as UpgradeId[]) s.upgrades[k] = 0;
  for (const k of Object.keys(s.machines) as MachineId[]) s.machines[k] = 0;
  s.boostUntil = 0;
  s.overdriveUntil = 0;
  for (const [id, n] of Object.entries(runStartMachines(s)) as [MachineId, number][]) s.machines[id] = n;
  return gained;
}

/**
 * Free machines from the 3rd expansion on: base production of at least 2^expansions coins/s (the very
 * first run opens at 1/s), filled greedily from the best machine down, at most REBUILD_CAP of each.
 */
export function rebuildMachines(expansions: number): Partial<Record<MachineId, number>> {
  const out: Partial<Record<MachineId, number>> = {};
  if (expansions < REBUILD_FROM) return out;
  let left = 2 ** expansions;
  for (const m of [...MACHINES].reverse()) {
    const n = Math.min(REBUILD_CAP, Math.floor(left / m.baseRate));
    if (n > 0) { out[m.id] = n; left -= n * m.baseRate; }
  }
  // Round up with tiny squeezers so production never falls short of the target.
  if (left > 0) out.tiny = Math.min(REBUILD_CAP, (out.tiny ?? 0) + Math.ceil(left));
  return out;
}

/** Machines a new run starts with: the free head start plus the Starting kit star upgrade. */
export function runStartMachines(s: GameState): Partial<Record<MachineId, number>> {
  const out = rebuildMachines(s.expansions);
  const kit = s.starUps.kit;
  if (kit > 0) {
    out.tiny = (out.tiny ?? 0) + 10 * kit;
    out.hand = (out.hand ?? 0) + 5 * kit;
  }
  return out;
}

/** Base production (coins/s before multipliers) of a set of machines. */
export const baseProduction = (ms: Partial<Record<MachineId, number>>) =>
  MACHINES.reduce((t, m) => t + (ms[m.id] ?? 0) * m.baseRate, 0);

/** A world is open once enough Factory Expansions are done. */
export const worldOpen = (s: GameState, w: WorldId) => s.expansions >= WORLD_BY_ID[w].unlock.expansions;
export const canUnlock = (s: GameState, q: Squishy) => worldOpen(s, q.world);

/** The next squishy to work toward (skipping chapter-locked ones), or null when none is reachable. */
export function nextSquishy(s: GameState): Squishy | null {
  return SQUISHIES.find((q) => !s.owned.includes(q.id) && canUnlock(s, q)) ?? null;
}

export const materialSignature = (id: SquishyId) => MATERIALS[SQUISHY_BY_ID[id].material].signature.toLowerCase();

// ---------- spins ----------

export const meterTarget = (s: GameState) => Math.min(SPIN.meterMax, SPIN.meterBase + SPIN.meterStep * s.spinsEarned);

/** Banks spins up to the cap. A bank already above it (older saves) is left alone. Returns how many were added. */
export function addSpins(s: GameState, n: number): number {
  const added = Math.max(0, Math.min(n, SPIN.maxTokens - s.spins));
  s.spins += added;
  return added;
}

/**
 * Adds squeeze points to the spin meter. Returns true when a free spin was earned.
 * With a full bank the meter waits at full instead of throwing the spin away.
 */
export function chargeMeter(s: GameState, points: number): boolean {
  const target = meterTarget(s);
  s.spinMeter = Math.min(target, s.spinMeter + points);
  if (s.spinMeter < target || !addSpins(s, 1)) return false;
  s.spinMeter = 0;
  s.spinsEarned += 1;
  return true;
}

/** Limits how fast the meter fills (see SPIN.pointsPerSec), so it tracks time played, not tapping speed. */
export class MeterPace {
  private budget: number = SPIN.burstPoints;
  tick(dt: number): void { this.budget = Math.min(SPIN.burstPoints, this.budget + dt * SPIN.pointsPerSec); }
  take(points: number): number {
    const p = Math.min(points, this.budget);
    this.budget -= p;
    return p;
  }
}

/**
 * Picks a slice by its shown weight. With `dry` (spins since the last big prize) at WHEEL_PITY - 1,
 * only the big slices can land, still in proportion to their own weights.
 */
export function rollWheel(rand: () => number, dry = 0): number {
  const pity = dry >= WHEEL_PITY - 1;
  const pool = WHEEL.map((w, i) => ({ w, i })).filter(({ w }) => !pity || WHEEL_BIG.includes(w.id));
  const total = pool.reduce((a, { w }) => a + w.weight, 0);
  let r = rand() * total;
  for (const { w, i } of pool) {
    r -= w.weight;
    if (r < 0) return i;
  }
  return pool[pool.length - 1].i;
}

/** Start/end angle (degrees, clockwise from 12 o'clock) of each slice. */
export function sliceAngles(): { start: number; end: number; slice: WheelSlice }[] {
  const total = WHEEL.reduce((a, w) => a + w.weight, 0);
  let at = 0;
  return WHEEL.map((slice) => {
    const start = at;
    at += (slice.weight / total) * 360;
    return { start, end: at, slice };
  });
}

// ---------- eggs ----------

/**
 * Rolls a pet from an egg. Pity: an Epic-or-better is guaranteed within EGG_PITY.epic eggs,
 * a Legendary by EGG_PITY.legendary. Duplicates level the pet up (max PET_MAX_LEVEL).
 */
export function hatchEgg(s: GameState, minRarity: Rarity, rand: () => number): { pet: PetId; level: number; isNew: boolean } {
  let rarity: Rarity = "common";
  const r = rand();
  let acc = 0;
  for (const k of [...RARITY_ORDER].reverse()) {
    acc += RARITIES[k].chance;
    if (r < acc) { rarity = k; break; }
  }
  const rank = (x: Rarity) => RARITY_ORDER.indexOf(x);
  if (rank(rarity) < rank(minRarity)) rarity = minRarity;
  if (s.eggsSinceEpic + 1 >= EGG_PITY.epic && rank(rarity) < rank("epic")) rarity = "epic";
  if (s.eggsSinceLegendary + 1 >= EGG_PITY.legendary) rarity = "legendary";
  s.eggsSinceEpic = rank(rarity) >= rank("epic") ? 0 : s.eggsSinceEpic + 1;
  s.eggsSinceLegendary = rarity === "legendary" ? 0 : s.eggsSinceLegendary + 1;

  const pool = PETS.filter((p) => p.rarity === rarity);
  const pet = pool[Math.floor(rand() * pool.length)].id;
  return { pet, ...grantPet(s, pet) };
}

/** Adds a pet (or a level if already owned). */
export function grantPet(s: GameState, pet: PetId): { level: number; isNew: boolean } {
  const isNew = s.pets[pet] === 0;
  s.pets[pet] = Math.min(PET_MAX_LEVEL, s.pets[pet] + 1);
  if (!s.pet) s.pet = pet;
  return { level: s.pets[pet], isNew };
}
