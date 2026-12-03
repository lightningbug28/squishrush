// Meta-progression content: challenges, mastery objectives, variants, Squishy Lab, chapters,
// Star specializations, daily/weekly objectives, short events, achievements and pet growth.
// Pure data. Logic that reads it lives in progress.ts.
import { SQUISHIES, type MaterialId, type PetId, type SquishyId, type WorldId } from "./data.ts";
import type { LevelParams } from "./levels.ts";

// ---------- Squish Challenges ----------

export type ChallengeId = "perfectRush" | "bubbleBurst" | "perfectRise" | "stretchMaster" | "sprint";
export const MEDALS = ["Bronze", "Silver", "Gold"] as const;
/** Silver on a level also opens the next one after this many tries, so nobody gets stuck. */
export const SILVER_TRIES = 3;

export interface Challenge {
  id: ChallengeId;
  name: string;
  blurb: string;
  how: string;
  secs: number;
  /** Squishy used for the run. If not owned, it's a free trial for the challenge. */
  featured: SquishyId;
  /** Completing this challenge (any medal) unlocks the Glitter variant for this material. */
  material: MaterialId;
  /** Playtested medal thresholds at level 1; other levels are calibrated from these (levels.ts). */
  medals: [number, number, number];
}

export const CHALLENGES: readonly Challenge[] = [
  { id: "perfectRush", name: "Perfect Rush", secs: 30, featured: "bunny", material: "mochi", medals: [300, 800, 1500],
    blurb: "As many perfect releases as you can in 30 seconds.", how: "Hold until it shakes, let go. Consecutive perfects raise the multiplier; a miss resets it." },
  { id: "bubbleBurst", name: "Bubble Burst", secs: 35, featured: "jellybear", material: "jelly", medals: [1500, 3500, 6000],
    blurb: "Pop bubbles on the jelly before they fade.", how: "Tap bubbles quickly. Pops within a second of each other chain for more points." },
  { id: "perfectRise", name: "Perfect Rise", secs: 45, featured: "toast", material: "foam", medals: [450, 1100, 2000],
    blurb: "Squeeze the foam exactly when it finishes rising.", how: "Tap only when the nameplate says risen. Early taps break your streak." },
  { id: "stretchMaster", name: "Stretch Master", secs: 40, featured: "ghost", material: "slime", medals: [500, 1150, 2000],
    blurb: "Stretch the squishy onto the targets.", how: "Drag the toy toward the ring and let go on it. Closer is better; targets shrink as you go." },
  { id: "sprint", name: "Squish Sprint", secs: 60, featured: "frog", material: "rubber", medals: [1200, 2800, 5000],
    blurb: "Score with every gesture in 60 seconds.", how: "Taps, perfects and stretches all score. Mixing gestures in a row scores a variety bonus." },
];
export const CHALLENGE_BY_ID = Object.fromEntries(CHALLENGES.map((c) => [c.id, c])) as Record<ChallengeId, Challenge>;

// ---------- Signature challenges: a short intro run built from each squishy's signature move ----------

