// Every tunable in the game lives here. Adding a squishy = art + one entry.

export type MaterialId = "mochi" | "foam" | "jelly" | "rubber" | "slime" | "cosmic";

export interface Material {
  name: string;
  /** Spring stiffness while the player is pressing (how fast it compresses). */
  kPress: number;
  /** Spring stiffness when released (sets recovery speed). */
  kRelease: number;
  /** Damping ratio on release: <1 wobbles, >=1 creeps back. */
  zeta: number;
  /** Neighbour coupling: higher = surface ripples travel. */
  coupling: number;
  /** How much the top of the toy overshoots relative to the base. */
  topLoose: number;
  /** Max squash (0..1) at full press. */
  squash: number;
  particle: "heart" | "bubble" | "drop" | "star" | "spark";
  /** Payout multipliers per gesture. Each material has one clearly best move (its signature). */
  moves: { tap: number; hold: number; stretch: number; risen: number };
  /** Which gesture the Signature Move upgrade boosts ("all" = half the bonus on every gesture). */
  sig: "perfect" | "risen" | "stretch" | "tap" | "all";
  /** Slime: stretch payout grows with how long you hold the stretch (per second, up to 2 s). */
  stretchHold?: number;
  /** Cosmic: combo bonuses are this much stronger. */
  comboBoost?: number;
  signature: string;
}

export const MATERIALS: Record<MaterialId, Material> = {
  // Tuning targets from the design doc: mochi 0.3–0.5s soft bounce, foam 1.5–3s slow rise,
  // jelly 0.5–0.8s with several oscillations, rubber 0.2–0.3s strong recoil.
  mochi: { name: "Mochi", kPress: 900, kRelease: 380, zeta: 0.42, coupling: 60, topLoose: 0.25, squash: 0.42, particle: "heart",
    moves: { tap: 1, hold: 1, stretch: 0.7, risen: 1 }, sig: "perfect", signature: "Perfect release pays most" },
  foam: { name: "Memory foam", kPress: 700, kRelease: 5, zeta: 1.15, coupling: 10, topLoose: 0.05, squash: 0.5, particle: "bubble",
    moves: { tap: 0.4, hold: 0.3, stretch: 0.5, risen: 13 }, sig: "risen", signature: "Wait for the full rise, then tap" },
  jelly: { name: "Jelly", kPress: 800, kRelease: 700, zeta: 0.2, coupling: 120, topLoose: 0.55, squash: 0.36, particle: "drop",
    moves: { tap: 0.7, hold: 0.5, stretch: 1.6, risen: 1 }, sig: "stretch", signature: "Stretch and let go pays most" },
  rubber: { name: "Rubber", kPress: 1800, kRelease: 2600, zeta: 0.42, coupling: 40, topLoose: 0.3, squash: 0.28, particle: "star",
    moves: { tap: 1.3, hold: 0.55, stretch: 0.5, risen: 1 }, sig: "tap", signature: "Rapid taps pay most" },
  // Toy Factory chapter: sticky, stretchy slime. Holding a stretch keeps paying more.
  slime: { name: "Slime", kPress: 600, kRelease: 150, zeta: 0.6, coupling: 90, topLoose: 0.45, squash: 0.4, particle: "drop",
    moves: { tap: 0.5, hold: 0.5, stretch: 1, risen: 1 }, sig: "stretch", stretchHold: 2, signature: "Stretch and hold, then let go" },
  // Cosmic Factory chapter: floaty, slow-orbit wobble. Every move pays evenly; combos are stronger.
  cosmic: { name: "Cosmic gel", kPress: 700, kRelease: 140, zeta: 0.22, coupling: 70, topLoose: 0.6, squash: 0.38, particle: "spark",
    moves: { tap: 1, hold: 0.45, stretch: 1, risen: 1 }, sig: "all", comboBoost: 1.6, signature: "Long combos pay most" },
};

