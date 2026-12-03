// Endless challenge levels. A level is a pure, seeded spec: the first few levels each introduce one
// modifier, later levels are seeded mixes whose total difficulty keeps rising but is capped so they stay
// doable. Level 1 keeps the playtested first-timer thresholds; later levels take their thresholds from a
// scripted good player (same scoring rules as the real runs) and never drop from one level to the next.
import { CHALLENGE_BY_ID, type ChallengeId } from "./meta.ts";

export type LevelMod =
  | "smallRings" | "farRings" | "movingRings" | "ringSequence" | "lessTime" | "elastic"
  | "fastCharge" | "tightWindow" | "chargeJitter"
  | "slowRise" | "riseJitter"
  | "shortLife" | "goldenBubbles" | "decoys" | "splitBubbles" | "fastSpawn" | "tinyBubbles"
  | "gestureSeq" | "strictSeq";

export interface LevelParams {
  secsMult: number;
  /** Score multiplier: numbers grow with the level. */
  points: number;
  // Perfect Rush
  charge: number; // hold charge time multiplier
  window: number; // perfect window multiplier
  jitter: number; // ± random change of the charge time per hold
  // Perfect Rise
  recovery: number; // rise time multiplier
  recoveryJitter: number;
  // Stretch Master
  ringR: number; // px
  ringDist: number; // toy units from the centre
  ringMove: number; // rad/s
  seq: number; // rings per sequence
  elastic: number; // stretch reach multiplier
  // Bubble Burst
  life: number;
  spawn: number;
  bubbleR: number;
  golden: number;
  decoy: number;
  split: number;
  // Sprint
  combo: number; // required gesture sequence length (0 = free play)
  strict: number; // score multiplier for moves off the sequence
}

export interface LevelSpec {
  id: ChallengeId;
  level: number;
  seed: number;
  secs: number;
  params: LevelParams;
  mods: LevelMod[];
  /** Plain-language description of each active modifier. */
  modText: string[];
  /** Total modifier intensity: nondecreasing with level, bounded. */
  difficulty: number;
  medals: [number, number, number];
}

/** Level 1 of every challenge: identical to the playtested fixed level 1. */
export const BASE_PARAMS: Readonly<LevelParams> = {
  secsMult: 1, points: 1, charge: 1, window: 1, jitter: 0, recovery: 1, recoveryJitter: 0,
  ringR: 43, ringDist: 1.2, ringMove: 0, seq: 1, elastic: 1,
  life: 1.75, spawn: 0.68, bubbleR: 22, golden: 0, decoy: 0, split: 0, combo: 0, strict: 1,
};

/** Maximum intensity of a single modifier in seeded mixes. */
export const MAX_K = 1.6;

interface ModDef { text: (k: number, flip: boolean) => string; apply: (p: LevelParams, k: number, flip: boolean) => void }
const MODS: Record<LevelMod, ModDef> = {
  smallRings: { text: () => "Smaller rings", apply: (p, k) => { p.ringR = 43 - 9 * k; } },
  farRings: { text: () => "Rings farther away", apply: (p, k) => { p.ringDist = 1.2 + 0.1 * k; } },
  movingRings: { text: () => "Moving rings", apply: (p, k) => { p.ringMove = 0.35 * k; } },
  ringSequence: { text: (k) => `Ring sequences of ${k >= 1.3 ? 3 : 2}: chain them for a bonus`, apply: (p, k) => { p.seq = k >= 1.3 ? 3 : 2; } },
  lessTime: { text: () => "Less time", apply: (p, k) => { p.secsMult = 1 - 0.12 * k; } },
  elastic: { text: (_, flip) => (flip ? "Looser stretch" : "Stiffer stretch"), apply: (p, k, flip) => { p.elastic = flip ? 1 + 0.12 * k : 1 - 0.12 * k; } },
  fastCharge: { text: () => "Faster shake", apply: (p, k) => { p.charge = 1 - 0.15 * k; } },
  tightWindow: { text: () => "Shorter perfect window", apply: (p, k) => { p.window = 1 - 0.18 * k; } },
  chargeJitter: { text: () => "Unsteady shake timing", apply: (p, k) => { p.jitter = 0.15 * k; } },
  slowRise: { text: () => "Slower rise", apply: (p, k) => { p.recovery = 1 + 0.25 * k; } },
  riseJitter: { text: () => "Uneven rise speed", apply: (p, k) => { p.recoveryJitter = 0.15 * k; } },
  shortLife: { text: () => "Bubbles fade faster", apply: (p, k) => { p.life = 1.75 - 0.35 * k; } },
  goldenBubbles: { text: () => "Golden bubbles score ×3", apply: (p, k) => { p.golden = 0.1 * k; } },
  decoys: { text: () => "Red decoy bubbles: don't pop them", apply: (p, k) => { p.decoy = 0.12 * k; } },
  splitBubbles: { text: () => "Some bubbles split in two", apply: (p, k) => { p.split = 0.15 * k; } },
  fastSpawn: { text: () => "More bubbles", apply: (p, k) => { p.spawn = 0.68 - 0.12 * k; } },
  tinyBubbles: { text: () => "Tiny bubbles", apply: (p, k) => { p.bubbleR = 22 - 3.5 * k; } },
  gestureSeq: {
    text: (k) => `Follow gesture sequences of ${k >= 1.45 ? 4 : k >= 1.2 ? 3 : 2}`,
    apply: (p, k) => { p.combo = k >= 1.45 ? 4 : k >= 1.2 ? 3 : 2; },
  },
  strictSeq: { text: () => "Moves off the sequence score less", apply: (p, k) => { p.strict = 1 - 0.3 * k; } },
};