export interface SignatureChallenge { base: ChallengeId; name: string; params: Partial<LevelParams> }
/** Signature runs last about 35 s whatever the base challenge. */
export const SIGNATURE_SECS = 35;
export const SIGNATURE_CHALLENGE: Record<SquishyId, SignatureChallenge> = {
  bunny: { base: "perfectRush", name: "Bunny Hop Release", params: {} },
  toast: { base: "perfectRise", name: "Toast Rise", params: {} },
  dumpling: { base: "perfectRush", name: "Slow Steam", params: { charge: 1.2 } },
  jellybear: { base: "bubbleBurst", name: "Jelly Pop", params: {} },
  axolotl: { base: "bubbleBurst", name: "Bubble Splitter", params: { split: 0.25 } },
  frog: { base: "sprint", name: "Frog Combo", params: { combo: 2 } },
  penguin: { base: "sprint", name: "Slide-Tap Chain", params: { combo: 3 } },
  peach: { base: "perfectRush", name: "Ripe Release", params: { charge: 0.85, window: 0.85 } },
  capybara: { base: "perfectRise", name: "Chill Rise", params: { recovery: 1.2 } },
  cat: { base: "perfectRise", name: "Catnap Rise", params: { recovery: 1.3, recoveryJitter: 0.1 } },
  avocado: { base: "sprint", name: "Guac Groove", params: { combo: 2, strict: 0.7 } },
  strawberry: { base: "bubbleBurst", name: "Milk Fizz", params: { golden: 0.15 } },
  boba: { base: "bubbleBurst", name: "Pearl Popping", params: { spawn: 0.5, bubbleR: 17 } },
  ghost: { base: "stretchMaster", name: "Spooky Stretch Course", params: { ringMove: 0.3 } },
  octopus: { base: "stretchMaster", name: "Eight-Arm Reach", params: { seq: 2 } },
  donut: { base: "sprint", name: "Sprinkle Sequence", params: { combo: 3 } },
  dragon: { base: "sprint", name: "Cosmic Combo", params: { combo: 4 } },
  marshmallow: { base: "perfectRise", name: "Puff Rise", params: { recovery: 1.15 } },
  gumdrop: { base: "bubbleBurst", name: "Sugar Crystals", params: { golden: 0.12, split: 0.15 } },
  cottoncandy: { base: "perfectRush", name: "Fluff Release", params: { window: 0.9, jitter: 0.1 } },
  jellyfish: { base: "bubbleBurst", name: "Tide Pool Pop", params: { life: 1.5, spawn: 0.6 } },
  pufferfish: { base: "sprint", name: "Puff-Up Chain", params: { combo: 3, strict: 0.8 } },
  seal: { base: "perfectRush", name: "Ice Slide Release", params: { charge: 0.9 } },
  planet: { base: "sprint", name: "Orbit Combo", params: { combo: 3 } },
  alien: { base: "stretchMaster", name: "Antenna Reach", params: { ringMove: 0.4, ringR: 38 } },
  moon: { base: "bubbleBurst", name: "Crater Pop", params: { golden: 0.15, decoy: 0.08 } },
  cloud: { base: "perfectRise", name: "Drift Rise", params: { recovery: 1.35 } },
  unicorn: { base: "perfectRush", name: "Rainbow Release", params: { window: 0.85, charge: 0.9 } },
  star: { base: "bubbleBurst", name: "Wishing Pops", params: { golden: 0.2, bubbleR: 18 } },
};

// ---------- Squish Expeditions ----------

export type PerkId = "superSoft" | "elasticMaster" | "bubbleChain" | "timekeeper" | "goldenTouch" | "frenzyBurst";
export const PERKS: readonly { id: PerkId; name: string; text: string }[] = [
  { id: "superSoft", name: "Super Soft", text: "Deeper squish and holds charge 15% faster" },
  { id: "elasticMaster", name: "Elastic Master", text: "Stretch farther; rings count from 35% farther away" },
  { id: "bubbleChain", name: "Bubble Chain", text: "Bubble chains go to ×8 and last 1.5 s" },
  { id: "timekeeper", name: "Timekeeper", text: "+5 s per stage and a 40% wider perfect window" },
  { id: "goldenTouch", name: "Golden Touch", text: "+20% stage points" },
  { id: "frenzyBurst", name: "Frenzy Burst", text: "Double points for the first 8 s of each stage" },
];
export const PERK_BY_ID = Object.fromEntries(PERKS.map((p) => [p.id, p])) as Record<PerkId, (typeof PERKS)[number]>;
/** Stages per expedition, and the expansions needed to unlock them. */
export const EXPEDITION = { stages: 3, expansions: 2, tokensPerVariant: 3 } as const;

// ---------- Mastery objectives ----------

/** Per-squishy counters (stored in save.sq[id]). */
export type SqStat = "squeezes" | "perfects" | "perfectStreak" | "risen" | "maxStretch" | "bestCombo" | "pops" | "frenzies" | "holds";

export interface Objective {
  stat: SqStat | "machine25";
  target: number;
  text: string;
}

const generic = (signature: Objective): Objective[] => [
  signature,
  { stat: "squeezes", target: 400, text: "Squeeze 400 times" },
  { stat: "frenzies", target: 3, text: "Reach Squish Frenzy 3 times" },
];