export type SquishyId =
  | "bunny" | "toast" | "dumpling" | "jellybear" | "axolotl" | "frog" | "penguin" | "peach" | "capybara" | "cat"
  | "avocado" | "strawberry" | "boba" | "ghost" | "octopus" | "donut" | "dragon"
  | "marshmallow" | "gumdrop" | "cottoncandy" | "jellyfish" | "pufferfish" | "seal"
  | "planet" | "alien" | "moon" | "cloud" | "unicorn" | "star";

/** Squish Worlds (Sprint 3.1): each squishy belongs to one; worlds open with Factory Expansions. */
export type WorldId = "toyShop" | "candyland" | "ocean" | "cosmic" | "dreamland";

export type Ability =
  | { kind: "longCombo"; graceMult: number }
  | { kind: "risenCombo"; amount: number }
  | { kind: "stretchCombo"; amount: number }
  | { kind: "comboPerTap"; amount: number }
  | { kind: "holdBonus"; mult: number }
  | { kind: "offlineBonus"; mult: number }
  | { kind: "bubblePop"; every: number; mult: number }
  | { kind: "perfectBonus"; mult: number }
  | { kind: "holdSpeed"; mult: number }
  | { kind: "comboFloor"; floor: number }
  | { kind: "doubleTap"; chance: number }
  | { kind: "passiveBonus"; mult: number }
  | { kind: "frenzySecs"; secs: number }
  | { kind: "goldenMult"; mult: number }
  | { kind: "multiTouch"; mult: number }
  | { kind: "frenzyMult"; mult: number };

export type EyeStyle = "dot" | "bean" | "sleepy" | "wide" | "tiny" | "joy";
export type MouthStyle = "w" | "smile" | "cat" | "dot" | "grin" | "laugh";

export interface Face {
  /** Face centre in texture UV space (0..1). */
  x: number;
  y: number;
  /** Face scale relative to texture width. */
  size: number;
  /** Eye spacing as a multiple of size. */
  gap: number;
  eyes: EyeStyle;
  mouth: MouthStyle;
  ink: string;
  blush: string;
}

export interface Squishy {
  id: SquishyId;
  name: string;
  material: MaterialId;
  cost: number;
  blurb: string;
  ability: Ability;
  abilityText: string;
  face: Face;
  /** The world it belongs to; it can be bought once that world is open. */
  world: WorldId;
}

