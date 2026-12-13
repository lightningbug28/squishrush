import {
  MACHINES, PETS, SQUISHIES, UPGRADES, type MachineId, type PetId, type SquishyId, type UpgradeId, type WorldId,
} from "./data.ts";
import {
  CHALLENGES, DAILY_KINDS, LAB_MODS, PERKS, RECIPES, SPECS, STAR_UPS, WEEKLY_TEMPLATES, WORLDS,
  type Accessory, type ChallengeId, type DailyKind, type LabModId, type MetricKey, type PerkId, type SpecId, type SqStat, type StarUpId,
  type VariantId, type WeeklyKind,
} from "./meta.ts";

export const SAVE_VERSION = 3;

export interface Settings {
  muted: boolean;
  music: number;
  sfx: number;
  haptics: boolean;
  reducedEffects: boolean;
  /** Gentle automatic squeezes. */
  auto: boolean;
  // ASMR mode
  asmrMusic: boolean;
  asmrParticles: boolean;
  bg: number;
  surface: number;
  light: number;
  softness: number; // 0.5 (very soft) .. 1.5 (firm)
}

export interface DailyItem { kind: DailyKind; target: number; prog: number; done: boolean; /** Distinct keys counted (e.g. challenge ids). */ seen?: string[] }

/** Roguelite run state, kept apart from profile state: resumable from its seed, discarded on quit. */
export interface ExpeditionRun {
  seed: number;
  squishy: SquishyId;
  pet: PetId | null;
  /** Next stage to play (0-based); equals the stage count once finished. */
  stage: number;
  perks: PerkId[];
  /** Perk choices waiting to be picked (empty while a stage is next). */
  offers: PerkId[];
  score: number;
  stagePoints: number[];
}

/** Longest endless level kept in the save. */
export const MAX_SAVED_LEVEL = 500;

/** Everything that persists. Kept flat and small (well under the 64 KiB YouTube flush limit). */
export interface GameState {
  version: number;
  coins: number;
  runEarned: number; // coins earned since last Factory Expansion
  lifetimeEarned: number;
  stars: number;
  starsSpent: number;
  expansions: number;
  owned: SquishyId[];
  equipped: SquishyId;
  upgrades: Record<UpgradeId, number>;
  machines: Record<MachineId, number>;
  mastery: Record<SquishyId, number>; // squeezes per squishy
  sq: Record<SquishyId, Record<SqStat, number>>; // per-squishy objective counters
  variant: Partial<Record<SquishyId, VariantId>>;
  /** Variants granted directly by tokens, as "squishy:variant". */
  variantGrants: string[];
  totalSqueezes: number;
  boostUntil: number; // epoch ms
  boostReadyAt: number; // epoch ms
  overdriveUntil: number;
  overdriveReadyAt: number;
  masteryAdReadyAt: number;
  trialReadyAt: number;
  lastSavedAt: number;
  hints: number; // onboarding stage reached
  perfects: number;
  /** Pet levels; 0 = not owned. */
  pets: Record<PetId, number>;
  pet: PetId | null;
  petXp: Record<PetId, number>;
  petAcc: Partial<Record<PetId, Accessory>>;
  eggsSinceEpic: number;
  eggsSinceLegendary: number;
  eggShards: number;
  spins: number; // free spin tokens
  spinMeter: number;
  spinsEarned: number; // meter spins so far (raises the next meter target)
  spinsDone: number;
  /** Wheel spins since the last big prize (egg, variant, jackpot), for the pity guarantee. */
  wheelDry: number;
  adSpinReadyAt: number; // epoch ms
  /** Shared cooldown after any rewarded ad (epoch ms). */
  adReadyAt: number;
  /** Ad offers the player passed on, by kind: not shown again before this time (epoch ms). */
  adRest: Record<string, number>;
  goldenTaps: number;
  /** Best score per challenge level (index 0 = level 1). 0 or missing = never played. Grows with endless levels. */
  ch: Record<ChallengeId, number[]>;
  /** Squishies whose signature challenge was cleared (Bronze+). */
  sigDone: SquishyId[];
  recipesFound: string[];
  /** Worlds whose objectives are all done (rewards granted once). */
  worldsDone: WorldId[];
  exp: { run: ExpeditionRun | null; done: number; best: number; tokens: number };
  labOwned: LabModId[];
  labActive: LabModId[];
  labPresets: LabModId[][];
  spec: Record<SpecId, number>;
  /** Permanent star upgrades (never refunded). */
  starUps: Record<StarUpId, number>;
  fused: SquishyId | null;
  daily: { day: number; items: DailyItem[] };
  weekly: { week: number; kind: WeeklyKind; prog: number; claimed: boolean };
  achievements: string[];
  /** Global counters for achievements and objectives. */
  stats: Record<string, number>;
  metrics: Partial<Record<MetricKey, number>>;
  playSecs: number;
  settings: Settings;
}