export const MASTERY_OBJECTIVES: Record<SquishyId, Objective[]> = {
  bunny: generic({ stat: "perfectStreak", target: 10, text: "10 perfect releases in a row" }),
  toast: generic({ stat: "risen", target: 25, text: "25 fully risen squeezes" }),
  dumpling: generic({ stat: "holds", target: 40, text: "40 full holds" }),
  jellybear: generic({ stat: "maxStretch", target: 15, text: "15 maximum-length stretches" }),
  axolotl: generic({ stat: "maxStretch", target: 25, text: "25 maximum-length stretches" }),
  frog: generic({ stat: "bestCombo", target: 50, text: "Reach a 50 combo" }),
  penguin: generic({ stat: "bestCombo", target: 80, text: "Reach an 80 combo" }),
  peach: generic({ stat: "perfects", target: 40, text: "40 perfect releases" }),
  capybara: generic({ stat: "risen", target: 30, text: "30 fully risen squeezes" }),
  cat: generic({ stat: "machine25", target: 25, text: "Own 25 Tiny Squeezers (its favourite)" }),
  avocado: generic({ stat: "bestCombo", target: 70, text: "Reach a 70 combo" }),
  strawberry: generic({ stat: "pops", target: 60, text: "Pop 60 bubbles or pearls" }),
  boba: generic({ stat: "pops", target: 100, text: "Pop 100 pearls" }),
  ghost: generic({ stat: "maxStretch", target: 20, text: "20 maximum-length stretches" }),
  octopus: generic({ stat: "maxStretch", target: 30, text: "30 maximum-length stretches" }),
  donut: generic({ stat: "perfectStreak", target: 5, text: "5 perfect releases in a row" }),
  dragon: generic({ stat: "bestCombo", target: 90, text: "Reach a 90 combo" }),
  marshmallow: generic({ stat: "holds", target: 60, text: "60 full holds" }),
  gumdrop: generic({ stat: "maxStretch", target: 30, text: "30 maximum-length stretches" }),
  cottoncandy: generic({ stat: "bestCombo", target: 100, text: "Reach a 100 combo" }),
  jellyfish: generic({ stat: "pops", target: 120, text: "Pop 120 bubbles" }),
  pufferfish: generic({ stat: "bestCombo", target: 110, text: "Reach a 110 combo" }),
  seal: generic({ stat: "perfects", target: 80, text: "80 perfect releases" }),
  planet: generic({ stat: "frenzies", target: 8, text: "Reach Squish Frenzy 8 times" }),
  alien: generic({ stat: "maxStretch", target: 40, text: "40 maximum-length stretches" }),
  moon: generic({ stat: "perfectStreak", target: 15, text: "15 perfect releases in a row" }),
  cloud: generic({ stat: "risen", target: 50, text: "50 fully risen squeezes" }),
  unicorn: generic({ stat: "perfectStreak", target: 20, text: "20 perfect releases in a row" }),
  star: generic({ stat: "pops", target: 200, text: "Pop 200 bubbles" }),
};

// ---------- Variants ----------

export type VariantId = "original" | "pastel" | "glitter" | "golden" | "rainbow" | "legendary";
export const VARIANTS: readonly { id: VariantId; name: string; how: string }[] = [
  { id: "original", name: "Original", how: "Owned" },
  { id: "pastel", name: "Pastel", how: "Mastery level 2" },
  { id: "glitter", name: "Glitter", how: "Any medal in this material's challenge" },
  { id: "golden", name: "Golden", how: "Mastery level 5" },
  { id: "rainbow", name: "Rainbow", how: "Complete all mastery objectives" },
  { id: "legendary", name: "Legendary", how: "Complete its world, or trade expedition tokens after the 5th expansion" },
];
/** Shader mode index per variant. */
export const VARIANT_MODE: Record<VariantId, number> = { original: 0, pastel: 1, glitter: 0, golden: 2, rainbow: 3, legendary: 4 };

// ---------- Squishy Lab ----------

export type LabModId =
  | "extraSoft" | "extraStretchy" | "superBouncy" | "slowRising" | "glitter"
  | "bubbles" | "crunchy" | "colorChange" | "liquid" | "glow" | "zeroG" | "slowMotion" | "rainbowGel"
  | "heavyGel" | "jellyWobble" | "sticky" | "tidal" | "dreamMix";

/** Mods unlocked by playing instead of with coins. */
export type LabUnlock = "mastery" | "stretchMedal" | "bubbleMedal" | "own6" | "riseMedal" | "golds5" | "world";

export interface LabMod {
  id: LabModId;
  name: string;
  effect: string;
  cost: number; // coins, one-time unlock (permanent)
  conflicts?: LabModId[];
  chapter: number; // chapter index needed
  /** Unlocked by play (free) instead of with coins. */
  unlock?: LabUnlock;
  unlockText?: string;
}