export const SQUISHIES: readonly Squishy[] = [
  {
    id: "bunny", name: "Mochi Bunny", material: "mochi", cost: 0,
    world: "toyShop",
    blurb: "Soft and bouncy.",
    ability: { kind: "longCombo", graceMult: 1.6 }, abilityText: "Combos fade 60% slower",
    face: { x: 0.5, y: 0.61, size: 0.28, gap: 0.94, eyes: "joy", mouth: "laugh", ink: "#4a1526", blush: "#f2799c" },
  },
  {
    id: "toast", name: "Toastie", material: "foam", cost: 1_200,
    world: "toyShop",
    blurb: "Rises slowly. Be patient.",
    ability: { kind: "risenCombo", amount: 8 }, abilityText: "Fully risen squeezes add +8 combo",
    face: { x: 0.5, y: 0.55, size: 0.2, gap: 1.3, eyes: "dot", mouth: "smile", ink: "#5a3a22", blush: "#f0a080" },
  },
  {
    id: "dumpling", name: "Dumpling", material: "mochi", cost: 3_000,
    world: "toyShop",
    blurb: "Steamy, pleated and plump.",
    ability: { kind: "holdSpeed", mult: 1.3 }, abilityText: "Holds charge 30% faster",
    face: { x: 0.5, y: 0.66, size: 0.2, gap: 1.4, eyes: "dot", mouth: "w", ink: "#4a3a30", blush: "#f2a7a0" },
  },
  {
    id: "jellybear", name: "Jelly Bear", material: "jelly", cost: 12_000,
    world: "toyShop",
    blurb: "Wobbly and elastic.",
    ability: { kind: "stretchCombo", amount: 6 }, abilityText: "Each stretch adds +6 combo",
    face: { x: 0.5, y: 0.37, size: 0.21, gap: 1.25, eyes: "dot", mouth: "cat", ink: "#2f5a45", blush: "#f2a3a8" },
  },
  {
    id: "axolotl", name: "Axolotl", material: "jelly", cost: 40_000,
    world: "toyShop",
    blurb: "Regenerates its combo.",
    ability: { kind: "comboFloor", floor: 10 }, abilityText: "Combo never fades below 10",
    face: { x: 0.5, y: 0.5, size: 0.2, gap: 1.5, eyes: "dot", mouth: "smile", ink: "#5a2f3a", blush: "#f08aa0" },
  },
  {
    id: "frog", name: "Bouncy Frog", material: "rubber", cost: 120_000,
    world: "toyShop",
    blurb: "Boings back instantly.",
    ability: { kind: "comboPerTap", amount: 2 }, abilityText: "Taps build combo twice as fast",
    face: { x: 0.5, y: 0.52, size: 0.22, gap: 1.6, eyes: "wide", mouth: "grin", ink: "#2f4a2a", blush: "#f2a090" },
  },
  {
    id: "penguin", name: "Penguin", material: "rubber", cost: 350_000,
    world: "toyShop",
    blurb: "Slides into extra squeezes.",
    ability: { kind: "doubleTap", chance: 0.12 }, abilityText: "12% of taps slide into a free extra tap",
    face: { x: 0.5, y: 0.5, size: 0.19, gap: 1.35, eyes: "bean", mouth: "dot", ink: "#2c2f40", blush: "#f2a3b0" },
  },
  {
    id: "peach", name: "Peach", material: "mochi", cost: 1_000_000,
    world: "toyShop",
    blurb: "Plump, sweet, squeezable.",
    ability: { kind: "holdBonus", mult: 2 }, abilityText: "×2 coins on hold-and-release",
    face: { x: 0.5, y: 0.62, size: 0.21, gap: 1.4, eyes: "bean", mouth: "dot", ink: "#5a3030", blush: "#f08c8c" },
  },
  {
    id: "capybara", name: "Capybara", material: "foam", cost: 3_000_000,
    world: "toyShop",
    blurb: "Extremely chill.",
    ability: { kind: "passiveBonus", mult: 1.3 }, abilityText: "Machines +30% while equipped",
    face: { x: 0.5, y: 0.6, size: 0.19, gap: 1.45, eyes: "sleepy", mouth: "smile", ink: "#4a3322", blush: "#e8a088" },
  },
  {
    id: "cat", name: "Sleepy Cat", material: "foam", cost: 8_000_000,
    world: "toyShop",
    blurb: "Naps between squeezes.",
    ability: { kind: "offlineBonus", mult: 2 }, abilityText: "×2 offline earnings while equipped",
    face: { x: 0.5, y: 0.5, size: 0.19, gap: 1.4, eyes: "sleepy", mouth: "cat", ink: "#3d3548", blush: "#e8a4c0" },
  },
  {
    id: "avocado", name: "Avocado", material: "rubber", cost: 20_000_000,
    world: "toyShop",
    blurb: "Pit stops pay big.",
    ability: { kind: "bubblePop", every: 20, mult: 20 }, abilityText: "Every 20th squeeze pays ×20",
    face: { x: 0.5, y: 0.42, size: 0.17, gap: 1.5, eyes: "dot", mouth: "smile", ink: "#33402a", blush: "#f0a090" },
  },
  {
    id: "strawberry", name: "Strawberry Milk", material: "jelly", cost: 50_000_000,
    world: "toyShop",
    blurb: "Sweet, wobbly, long-lasting.",
    ability: { kind: "frenzySecs", secs: 4 }, abilityText: "Frenzy lasts 4s longer",
    face: { x: 0.47, y: 0.47, size: 0.15, gap: 1.5, eyes: "bean", mouth: "w", ink: "#5a2a3a", blush: "#f08ca0" },
  },
  {
    id: "boba", name: "Boba", material: "jelly", cost: 110_000_000,
    world: "toyShop",
    blurb: "Full of poppable pearls.",
    ability: { kind: "bubblePop", every: 7, mult: 8 }, abilityText: "Every 7th squeeze pops a pearl for ×8",
    face: { x: 0.5, y: 0.645, size: 0.16, gap: 1.45, eyes: "tiny", mouth: "w", ink: "#4a3020", blush: "#f0a0a0" },
  },
  {
    id: "donut", name: "Donut", material: "rubber", cost: 250_000_000,
    world: "toyShop",
    blurb: "Springy, sprinkled, perfect.",
    ability: { kind: "perfectBonus", mult: 3 }, abilityText: "×3 bonus on perfect releases",
    face: { x: 0.5, y: 0.805, size: 0.15, gap: 1.9, eyes: "bean", mouth: "smile", ink: "#5a2a3a", blush: "#f0909c" },
  },
  {
    id: "marshmallow", name: "Marshmallow", material: "foam", cost: 80_000_000,
    world: "candyland",
    blurb: "Puffy, powdery and slow to rise.",
    ability: { kind: "holdBonus", mult: 1.5 }, abilityText: "×1.5 coins on hold-and-release",
    face: { x: 0.5, y: 0.52, size: 0.19, gap: 1.4, eyes: "sleepy", mouth: "w", ink: "#6a3a52", blush: "#f2a0b8" },
  },
  {
    id: "gumdrop", name: "Gumdrop", material: "jelly", cost: 150_000_000,
    world: "candyland",
    blurb: "Sugar-coated and very wobbly.",
    ability: { kind: "stretchCombo", amount: 8 }, abilityText: "Each stretch adds +8 combo",
    face: { x: 0.5, y: 0.6, size: 0.19, gap: 1.4, eyes: "dot", mouth: "smile", ink: "#24503a", blush: "#f2a0a8" },
  },
  {
    id: "ghost", name: "Ghost", material: "slime", cost: 250_000_000,
    world: "candyland",
    blurb: "Boo! Very stretchy.",
    ability: { kind: "goldenMult", mult: 2 }, abilityText: "Golden taps worth double",
    face: { x: 0.5, y: 0.42, size: 0.2, gap: 1.35, eyes: "tiny", mouth: "dot", ink: "#3d3550", blush: "#e9a6c8" },
  },
  {
    id: "cottoncandy", name: "Cotton Candy", material: "mochi", cost: 400_000_000,
    world: "candyland",
    blurb: "A fluffy cloud of sugar.",
    ability: { kind: "longCombo", graceMult: 1.8 }, abilityText: "Combos fade 80% slower",
    face: { x: 0.5, y: 0.52, size: 0.19, gap: 1.45, eyes: "bean", mouth: "w", ink: "#4a3458", blush: "#f49ab8" },
  },
  {
    id: "jellyfish", name: "Jellyfish", material: "jelly", cost: 500_000_000,
    world: "ocean",
    blurb: "Drifts and wobbles forever.",
    ability: { kind: "comboFloor", floor: 15 }, abilityText: "Combo never fades below 15",
    face: { x: 0.5, y: 0.34, size: 0.18, gap: 1.5, eyes: "dot", mouth: "w", ink: "#46306a", blush: "#f0a0c8" },
  },
  {
    id: "octopus", name: "Octopus", material: "slime", cost: 800_000_000,
    world: "ocean",
    blurb: "Eight arms, all squeezing.",
    ability: { kind: "multiTouch", mult: 2 }, abilityText: "Multi-finger squeezes pay ×2",
    face: { x: 0.5, y: 0.4, size: 0.2, gap: 1.4, eyes: "bean", mouth: "w", ink: "#5a2440", blush: "#f08cb0" },
  },
  {
    id: "pufferfish", name: "Pufferfish", material: "rubber", cost: 1_200_000_000,
    world: "ocean",
    blurb: "Puffs up when you squeeze.",
    ability: { kind: "doubleTap", chance: 0.15 }, abilityText: "15% of taps puff into a free extra tap",
    face: { x: 0.5, y: 0.47, size: 0.2, gap: 1.6, eyes: "wide", mouth: "dot", ink: "#5a4210", blush: "#f2a080" },
  },
  {
    id: "seal", name: "Seal Pup", material: "mochi", cost: 1_800_000_000,
    world: "ocean",
    blurb: "Round, cold and very chill.",
    ability: { kind: "passiveBonus", mult: 1.4 }, abilityText: "Machines +40% while equipped",
    face: { x: 0.5, y: 0.47, size: 0.2, gap: 1.45, eyes: "bean", mouth: "w", ink: "#3a4058", blush: "#f0a8b8" },
  },
  {
    id: "dragon", name: "Baby Dragon", material: "cosmic", cost: 3_000_000_000,
    world: "cosmic",
    blurb: "A tiny star-born dragon.",
    ability: { kind: "frenzyMult", mult: 2 }, abilityText: "Frenzy pays ×2",
    face: { x: 0.5, y: 0.37, size: 0.17, gap: 1.45, eyes: "dot", mouth: "grin", ink: "#3a2a55", blush: "#e8a0c8" },
  },
  {
    id: "planet", name: "Planet", material: "rubber", cost: 6_000_000_000,
    world: "cosmic",
    blurb: "A bouncy little world.",
    ability: { kind: "frenzySecs", secs: 5 }, abilityText: "Frenzy lasts 5s longer",
    face: { x: 0.5, y: 0.5, size: 0.17, gap: 1.3, eyes: "dot", mouth: "smile", ink: "#5a2a22", blush: "#f6a890" },
  },
  {
    id: "alien", name: "Alien Blob", material: "slime", cost: 12_000_000_000,
    world: "cosmic",
    blurb: "Visiting from very far away.",
    ability: { kind: "multiTouch", mult: 2.5 }, abilityText: "Multi-finger squeezes pay ×2.5",
    face: { x: 0.5, y: 0.56, size: 0.19, gap: 1.45, eyes: "wide", mouth: "smile", ink: "#2f4a1a", blush: "#f0a890" },
  },
  {
    id: "moon", name: "Moon Bun", material: "cosmic", cost: 16_000_000_000,
    world: "cosmic",
    blurb: "Sleepy, soft and glowing.",
    ability: { kind: "goldenMult", mult: 2.5 }, abilityText: "Golden taps worth ×2.5",
    face: { x: 0.5, y: 0.57, size: 0.18, gap: 1.45, eyes: "sleepy", mouth: "w", ink: "#4a3a2a", blush: "#f2a898" },
  },
  {
    id: "cloud", name: "Cloud", material: "foam", cost: 50_000_000_000,
    world: "dreamland",
    blurb: "Naps on the breeze.",
    ability: { kind: "offlineBonus", mult: 3 }, abilityText: "×3 offline earnings while equipped",
    face: { x: 0.5, y: 0.6, size: 0.17, gap: 1.5, eyes: "sleepy", mouth: "smile", ink: "#3a4270", blush: "#f2a8c0" },
  },
  {
    id: "unicorn", name: "Unicorn", material: "mochi", cost: 100_000_000_000,
    world: "dreamland",
    blurb: "Pure dream magic.",
    ability: { kind: "frenzyMult", mult: 2.5 }, abilityText: "Frenzy pays ×2.5",
    face: { x: 0.5, y: 0.66, size: 0.17, gap: 1.45, eyes: "bean", mouth: "smile", ink: "#4a3458", blush: "#f4a0c0" },
  },
  {
    id: "star", name: "Star Puff", material: "cosmic", cost: 200_000_000_000,
    world: "dreamland",
    blurb: "A wish you can squeeze.",
    ability: { kind: "bubblePop", every: 5, mult: 10 }, abilityText: "Every 5th squeeze pays ×10",
    face: { x: 0.5, y: 0.55, size: 0.15, gap: 1.5, eyes: "dot", mouth: "w", ink: "#5a4a10", blush: "#f4a890" },
  },
];