const zeroes = <K extends string>(keys: readonly { id: K }[]) =>
  Object.fromEntries(keys.map((k) => [k.id, 0])) as Record<K, number>;

const emptySq = (): Record<SqStat, number> =>
  ({ squeezes: 0, perfects: 0, perfectStreak: 0, risen: 0, maxStretch: 0, bestCombo: 0, pops: 0, frenzies: 0, holds: 0 });

export function newState(now: number): GameState {
  return {
    version: SAVE_VERSION,
    coins: 0,
    runEarned: 0,
    lifetimeEarned: 0,
    stars: 0,
    starsSpent: 0,
    expansions: 0,
    owned: ["bunny"],
    equipped: "bunny",
    upgrades: zeroes(UPGRADES),
    machines: zeroes(MACHINES),
    mastery: zeroes(SQUISHIES),
    sq: Object.fromEntries(SQUISHIES.map((q) => [q.id, emptySq()])) as Record<SquishyId, Record<SqStat, number>>,
    variant: {},
    variantGrants: [],
    totalSqueezes: 0,
    boostUntil: 0,
    boostReadyAt: 0,
    overdriveUntil: 0,
    overdriveReadyAt: 0,
    masteryAdReadyAt: 0,
    trialReadyAt: 0,
    lastSavedAt: now,
    hints: 0,
    perfects: 0,
    pets: zeroes(PETS),
    pet: null,
    petXp: zeroes(PETS),
    petAcc: {},
    eggsSinceEpic: 0,
    eggsSinceLegendary: 0,
    eggShards: 0,
    spins: 0,
    spinMeter: 0,
    spinsEarned: 0,
    spinsDone: 0,
    wheelDry: 0,
    adSpinReadyAt: 0,
    adReadyAt: 0,
    adRest: {},
    goldenTaps: 0,
    ch: Object.fromEntries(CHALLENGES.map((c) => [c.id, [0]])) as Record<ChallengeId, number[]>,
    sigDone: [],
    recipesFound: [],
    worldsDone: [],
    exp: { run: null, done: 0, best: 0, tokens: 0 },
    labOwned: [],
    labActive: [],
    labPresets: [[], [], []],
    spec: zeroes(SPECS),
    starUps: zeroes(STAR_UPS),
    fused: null,
    daily: { day: -1, items: [] },
    weekly: { week: -1, kind: "medal", prog: 0, claimed: false },
    achievements: [],
    stats: {},
    metrics: {},
    playSecs: 0,
    settings: {
      music: 0.5, sfx: 0.8, muted: false, haptics: true, reducedEffects: false, auto: false,
      asmrMusic: false, asmrParticles: true, bg: 0, surface: 0, light: 0, softness: 1,
    },
  };
}

export const serialize = (s: GameState): string => JSON.stringify(s);