/** Active Lab mods without the Extra Lab slot star upgrade. */
export const LAB_MAX_ACTIVE = 3;
export const LAB_MODS: readonly LabMod[] = [
  { id: "extraSoft", name: "Extra soft", effect: "Deeper compression", cost: 0, chapter: 0, unlock: "mastery", unlockText: "Reach mastery level 1 on any squishy" },
  { id: "extraStretchy", name: "Extra stretchy", effect: "Greater deformation", cost: 0, chapter: 0, unlock: "stretchMedal", unlockText: "Any Stretch Master medal" },
  { id: "superBouncy", name: "Super bouncy", effect: "Stronger recoil", cost: 12_000, chapter: 1, conflicts: ["slowRising"] },
  { id: "slowRising", name: "Slow rising", effect: "Longer recovery", cost: 12_000, chapter: 1, conflicts: ["superBouncy"] },
  { id: "glitter", name: "Glitter", effect: "Moving internal sparkles", cost: 0, chapter: 0, unlock: "own6", unlockText: "Own 6 squishies" },
  { id: "bubbles", name: "Bubble filled", effect: "Poppable air pockets", cost: 0, chapter: 0, conflicts: ["liquid"], unlock: "bubbleMedal", unlockText: "Any Bubble Burst medal" },
  { id: "crunchy", name: "Crunchy", effect: "Crackling sound", cost: 30_000, chapter: 1 },
  { id: "colorChange", name: "Color changing", effect: "Changes color when compressed", cost: 40_000, chapter: 1 },
  { id: "liquid", name: "Liquid filled", effect: "Sloshing liquid inside", cost: 50_000, chapter: 1, conflicts: ["bubbles"] },
  { id: "glow", name: "Glow", effect: "Lights up when squeezed", cost: 60_000, chapter: 1 },
  { id: "zeroG", name: "Zero-G", effect: "Floaty, weightless wobble", cost: 250_000, chapter: 4 },
  { id: "slowMotion", name: "Slow motion", effect: "Everything wobbles at half speed", cost: 0, chapter: 0, conflicts: ["superBouncy"], unlock: "riseMedal", unlockText: "Any Perfect Rise medal" },
  { id: "heavyGel", name: "Heavy gel", effect: "Deep, weighty squish that settles slowly", cost: 1_500_000_000, chapter: 3, conflicts: ["superBouncy", "jellyWobble", "zeroG"] },
  { id: "jellyWobble", name: "Jelly wobble", effect: "Long, ringing jelly wobble", cost: 3_000_000_000, chapter: 3, conflicts: ["slowRising", "heavyGel"] },
  { id: "sticky", name: "Sticky", effect: "Clings to your finger and peels back slowly", cost: 0, chapter: 0, conflicts: ["superBouncy"], unlock: "world", unlockText: "Opens with Candyland" },
  { id: "tidal", name: "Tidal", effect: "Big ocean stretch with a slow, floaty sway", cost: 0, chapter: 0, conflicts: ["heavyGel"], unlock: "world", unlockText: "Opens with Jelly Ocean" },
  { id: "dreamMix", name: "Dream mix", effect: "Half mochi, half jelly: a mixed-material feel", cost: 0, chapter: 0, unlock: "world", unlockText: "Opens with Dreamland" },
  { id: "rainbowGel", name: "Rainbow gel", effect: "Shifting rainbow colours", cost: 0, chapter: 0, unlock: "golds5", unlockText: "Earn 5 gold medals" },
];

/** Discoverable 3-mod recipes: the exact set (any order) reveals a named look. */
export interface Recipe { id: string; name: string; mods: [LabModId, LabModId, LabModId]; look: 1 | 2 | 3 }
export const RECIPES: readonly Recipe[] = [
  { id: "galaxy", name: "Galaxy Jelly", mods: ["extraStretchy", "bubbles", "glitter"], look: 3 },
  { id: "marshmallow", name: "Marshmallow Cloud", mods: ["extraSoft", "slowRising", "glow"], look: 1 },
  { id: "bouncyCastle", name: "Bouncy Castle", mods: ["superBouncy", "extraStretchy", "colorChange"], look: 3 },
  { id: "lavaLamp", name: "Lava Lamp", mods: ["liquid", "glow", "colorChange"], look: 2 },
  { id: "popcorn", name: "Popcorn", mods: ["crunchy", "bubbles", "superBouncy"], look: 2 },
  { id: "moonMochi", name: "Moon Mochi", mods: ["zeroG", "glow", "extraSoft"], look: 1 },
  { id: "sparkleSoda", name: "Sparkle Soda", mods: ["bubbles", "glitter", "glow"], look: 1 },
  { id: "rainbowSwirl", name: "Rainbow Swirl", mods: ["rainbowGel", "liquid", "glitter"], look: 3 },
  { id: "sleepySloth", name: "Sleepy Sloth", mods: ["slowMotion", "slowRising", "extraSoft"], look: 1 },
  { id: "crystalCandy", name: "Crystal Candy", mods: ["crunchy", "glitter", "colorChange"], look: 2 },
];
export const LAB_BY_ID = Object.fromEntries(LAB_MODS.map((m) => [m.id, m])) as Record<LabModId, LabMod>;