export const SQUISHY_BY_ID = Object.fromEntries(SQUISHIES.map((s) => [s.id, s])) as Record<SquishyId, Squishy>;

export type UpgradeId = "power" | "perfect" | "combo" | "elastic" | "golden" | "frenzy";

export interface Upgrade {
  id: UpgradeId;
  name: string;
  icon: string;
  baseCost: number;
  growth: number;
  max: number;
  describe: (level: number) => string;
}

export const UPGRADES: readonly Upgrade[] = [
  { id: "power", name: "Squeeze Power", icon: "power", baseCost: 35, growth: 1.2, max: 500,
    describe: () => "+1 coin per squeeze" },
  { id: "perfect", name: "Signature Move", icon: "perfect", baseCost: 250, growth: 1.75, max: 25,
    describe: (l) => `Special moves pay +${(l + 1) * 25}%` },
  { id: "combo", name: "Combo Mastery", icon: "combo", baseCost: 600, growth: 1.8, max: 25,
    describe: (l) => `Combo bonus +${(l + 1) * 15}%` },
  { id: "elastic", name: "Elasticity", icon: "elastic", baseCost: 350, growth: 1.7, max: 20,
    describe: (l) => `Combos last ${((l + 1) * 12).toFixed(0)}% longer` },
  { id: "golden", name: "Golden Touch", icon: "golden", baseCost: 1_500, growth: 1.85, max: 20,
    describe: (l) => `${(1 + (l + 1) * 0.4).toFixed(1)}% chance of ×20 coins` },
  { id: "frenzy", name: "Frenzy Power", icon: "frenzy", baseCost: 4_000, growth: 1.95, max: 15,
    describe: (l) => `Frenzy ×${(3 + (l + 1) * 0.5).toFixed(1)} for ${10 + (l + 1)}s` },
];