// ---------- boundary parsing: untrusted save → valid state ----------

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback);
const int = (v: unknown, fallback = 0) => Math.floor(num(v, fallback));
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null;
const listOf = <T extends string>(v: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(v) ? [...new Set(v.map((x) => oneOf(x, allowed)).filter((x): x is T => x !== null))] : [];

function counts<K extends string>(raw: unknown, base: Record<K, number>): Record<K, number> {
  const out = { ...base };
  const r = obj(raw);
  for (const k of Object.keys(base) as K[]) out[k] = int(r[k]);
  return out;
}

/**
 * Parse an untrusted save string from any platform into a valid state.
 * Unknown fields are dropped, missing ones default, so saves from older or newer
 * versions load without crashing. Returns null only when there is nothing usable.
 */
export function parseSave(raw: string | null | undefined, now: number): GameState | null {
  if (!raw) return null;
  let data: Raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    data = parsed as Raw;
  } catch {
    return null;
  }
  const base = newState(now);
  const squishyIds = SQUISHIES.map((s) => s.id);
  const petIds = PETS.map((p) => p.id);
  const labIds = LAB_MODS.map((m) => m.id);
  const owned = listOf(data.owned, squishyIds);
  if (!owned.includes("bunny")) owned.unshift("bunny");
  const equipped = oneOf(data.equipped, owned) ?? "bunny";
  const rs = obj(data.settings);
  const clamp = (v: unknown, f: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, num(v, f)));
  const pets = counts(data.pets, base.pets);

  const sqRaw = obj(data.sq);
  const sq = { ...base.sq };
  for (const id of squishyIds) sq[id] = counts(sqRaw[id], emptySq());

  const chRaw = obj(data.ch);
  const ch = { ...base.ch };
  for (const c of CHALLENGES) {
    const arr = Array.isArray(chRaw[c.id]) ? (chRaw[c.id] as unknown[]) : [];
    ch[c.id] = arr.length ? arr.slice(0, MAX_SAVED_LEVEL).map((v) => int(v)) : [0];
  }
  const expRaw = obj(data.exp);
  const runRaw = obj(expRaw.run);
  const perkIds = PERKS.map((p) => p.id);
  const runSquishy = oneOf(runRaw.squishy, owned);
  const run: ExpeditionRun | null = runSquishy && Number.isInteger(runRaw.seed) ? {
    seed: (runRaw.seed as number) >>> 0,
    squishy: runSquishy,
    pet: oneOf(runRaw.pet, petIds.filter((p) => pets[p] > 0)),
    stage: Math.min(3, int(runRaw.stage)),
    perks: listOf(runRaw.perks, perkIds).slice(0, 3),
    offers: listOf(runRaw.offers, perkIds).slice(0, 3),
    score: int(runRaw.score),
    stagePoints: (Array.isArray(runRaw.stagePoints) ? runRaw.stagePoints : []).slice(0, 3).map((v) => int(v)),
  } : null;

  const variantRaw = obj(data.variant);
  const variant: GameState["variant"] = {};
  for (const id of squishyIds) {
    const v = oneOf(variantRaw[id], ["original", "pastel", "glitter", "golden", "rainbow", "legendary"] as const);
    if (v) variant[id] = v;
  }

  const accRaw = obj(data.petAcc);
  const petAcc: GameState["petAcc"] = {};
  for (const id of petIds) {
    const a = oneOf(accRaw[id], ["none", "bow", "crown"] as const);
    if (a) petAcc[id] = a;
  }

  const dailyRaw = obj(data.daily);
  const dailyItems = (Array.isArray(dailyRaw.items) ? dailyRaw.items : []).slice(0, 3).flatMap((it): DailyItem[] => {
    const r = obj(it);
    const kind = oneOf(r.kind, DAILY_KINDS);
    const seen = Array.isArray(r.seen) ? r.seen.filter((x): x is string => typeof x === "string").slice(0, 10) : undefined;
    return kind ? [{ kind, target: Math.max(1, int(r.target, 1)), prog: int(r.prog), done: bool(r.done, false), ...(seen ? { seen } : {}) }] : [];
  });
  // A day rolled before a template was retired re-rolls rather than keeping a short list.
  const dailyDay = Number.isInteger(dailyRaw.day) && dailyItems.length === 3 ? (dailyRaw.day as number) : -1;
  const weeklyRaw = obj(data.weekly);
  const statsRaw = obj(data.stats);
  const stats: Record<string, number> = {};
  for (const [k, v] of Object.entries(statsRaw)) if (typeof v === "number" && Number.isFinite(v) && v >= 0) stats[k] = v;
  const adRest: GameState["adRest"] = {};
  for (const [k, v] of Object.entries(obj(data.adRest))) if (typeof v === "number" && Number.isFinite(v)) adRest[k] = v;
  const metricsRaw = obj(data.metrics);
  const metrics: GameState["metrics"] = {};
  for (const [k, v] of Object.entries(metricsRaw)) if (typeof v === "number" && v >= 0) metrics[k as MetricKey] = v;
  const presetsRaw = Array.isArray(data.labPresets) ? data.labPresets : [];
  const labOwned = listOf(data.labOwned, labIds);

  return {
    version: SAVE_VERSION,
    coins: num(data.coins, 0),
    runEarned: num(data.runEarned, 0),
    lifetimeEarned: num(data.lifetimeEarned, 0),
    stars: int(data.stars),
    starsSpent: int(data.starsSpent),
    expansions: int(data.expansions),
    owned,
    equipped,
    upgrades: counts(data.upgrades, base.upgrades),
    machines: counts(data.machines, base.machines),
    mastery: counts(data.mastery, base.mastery),
    sq,
    variant,
    variantGrants: Array.isArray(data.variantGrants) ? data.variantGrants.filter((g): g is string => typeof g === "string" && /^[a-z]+:[a-z]+$/.test(g)).slice(0, 200) : [],
    totalSqueezes: int(data.totalSqueezes),
    boostUntil: num(data.boostUntil, 0),
    boostReadyAt: num(data.boostReadyAt, 0),
    overdriveUntil: num(data.overdriveUntil, 0),
    overdriveReadyAt: num(data.overdriveReadyAt, 0),
    masteryAdReadyAt: num(data.masteryAdReadyAt, 0),
    trialReadyAt: num(data.trialReadyAt, 0),
    lastSavedAt: Math.min(num(data.lastSavedAt, now), now),
    hints: int(data.hints),
    perfects: int(data.perfects),
    pets,
    pet: oneOf(data.pet, petIds.filter((p) => pets[p] > 0)),
    petXp: counts(data.petXp, base.petXp),
    petAcc,
    eggsSinceEpic: int(data.eggsSinceEpic),
    eggsSinceLegendary: int(data.eggsSinceLegendary),
    eggShards: int(data.eggShards),
    spins: Math.min(9, int(data.spins)),
    spinMeter: num(data.spinMeter, 0),
    spinsEarned: int(data.spinsEarned),
    spinsDone: int(data.spinsDone),
    wheelDry: int(data.wheelDry),
    adSpinReadyAt: num(data.adSpinReadyAt, 0),
    adReadyAt: num(data.adReadyAt, 0),
    adRest,
    goldenTaps: int(data.goldenTaps),
    ch,
    sigDone: listOf(data.sigDone, owned),
    recipesFound: listOf(data.recipesFound, RECIPES.map((r) => r.id)),
    worldsDone: listOf(data.worldsDone, WORLDS.map((w) => w.id)),
    exp: { run, done: int(expRaw.done), best: int(expRaw.best), tokens: int(expRaw.tokens) },
    labOwned,
    labActive: listOf(data.labActive, labOwned).slice(0, 4),
    labPresets: [0, 1, 2].map((i) => listOf(presetsRaw[i], labIds).slice(0, 4)),
    spec: counts(data.spec, base.spec),
    starUps: counts(data.starUps, base.starUps),
    fused: oneOf(data.fused, owned),
    daily: { day: dailyDay, items: dailyItems },
    weekly: {
      week: Number.isInteger(weeklyRaw.week) ? (weeklyRaw.week as number) : -1,
      kind: oneOf(weeklyRaw.kind, WEEKLY_TEMPLATES.map((w) => w.kind)) ?? "medal",
      prog: int(weeklyRaw.prog), claimed: bool(weeklyRaw.claimed, false),
    },
    achievements: Array.isArray(data.achievements) ? data.achievements.filter((a): a is string => typeof a === "string").slice(0, 100) : [],
    stats,
    metrics,
    playSecs: num(data.playSecs, 0),
    settings: {
      music: clamp(rs.music, base.settings.music, 0, 1),
      sfx: clamp(rs.sfx, base.settings.sfx, 0, 1),
      muted: bool(rs.muted, false),
      haptics: bool(rs.haptics, true),
      reducedEffects: bool(rs.reducedEffects, false),
      auto: bool(rs.auto, false),
      asmrMusic: bool(rs.asmrMusic, false),
      asmrParticles: bool(rs.asmrParticles, true),
      bg: Math.min(3 + WORLDS.length, int(rs.bg)),
      surface: Math.min(2, int(rs.surface)),
      light: Math.min(2, int(rs.light)),
      softness: clamp(rs.softness, 1, 0.5, 1.5),
    },
  };
}