// ---------- Factory chapters ----------

export interface Chapter {
  name: string;
  unlocks: string[];
  wall: string;
  dot: string;
  shelf: string;
  edge: string;
}

export const CHAPTERS: readonly Chapter[] = [
  { name: "Bedroom Workshop", unlocks: ["Squeezing, machines and your starter collection"], wall: "#f6e8df", dot: "#efd9cd", shelf: "#e5c4a6", edge: "#d3ab89" },
  { name: "Squishy Shop", unlocks: ["Candyland: 4 new squishies", "Squishy Lab", "Star specializations"], wall: "#e6f2ea", dot: "#d3e8da", shelf: "#e9cfae", edge: "#d1b08b" },
  { name: "Toy Factory", unlocks: ["Jelly Ocean: 4 new squishies", "Factory specializations", "Squish Expeditions"], wall: "#e6ebf3", dot: "#d4dcea", shelf: "#cfd6e0", edge: "#aeb8c6" },
  { name: "Mega Factory", unlocks: ["Fusion: a second squishy's ability", "Advanced material mods", "A free head start every run"], wall: "#f8e9d6", dot: "#f0d8ba", shelf: "#dcb894", edge: "#c09670" },
  { name: "Cosmic Factory", unlocks: ["Cosmic Squish: 4 new squishies", "Zero-G lab mod", "Endgame achievements"], wall: "#e9e4f6", dot: "#d8cfee", shelf: "#cbbfe3", edge: "#a99ccc" },
];

// ---------- Expansion unlocks (Sprint 3.2) ----------

/** What each Factory Expansion opens. `ready: false` entries are planned and shown as "coming soon". */
export const EXPANSION_UNLOCKS: readonly { at: number; name: string; text: string; ready: boolean }[] = [
  { at: 1, name: "Candyland and the full Lab", text: "4 candy squishies, the Sticky mod, every Lab mod and star upgrades", ready: true },
  { at: 2, name: "Jelly Ocean and Expeditions", text: "4 ocean squishies, the Tidal mod and Squish Expeditions", ready: true },
  { at: 3, name: "Advanced material mods", text: "Heavy gel and Jelly wobble, Better mastery rewards, Fusion, and a free head start every run", ready: true },
  { at: 4, name: "Cosmic Squish", text: "4 cosmic squishies and the Zero-G mod", ready: true },
  { at: 5, name: "Dreamland and Legendary variants", text: "3 dream squishies, the Dream mix mod, and legendary looks from expedition tokens", ready: true },
];
/** From this expansion on, each run starts with free machines worth 2^expansions coins/s (before bonuses). */
export const REBUILD_FROM = 3;
/** Free head-start machines are capped per machine type, so a run's own purchases still matter. */
export const REBUILD_CAP = 25;

// ---------- Squish Worlds (Sprint 3.1) ----------

/** One world objective, checked against state in progress.ts. */
export type WorldObjective =
  | { kind: "ownWorld" }
  | { kind: "worldSigs" }
  | { kind: "gold"; ch: ChallengeId; level: number }
  | { kind: "golds"; n: number }
  | { kind: "recipes"; n: number }
  | { kind: "expeditions"; n: number }
  | { kind: "expBest"; n: number }
  | { kind: "adultPets"; n: number }
  | { kind: "mastered"; n: number }
  | { kind: "frenzies"; n: number };

export interface WorldTheme { wall: string; dot: string; shelf: string; edge: string }
export interface World {
  id: WorldId;
  name: string;
  blurb: string;
  theme: WorldTheme;
  /** Its physical modifier: a Lab mod granted when the world opens. */
  modifier: LabModId | null;
  objectives: WorldObjective[];
  /** ASMR backdrop index unlocked by completing the world (its themed cosmetic). */
  backdrop: number;
  unlock: { expansions: number };
}