export type MachineId = "tiny" | "hand" | "roller" | "press" | "conveyor" | "factory";

export interface Machine {
  id: MachineId;
  name: string;
  baseRate: number;
  baseCost: number;
}

export const MACHINE_GROWTH = 1.15;
export const MACHINE_MILESTONES = [10, 25, 50, 100, 150, 200] as const;

export const MACHINES: readonly Machine[] = [
  { id: "tiny", name: "Tiny Squeezer", baseRate: 1, baseCost: 75 },
  { id: "hand", name: "Mechanical Hand", baseRate: 5, baseCost: 300 },
  { id: "roller", name: "Squish Roller", baseRate: 25, baseCost: 1_500 },
  { id: "press", name: "Squish Press", baseRate: 100, baseCost: 8_000 },
  { id: "conveyor", name: "Toy Conveyor", baseRate: 500, baseCost: 45_000 },
  { id: "factory", name: "Mini Factory", baseRate: 2_500, baseCost: 250_000 },
];

/** Combo tiers from the design doc. Frenzy triggers on reaching the last tier. */
export const COMBO_TIERS = [
  { at: 0, mult: 1 },
  { at: 10, mult: 1.25 },
  { at: 25, mult: 1.5 },
  { at: 50, mult: 2 },
] as const;
export const FRENZY_AT = 100;