/** Modifier order per challenge: level n (2..pool+1) adds pool[n-2]. */
export const POOLS: Record<ChallengeId, LevelMod[]> = {
  stretchMaster: ["smallRings", "farRings", "movingRings", "ringSequence", "lessTime", "elastic"],
  perfectRush: ["fastCharge", "tightWindow", "chargeJitter", "lessTime"],
  perfectRise: ["slowRise", "riseJitter", "lessTime"],
  bubbleBurst: ["shortLife", "goldenBubbles", "decoys", "splitBubbles", "fastSpawn", "tinyBubbles"],
  sprint: ["gestureSeq", "strictSeq", "lessTime"],
};

// ---------- seeded randomness ----------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a over the joined parts. */
export function hash(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// ---------- specs ----------

export const introLevels = (id: ChallengeId) => POOLS[id].length + 1;

/** Intensities per modifier for a level (pure). */
function intensities(id: ChallengeId, level: number, rand: () => number): Map<LevelMod, number> {
  const pool = POOLS[id];
  const out = new Map<LevelMod, number>();
  const intro = introLevels(id);
  if (level <= intro) {
    for (const m of pool.slice(0, level - 1)) out.set(m, 1);
    return out;
  }
  // Seeded mix. Big pools drop one modifier per level for variety; the total intensity target rises
  // smoothly from the last intro level's total and saturates below the cap.
  const drop = pool.length >= 5 ? Math.floor(rand() * pool.length) : -1;
  const mods = pool.filter((_, i) => i !== drop);
  const start = pool.length;
  const cap = MAX_K * mods.length;
  const target = start + (cap - start) * (1 - Math.exp(-(level - intro) / 25));
  const share = mods.map(() => 0.3 + rand() * 0.7);
  const k = mods.map(() => 1);
  // Water-fill the extra intensity, clamping each modifier at MAX_K.
  let extra = target - mods.length;
  for (let pass = 0; pass < mods.length && extra > 1e-9; pass++) {
    const open = mods.map((_, i) => i).filter((i) => k[i] < MAX_K);
    const total = open.reduce((n, i) => n + share[i], 0);
    let used = 0;
    for (const i of open) {
      const add = Math.min(MAX_K - k[i], (extra * share[i]) / total);
      k[i] += add;
      used += add;
    }
    extra -= used;
  }
  mods.forEach((m, i) => out.set(m, k[i]));
  return out;
}

function build(id: ChallengeId, level: number, seed: number, overrides?: Partial<LevelParams>): Omit<LevelSpec, "medals"> {
  const rand = mulberry32(seed);
  const ks = intensities(id, level, rand);
  const p: LevelParams = { ...BASE_PARAMS, points: 1 + 0.15 * (level - 1) };
  const modText: string[] = [];
  let difficulty = 0;
  for (const [m, k] of ks) {
    const flip = rand() < 0.5;
    MODS[m].apply(p, k, flip);
    modText.push(MODS[m].text(k, flip));
    difficulty += k;
  }
  Object.assign(p, overrides);
  return {
    id, level, seed, params: p, mods: [...ks.keys()], modText, difficulty,
    secs: Math.round(CHALLENGE_BY_ID[id].secs * p.secsMult),
  };
}

const cache = new Map<string, LevelSpec>();

/** The level's spec. Pure and deterministic: seeded by hash(id, level) unless a seed is given. */
export function levelSpec(id: ChallengeId, level: number, seed = hash(id, level), overrides?: Partial<LevelParams>): LevelSpec {
  const key = `${id}:${level}:${seed}:${overrides ? JSON.stringify(overrides) : ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const spec = build(id, Math.max(1, Math.floor(level)), seed, overrides);
  const lv = spec.level;
  const medals = seed === hash(id, lv) && !overrides
    ? ladderMedals(id, lv)
    // Seeded variants (expedition stages, signature runs) never undercut the previous default level.
    : (calibrate(spec).map((v, i) => Math.max(v, lv > 1 ? ladderMedals(id, lv - 1)[i] : 0)) as [number, number, number]);
  const full: LevelSpec = { ...spec, medals };
  if (cache.size > 400) cache.clear();
  cache.set(key, full);
  return full;
}

// ---------- calibration bot ----------

const BOT_RUNS = 16;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const gauss = (rand: () => number) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

/** Gesture durations (seconds) of a skilled player, used by the sprint bot. */
const SPRINT_GESTURES = ["tap", "stretch", "perfect", "hold"] as const;
export type SprintGesture = (typeof SPRINT_GESTURES)[number];
export const SPRINT_POINTS: Record<SprintGesture, number> = { tap: 10, stretch: 40, perfect: 60, hold: 25 };
const SPRINT_SECS: Record<SprintGesture, number> = { tap: 0.28, stretch: 0.95, perfect: 1.6, hold: 1.4 };

/** A random gesture sequence with no immediate repeats. */
export function sprintSequence(n: number, rand: () => number): SprintGesture[] {
  const out: SprintGesture[] = [];
  while (out.length < n) {
    const g = SPRINT_GESTURES[Math.floor(rand() * SPRINT_GESTURES.length)];
    if (g !== out[out.length - 1]) out.push(g);
  }
  return out;
}

/** Shared scoring rules (the real runs use the same functions). */
export const score = {
  perfectRush: (streak: number, pts: number) => 100 * (1 + 0.25 * (streak - 1)) * pts,
  perfectRise: (streak: number, pts: number) => 120 * (1 + 0.2 * (streak - 1)) * pts,
  ring: (acc: number, chain: number, pts: number) => (60 + 160 * acc) * (chain > 0 ? 1.25 : 1) * pts,
  ringSet: (n: number, pts: number) => 150 * (n - 1) * pts,
  bubble: (chain: number, golden: boolean, pts: number, cap = 5) => 50 * Math.min(cap, chain) * (golden ? 3 : 1) * pts,
  decoy: (pts: number) => 100 * pts,
  sprintMove: (base: number, variety: boolean, combo: number, onSeq: boolean, strict: number, pts: number) =>
    base * (variety ? 1.5 : 1) * (1 + Math.min(4, Math.floor(combo / 10)) * 0.15) * (onSeq ? 1 : strict) * pts,
  sprintSet: (n: number, pts: number) => 50 * n * pts,
};

/** How a scripted player plays. CASUAL is a first-timer; GOOD matches a competent player's measured play
 * (playtest 2026-12-02: steady releases 0.12–0.48 s after the charge, few decoy taps). */
export interface BotSkill {
  /** Pause between a perfect release and the next press (s). */
  gap: number;
  /** Perfect-hit chance: base·√window − jitterCost·jitter, clamped to [lo, hi]. */
  hit: { base: number; jitterCost: number; lo: number; hi: number };
  /** Rise success: base − jitterCost·riseJitter. */
  rise: { base: number; jitterCost: number };
  /** Ring aim error spread (px) and time per ring scale. */
  aim: number; ringTime: number;
  /** Bubble reaction (s), per-tap move time scale, chance to skip a decoy. */
  react: number; move: number; avoid: number;
  /** Sprint gesture time scale. */
  gesture: number;
}
export const CASUAL: BotSkill = {
  gap: 0.3, hit: { base: 0.93, jitterCost: 0.9, lo: 0.35, hi: 0.97 }, rise: { base: 0.92, jitterCost: 1 },
  aim: 16, ringTime: 1, react: 0.3, move: 0.22, avoid: 0.92, gesture: 1,
};
export const GOOD: BotSkill = {
  gap: 0.22, hit: { base: 1, jitterCost: 0.35, lo: 0.6, hi: 0.985 }, rise: { base: 0.98, jitterCost: 0.5 },
  aim: 11, ringTime: 0.9, react: 0.24, move: 0.17, avoid: 0.97, gesture: 0.85,
};

/** One scripted run. Defaults to the casual player. */
export function botRun(spec: Omit<LevelSpec, "medals">, rand: () => number, k: BotSkill = CASUAL): number {
  const p = spec.params, T = spec.secs, pts = p.points;
  let s = 0;
  switch (spec.id) {
    case "perfectRush": {
      let t = 0, streak = 0;
      for (;;) {
        t += 0.2 + 1.1 * p.charge * (1 + p.jitter * (rand() * 2 - 1)) + k.gap;
        if (t > T) break;
        const ok = clamp(k.hit.base * Math.sqrt(p.window) - k.hit.jitterCost * p.jitter, k.hit.lo, k.hit.hi);
        if (rand() < ok) { streak++; s += score.perfectRush(streak, pts); } else streak = 0;
      }
      break;
    }
    case "perfectRise": {
      let t = 0, streak = 0;
      for (;;) {
        t += 1.6 * p.recovery * (1 + p.recoveryJitter * (rand() * 2 - 1)) + k.gap + 0.05;
        if (t > T) break;
        if (rand() < clamp(k.rise.base - k.rise.jitterCost * p.recoveryJitter, 0.5, 0.985)) { streak++; s += score.perfectRise(streak, pts); } else streak = 0;
      }
      break;
    }
    case "stretchMaster": {
      let t = 0, hits = 0, inSet = 0, chain = 0;
      for (;;) {
        t += (1.1 + 2.5 * (p.ringDist - 1.2) + 0.4 * p.ringMove - (inSet > 0 ? 0.15 : 0)) * k.ringTime;
        if (t > T) break;
        const reach = Math.max(22, p.ringR - Math.min(hits, 10) * 0.8) * 1.6;
        const err = Math.abs(gauss(rand)) * k.aim * (1 + 0.8 * p.ringMove) * (1 + 2 * Math.abs(p.elastic - 1));
        if (err < reach) {
          hits++;
          s += score.ring(1 - err / reach, chain, pts);
          chain = p.seq > 1 ? chain + 1 : 0;
          if (p.seq > 1 && chain === p.seq) s += score.ringSet(p.seq, pts);
        } else chain = 0;
        inSet = (inSet + 1) % p.seq;
        if (inSet === 0) chain = 0;
      }
      break;
    }
    case "bubbleBurst": {
      type B = { ts: number; life: number; r: number; gold: boolean; decoy: boolean; child: boolean };
      const queue: B[] = [];
      for (let ts = 0; ts < T; ts += p.spawn) {
        const roll = rand();
        queue.push({ ts, life: p.life, r: p.bubbleR, gold: roll < p.golden, decoy: roll >= p.golden && roll < p.golden + p.decoy, child: false });
      }
      let free = 0, chain = 0, last = -9;
      while (queue.length) {
        const b = queue.shift()!;
        if (b.decoy) {
          if (rand() < k.avoid) continue;
          free = Math.max(free, b.ts + k.react) + 0.2;
          chain = 0;
          s = Math.max(0, s - score.decoy(pts));
          continue;
        }
        const at = Math.max(free, b.ts + k.react) + k.move * Math.sqrt(22 / b.r);
        if (at > b.ts + b.life || at > T) continue;
        free = at;
        chain = at - last < 1 ? chain + 1 : 1;
        last = at;
        s += score.bubble(chain, b.gold, pts);
        if (!b.child && rand() < p.split) {
          const kids: B[] = [0, 1].map(() => ({ ts: at, life: 1, r: b.r * 0.7, gold: false, decoy: false, child: true }));
          const i = queue.findIndex((q) => q.ts > at);
          queue.splice(i < 0 ? queue.length : i, 0, ...kids);
        }
      }
      break;
    }
    case "sprint": {
      let t = 0, combo = 0;
      let last: SprintGesture | null = null;
      for (;;) {
        const seq = p.combo > 0 ? sprintSequence(p.combo, rand) : (["tap", "stretch"] as SprintGesture[]);
        t += p.combo > 0 ? 0.3 : 0;
        let done = true;
        for (const g of seq) {
          t += SPRINT_SECS[g] * k.gesture;
          if (t > T) { done = false; break; }
          s += score.sprintMove(SPRINT_POINTS[g], last !== null && last !== g, combo, true, p.strict, pts);
          last = g;
          combo++;
        }
        if (!done) break;
        if (p.combo > 0) s += score.sprintSet(p.combo, pts);
      }
      break;
    }
  }
  return s;
}

/** Mean bot score over a fixed set of seeded runs (deterministic). */
export function botMean(spec: Omit<LevelSpec, "medals">, k: BotSkill = CASUAL): number {
  let total = 0;
  for (let i = 0; i < BOT_RUNS; i++) total += botRun(spec, mulberry32(hash(spec.id, spec.level, spec.seed, i)), k);
  return total / BOT_RUNS;
}

const nice = (x: number) => {
  const m = 10 ** Math.max(1, Math.floor(Math.log10(Math.max(10, x))) - 2); // 3 significant figures
  return Math.round(x / m) * m;
};

/** Medal targets as shares of a good player's score (Gold ≈ 90% of a good run). */
export const MEDAL_SHARE: readonly [number, number, number] = [0.5, 0.72, 0.9];
/** Measured in the 2026-12-02 playtest: a good player's level-1 score ≈ level-1 Gold / 0.73
 * (Perfect Rush: 2,050 vs 1,500; Bubble Burst fits the same ratio). The bot's absolute numbers don't
 * match the real game, so it only supplies the level-to-level ratio. */
export const GOOD_L1_PER_GOLD = 1 / 0.73;

const l1Mean = new Map<ChallengeId, number>();
const l1Good = new Map<ChallengeId, number>();

/** Raw medal targets for a spec, before the nondecreasing pass. */
function calibrate(spec: Omit<LevelSpec, "medals">): [number, number, number] {
  const base = CHALLENGE_BY_ID[spec.id].medals;
  let m: [number, number, number];
  if (spec.level <= 1) {
    // Level 1 (and level-1 variants such as signature runs) keeps the playtested first-timer targets,
    // scaled by how a casual player does on this variant.
    let ref = l1Mean.get(spec.id);
    if (ref === undefined) {
      ref = botMean(build(spec.id, 1, hash(spec.id, 1)));
      l1Mean.set(spec.id, ref);
    }
    const ratio = botMean(spec) / ref;
    m = base.map((b) => nice(b * ratio)) as [number, number, number];
  } else {
    // Later levels: shares of a good player's expected score here (the measured level-1 good score scaled
    // by how the good bot does here vs level 1), never below level 1's targets.
    let ref = l1Good.get(spec.id);
    if (ref === undefined) {
      ref = botMean(build(spec.id, 1, hash(spec.id, 1)), GOOD);
      l1Good.set(spec.id, ref);
    }
    const good = base[2] * GOOD_L1_PER_GOLD * (botMean(spec, GOOD) / ref);
    m = MEDAL_SHARE.map((f, i) => Math.max(base[i], nice(f * good))) as [number, number, number];
  }
  if (m[1] <= m[0]) m[1] = nice(m[0] * 1.5);
  if (m[2] <= m[1]) m[2] = nice(m[1] * 1.4);
  return m;
}

/** Nondecreasing targets along the default level sequence of each challenge (memoized). */
const ladder = new Map<ChallengeId, [number, number, number][]>();
function ladderMedals(id: ChallengeId, level: number): [number, number, number] {
  let arr = ladder.get(id);
  if (!arr) ladder.set(id, (arr = []));
  while (arr.length < level) {
    const l = arr.length + 1;
    const raw = calibrate(build(id, l, hash(id, l)));
    const prev = arr[arr.length - 1];
    arr.push(prev ? (raw.map((v, i) => Math.max(v, prev[i])) as [number, number, number]) : raw);
  }
  return arr[level - 1];
}