export const WORLDS: readonly World[] = [
  {
    id: "toyShop", name: "Toy Shop", blurb: "Where every squish begins.", modifier: null, backdrop: 4, unlock: { expansions: 0 },
    theme: { wall: "#f6e8df", dot: "#efd9cd", shelf: "#e5c4a6", edge: "#d3ab89" },
    objectives: [{ kind: "ownWorld" }, { kind: "gold", ch: "perfectRush", level: 3 }, { kind: "gold", ch: "bubbleBurst", level: 3 }, { kind: "frenzies", n: 25 }, { kind: "mastered", n: 2 }],
  },
  {
    id: "candyland", name: "Candyland", blurb: "Sticky, sugary and stretchy.", modifier: "sticky", backdrop: 5, unlock: { expansions: 1 },
    theme: { wall: "#fbe3ee", dot: "#f6cfe0", shelf: "#f3c2d2", edge: "#dc9cb4" },
    objectives: [{ kind: "ownWorld" }, { kind: "worldSigs" }, { kind: "gold", ch: "stretchMaster", level: 5 }, { kind: "gold", ch: "bubbleBurst", level: 6 }, { kind: "recipes", n: 3 }],
  },
  {
    id: "ocean", name: "Jelly Ocean", blurb: "Floaty, wobbly and full of bubbles.", modifier: "tidal", backdrop: 6, unlock: { expansions: 2 },
    theme: { wall: "#dff1f6", dot: "#c9e6ef", shelf: "#bcdce6", edge: "#8fbccb" },
    objectives: [{ kind: "ownWorld" }, { kind: "worldSigs" }, { kind: "gold", ch: "bubbleBurst", level: 8 }, { kind: "expeditions", n: 3 }, { kind: "adultPets", n: 1 }],
  },
  {
    id: "cosmic", name: "Cosmic Squish", blurb: "Low gravity, high scores.", modifier: "zeroG", backdrop: 7, unlock: { expansions: 4 },
    theme: { wall: "#e7e2f6", dot: "#d6cdef", shelf: "#c8bce4", edge: "#a597cf" },
    objectives: [{ kind: "ownWorld" }, { kind: "worldSigs" }, { kind: "gold", ch: "perfectRush", level: 10 }, { kind: "golds", n: 25 }, { kind: "expBest", n: 2400 }],
  },
  {
    id: "dreamland", name: "Dreamland", blurb: "Every material at once.", modifier: "dreamMix", backdrop: 8, unlock: { expansions: 5 },
    theme: { wall: "#f3ecfb", dot: "#e6dcf6", shelf: "#e2d2ef", edge: "#bfa9d8" },
    objectives: [{ kind: "ownWorld" }, { kind: "worldSigs" }, { kind: "gold", ch: "sprint", level: 12 }, { kind: "gold", ch: "stretchMaster", level: 12 }, { kind: "mastered", n: 8 }, { kind: "expeditions", n: 10 }],
  },
];
export const WORLD_BY_ID = Object.fromEntries(WORLDS.map((w) => [w.id, w])) as Record<WorldId, World>;
export const worldSquishies = (w: WorldId) => SQUISHIES.filter((q) => q.world === w).map((q) => q.id);
/** ASMR backdrops 0–3 are always available; 4+ come from completed worlds. */
export const BASE_BACKDROPS = 4;

// ---------- Star upgrades: permanent quality of life, bought with stars, never refunded ----------

export type StarUpId = "kit" | "labSlot" | "mastery";
export interface StarUp { id: StarUpId; name: string; per: string; max: number; cost: (level: number) => number; expansions: number }
export const STAR_UPS: readonly StarUp[] = [
  { id: "kit", name: "Starting kit", per: "Each run starts with +10 Tiny Squeezers and +5 Mechanical Hands", max: 5, cost: (l) => 2 * (l + 1), expansions: 1 },
  { id: "labSlot", name: "Extra Lab slot", per: "One more active Lab mod (4 instead of 3)", max: 1, cost: () => 5, expansions: 1 },
  { id: "mastery", name: "Better mastery rewards", per: "Mastery levels +2% more each; fully mastered toys +25% more", max: 3, cost: (l) => 3 * (l + 1), expansions: 3 },
];
export const STAR_UP_BY_ID = Object.fromEntries(STAR_UPS.map((u) => [u.id, u])) as Record<StarUpId, StarUp>;

// ---------- Star specializations ----------