export const TUNING = {
  comboGrace: 1.1, // seconds before combo starts decaying
  comboDecayPerSec: 9,
  holdChargeTime: 1.1,
  perfectWindow: 0.45, // seconds after full charge that still count as perfect
  holdComboPerSec: 4,
  dragComboEvery: 0.35, // local units of drag travel per combo point
  goldenMult: 20,
  frenzyBaseMult: 3,
  frenzyBaseSecs: 10,
  collectionBonus: 0.1, // +10% all income per squishy owned (beyond the first)
  starBonus: 0.1, // +10% all income per Squish Star
  prestigeUnit: 250_000_000, // run earnings for the first gem (sim: ~35 min at 3 taps/s; strong players ~20 min)
  offlineRate: 0.5,
  offlineCapSecs: 8 * 3600,
  boostMult: 2,
  boostSecs: 300,
  boostCooldownSecs: 180,
  /** Machine boost from an optional ad. */
  overdriveMult: 2,
  overdriveSecs: 300,
  masteryThresholds: [50, 200, 600, 1500, 4000, 10_000, 25_000],
  masteryBonus: 0.05,
} as const;

// ---------- Pets ----------

export type PetId = "pom" | "sprout" | "fizz" | "glim" | "moth" | "whale";
export type Rarity = "common" | "rare" | "epic" | "legendary";
export const RARITY_ORDER: readonly Rarity[] = ["common", "rare", "epic", "legendary"];

export const RARITIES: Record<Rarity, { name: string; chance: number; color: string; ink: string }> = {
  common: { name: "Common", chance: 0.6, color: "#dcebdf", ink: "#3f5f49" },
  rare: { name: "Rare", chance: 0.28, color: "#d3e3f8", ink: "#33568a" },
  epic: { name: "Epic", chance: 0.1, color: "#e8d9f6", ink: "#5f3f85" },
  legendary: { name: "Legendary", chance: 0.02, color: "#ffe6ad", ink: "#7d5708" },
};

export type PetPower =
  | { kind: "poke"; every: number } // auto-squeezes the toy
  | { kind: "machines"; bonus: number }
  | { kind: "combo"; graceMult: number }
  | { kind: "golden"; chance: number }
  | { kind: "perfect"; window: number; mult: number }
  | { kind: "frenzy"; at: number; secs: number; mult: number };

export interface Pet {
  id: PetId;
  name: string;
  rarity: Rarity;
  power: PetPower;
  /** Ability text at a given level (1..PET_MAX_LEVEL). */
  describe: (level: number) => string;
}

export const PET_MAX_LEVEL = 5;
/** Each extra level adds 25% to the pet's effect. */
export const petScale = (level: number) => 1 + 0.25 * (level - 1);

export const PETS: readonly Pet[] = [
  { id: "pom", name: "Pom", rarity: "common", power: { kind: "poke", every: 3.5 },
    describe: (l) => `Pokes your squishy every ${(3.5 / petScale(l)).toFixed(1)}s` },
  { id: "sprout", name: "Sprout", rarity: "common", power: { kind: "machines", bonus: 0.25 },
    describe: (l) => `Machines produce +${Math.round(25 * petScale(l))}%` },
  { id: "fizz", name: "Fizz", rarity: "rare", power: { kind: "combo", graceMult: 1.8 },
    describe: (l) => `Combos last ${(1.8 * petScale(l)).toFixed(1)}× longer` },
  { id: "glim", name: "Glim", rarity: "rare", power: { kind: "golden", chance: 0.03 },
    describe: (l) => `+${(3 * petScale(l)).toFixed(1)}% golden taps` },
  { id: "moth", name: "Mochi Moth", rarity: "epic", power: { kind: "perfect", window: 1.6, mult: 1.5 },
    describe: (l) => `Wider perfect window, perfects ×${(1.5 * petScale(l)).toFixed(2)}` },
  { id: "whale", name: "Star Whale", rarity: "legendary", power: { kind: "frenzy", at: 70, secs: 5, mult: 1.5 },
    describe: (l) => `Frenzy at combo 70, +5s, ×${(1.5 * petScale(l)).toFixed(2)} payouts` },
];
export const PET_BY_ID = Object.fromEntries(PETS.map((p) => [p.id, p])) as Record<PetId, Pet>;