export type SpecId = "perfectPower" | "comboPower" | "production" | "automation" | "petPower" | "masteryPower";
export interface Spec {
  id: SpecId;
  branch: "Squeeze" | "Factory" | "Collector";
  name: string;
  per: string; // effect per level
  chapter: number;
}
export const SPEC_MAX = 5;
/** Star cost of the next level (level is current). */
export const specCost = (level: number) => level + 1;
export const SPECS: readonly Spec[] = [
  { id: "perfectPower", branch: "Squeeze", name: "Perfect power", per: "Perfect payouts +20%", chapter: 1 },
  { id: "comboPower", branch: "Squeeze", name: "Combo power", per: "Combo bonuses +15%", chapter: 1 },
  { id: "production", branch: "Factory", name: "Production", per: "Machine output +20%", chapter: 2 },
  { id: "automation", branch: "Factory", name: "Automation", per: "Offline earnings +10% of income", chapter: 2 },
  { id: "petPower", branch: "Collector", name: "Pet abilities", per: "Pet effects +10%", chapter: 1 },
  { id: "masteryPower", branch: "Collector", name: "Mastery power", per: "Mastery bonus +5% per level", chapter: 1 },
];

// ---------- Daily and weekly objectives ----------

export type DailyKind =
  | "perfects" | "stretches" | "frenzies" | "medal" | "silver" | "pops" | "events" | "challenges"
  | "differentChallenges" | "personalBest" | "labCombo" | "signatureMoves" | "signatureChallenge" | "expedition";
export const DAILY_KINDS: readonly DailyKind[] = [
  "perfects", "stretches", "frenzies", "medal", "silver", "pops", "events", "challenges",
  "differentChallenges", "personalBest", "labCombo", "signatureMoves", "signatureChallenge", "expedition",
];
export interface DailyTemplate { kind: DailyKind; min: number; max: number; text: (n: number) => string }
export const DAILY_TEMPLATES: readonly DailyTemplate[] = [
  { kind: "perfects", min: 8, max: 20, text: (n) => `Make ${n} perfect releases` },
  { kind: "stretches", min: 15, max: 35, text: (n) => `Stretch ${n} times` },
  { kind: "frenzies", min: 2, max: 3, text: (n) => `Reach Squish Frenzy ${n} times` },
  { kind: "medal", min: 1, max: 2, text: (n) => `Earn ${n} challenge medal${n > 1 ? "s" : ""}` },
  { kind: "silver", min: 1, max: 1, text: () => "Earn a Silver medal or better" },
  { kind: "pops", min: 15, max: 40, text: (n) => `Pop ${n} bubbles` },
  { kind: "events", min: 1, max: 3, text: (n) => `Join ${n} squish event${n > 1 ? "s" : ""}` },
  { kind: "challenges", min: 2, max: 4, text: (n) => `Play ${n} challenges` },
  { kind: "differentChallenges", min: 2, max: 2, text: (n) => `Play ${n} different challenges` },
  { kind: "personalBest", min: 1, max: 1, text: () => "Beat a personal best" },
  { kind: "labCombo", min: 1, max: 1, text: () => "Try a new Lab combination" },
  { kind: "signatureMoves", min: 10, max: 20, text: (n) => `Perform your squishy's signature move ${n} times` },
  { kind: "signatureChallenge", min: 1, max: 1, text: () => "Play a signature challenge" },
  { kind: "expedition", min: 1, max: 1, text: () => "Finish a Squish Expedition" },
];
export const DAILY_COUNT = 3;

export type WeeklyKind = "medal" | "masteryUp" | "expedition" | "variants";
export const WEEKLY_TEMPLATES: readonly { kind: WeeklyKind; target: number; text: string }[] = [
  { kind: "medal", target: 12, text: "Earn 12 challenge medals this week" },
  { kind: "masteryUp", target: 3, text: "Gain 3 mastery levels this week" },
  { kind: "expedition", target: 5, text: "Complete 5 Squish Expeditions this week" },
  { kind: "variants", target: 3, text: "Unlock 3 variants this week" },
];

// ---------- Short events ----------