/** Guarantees: an Epic-or-better within every 8 eggs, a Legendary by the 25th egg. */
export const EGG_PITY = { epic: 8, legendary: 25 } as const;

// ---------- Squish Wheel ----------

export type WheelPrize =
  | { kind: "coins"; minutes: number }
  | { kind: "egg"; minRarity: Rarity }
  | { kind: "frenzy" }
  | { kind: "boost"; minutes: number }
  | { kind: "golden"; taps: number }
  | { kind: "shard"; count: number }
  | { kind: "variantToken" };

export interface WheelSlice {
  id: string;
  label: string;
  /** Slice angle is proportional to weight, so the wheel shows the true odds. */
  weight: number;
  color: string;
  /** Image in public/assets. */
  icon: string;
  prize: WheelPrize;
}

/**
 * Weights are percentages and add up to 100: the wheel and the odds list both show these numbers.
 * Design (playtest round 2): every slice is a real win, the most common slices are instantly useful
 * (coins, double income, golden squeezes), and the three "big" slices (egg, variant, jackpot) are
 * guaranteed at least once every WHEEL_PITY spins, which the wheel states under the odds.
 */
export const WHEEL: readonly WheelSlice[] = [
  { id: "coins", label: "Coin pouch: 2 min of income", weight: 22, color: "#f2b542", icon: "ui_coins", prize: { kind: "coins", minutes: 2 } },
  { id: "boost", label: "Double income, 5 min", weight: 18, color: "#5fbf8f", icon: "ui_double", prize: { kind: "boost", minutes: 5 } },
  { id: "golden", label: "15 golden squeezes", weight: 15, color: "#ffd257", icon: "ui_squeeze", prize: { kind: "golden", taps: 15 } },
  { id: "shard", label: "2 pet shards", weight: 15, color: "#f28ba4", icon: "ui_shard", prize: { kind: "shard", count: 2 } },
  { id: "frenzy", label: "Squish Frenzy", weight: 10, color: "#f5893d", icon: "ui_flame", prize: { kind: "frenzy" } },
  { id: "egg", label: "Pet egg", weight: 9, color: "#58b4e8", icon: "ui_egg", prize: { kind: "egg", minRarity: "common" } },
  { id: "variant", label: "Cosmetic variant", weight: 6, color: "#a37bdc", icon: "ui_palette", prize: { kind: "variantToken" } },
  { id: "jackpot", label: "Jackpot: 15 min of income", weight: 5, color: "#e2475f", icon: "ui_crown", prize: { kind: "coins", minutes: 15 } },
];
/** Slices that count as a big prize for the pity guarantee. */
export const WHEEL_BIG: readonly string[] = ["egg", "variant", "jackpot"];
/** A big prize lands at least once in this many spins. */
export const WHEEL_PITY = 5;

export const SPIN = {
  meterBase: 400, // squeeze points for the first meter spin
  meterStep: 400, // each later spin needs this many more
  meterMax: 1200,
  /** The meter takes in at most this many points per second, so fast tapping doesn't fill it faster. */
  pointsPerSec: 2,
  burstPoints: 60, // points that can land at once after a pause
  perfectPoints: 6,
  stretchPoints: 3,
  /** Spins that can be banked. Older saves keep any extra they already had. */
  maxTokens: 3,
  /** Golden squeezes for an achievement, or instead of a milestone spin when the bank is full. */
  goldenBonus: 10,
  /** Every N squishies collected, and every N fully mastered, give a spin. */
  milestoneStep: 5,
  adCooldownSecs: 300,
  spinMs: 3000,
  shardsPerEgg: 4,
} as const;