export type EventId = "bubbleShower" | "miniSquishies" | "rainbowSqueeze" | "factoryRush" | "superStretch" | "giantSquishy";
export interface GameEvent { id: EventId; name: string; how: string; secs: number }
export const EVENTS: readonly GameEvent[] = [
  { id: "bubbleShower", name: "Bubble shower", how: "Pop the bubbles!", secs: 15 },
  { id: "miniSquishies", name: "Mini squishies", how: "Squeeze the tiny toys!", secs: 15 },
  { id: "rainbowSqueeze", name: "Rainbow squeeze", how: "Tap, perfect release and stretch!", secs: 20 },
  { id: "factoryRush", name: "Factory rush", how: "Machines at ×5!", secs: 15 },
  { id: "superStretch", name: "Super stretch", how: "Stretch onto 3 targets!", secs: 20 },
  { id: "giantSquishy", name: "Giant squishy", how: "Everything pays ×3!", secs: 15 },
];
export const EVENT_GAP = { first: 180, min: 150, max: 240 } as const; // seconds

// ---------- Pets: growth and guaranteed unlocks ----------

export const PET_STAGES = [
  { name: "Baby", xp: 0, effect: 1, size: 0.85 },
  { name: "Teen", xp: 250, effect: 1.1, size: 1 },
  { name: "Adult", xp: 1200, effect: 1.25, size: 1.12 },
] as const;
export type Accessory = "none" | "bow" | "crown";
export const ACCESSORIES: readonly { id: Accessory; name: string; stage: number }[] = [
  { id: "none", name: "None", stage: 0 },
  { id: "bow", name: "Bow", stage: 1 },
  { id: "crown", name: "Crown", stage: 2 },
];

/** Deterministic pet unlocks, alongside eggs. */
export const PET_UNLOCKS: Record<PetId, string> = {
  pom: "Finish your first challenge",
  sprout: "Own 10 of any machine",
  fizz: "Gold in Bubble Burst",
  glim: "Complete 5 daily objectives",
  moth: "Gold in Perfect Rush",
  whale: "Reach the Toy Factory chapter",
};

// ---------- Achievements ----------

export type AchStat =
  | "squeezes" | "perfects" | "bestStreak" | "owned" | "medals" | "golds" | "pets" | "adultPets" | "expansions"
  | "frenzies" | "labMods" | "rainbows" | "dailies" | "events" | "runCoins" | "mastered";
export interface Achievement { id: string; name: string; stat: AchStat; target: number }
export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "squeeze1k", name: "Squeeze 1,000 times", stat: "squeezes", target: 1_000 },
  { id: "squeeze10k", name: "Squeeze 10,000 times", stat: "squeezes", target: 10_000 },
  { id: "perfect100", name: "100 perfect releases", stat: "perfects", target: 100 },
  { id: "streak15", name: "15 perfects in a row", stat: "bestStreak", target: 15 },
  { id: "own8", name: "Own 8 squishies", stat: "owned", target: 8 },
  { id: "ownAll", name: "Own every squishy", stat: "owned", target: SQUISHIES.length },
  { id: "medal1", name: "Earn a challenge medal", stat: "medals", target: 1 },
  { id: "gold5", name: "Earn 5 gold medals", stat: "golds", target: 5 },
  { id: "pets3", name: "Collect 3 pets", stat: "pets", target: 3 },
  { id: "petsAll", name: "Collect every pet", stat: "pets", target: 6 },
  { id: "adult", name: "Raise a pet to Adult", stat: "adultPets", target: 1 },
  { id: "expand1", name: "First factory expansion", stat: "expansions", target: 1 },
  { id: "cosmic", name: "Reach the Cosmic Factory", stat: "expansions", target: 4 },
  { id: "frenzy25", name: "Reach Frenzy 25 times", stat: "frenzies", target: 25 },
  { id: "lab3", name: "Unlock 3 lab mods", stat: "labMods", target: 3 },
  { id: "rainbow", name: "Unlock a Rainbow variant", stat: "rainbows", target: 1 },
  { id: "daily10", name: "Complete 10 daily objectives", stat: "dailies", target: 10 },
  { id: "events10", name: "Join 10 squish events", stat: "events", target: 10 },
  { id: "million", name: "Earn 1M coins in one run", stat: "runCoins", target: 1_000_000 },
  { id: "master3", name: "Fully master 3 squishies", stat: "mastered", target: 3 },
];

/** Metrics recorded once, as seconds of play when first reached (local playtest instrumentation). */
export const METRIC_KEYS = [
  "firstSqueeze", "firstUpgrade", "firstPerfect", "firstMachine", "firstSpin", "firstSquishy", "firstChallenge",
  "firstBoost", "firstPet", "firstVariant", "firstSpec", "firstExpansion", "firstLab", "firstChallengeRetry",
  "firstLabPreview", "firstSignature", "firstExpedition", "firstRecipe", "firstLevel4",
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];
