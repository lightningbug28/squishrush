// Squish Expeditions: a short roguelite run of 3 seeded challenge stages with a perk pick between them.
// Run state (seed, stage, perks, score) is kept apart from profile state (done, best, tokens): the run is
// rebuilt from its seed after a crash and discarded on quit. Scoring is normalised against each stage's
// Gold target, so wealth never changes the result.
import { SQUISHY_BY_ID, type PetId, type SquishyId } from "./data.ts";
import { hash, levelSpec, mulberry32, type LevelSpec } from "./levels.ts";
import { EXPEDITION, PERKS, type ChallengeId, type PerkId } from "./meta.ts";
import { grantExpeditionVariant } from "./progress.ts";
import type { ExpeditionRun, GameState } from "./state.ts";

/** Points for a stage: 1,000 at the Gold target, capped at 2,000. */
export const stagePoints = (score: number, spec: LevelSpec) => Math.min(2000, Math.round((1000 * score) / spec.medals[2]));

export function newExpedition(squishy: SquishyId, pet: PetId | null, seed: number): ExpeditionRun {
  return { seed: seed >>> 0, squishy, pet, stage: 0, perks: [], offers: [], score: 0, stagePoints: [] };
}

/** The run's base level depends only on its seed (levels 3–6), then +2 per stage. */
export const baseLevel = (seed: number) => 3 + (hash("expBase", seed) % 4);

/** The challenge and spec for stage `i` (pure). Perfect Rise needs foam, so it only appears for foam squishies. */
export function stageFor(run: ExpeditionRun, i: number): { id: ChallengeId; level: number; spec: LevelSpec } {
  const foam = SQUISHY_BY_ID[run.squishy].material === "foam";
  const pool: ChallengeId[] = ["bubbleBurst", "stretchMaster", "sprint", "perfectRush", ...(foam ? (["perfectRise"] as const) : [])];
  const pick = (k: number) => pool[Math.floor(mulberry32(hash("expStage", run.seed, k))() * pool.length)];
  // No challenge twice in a row: walk the stages in order so each sees the adjusted previous one.
  let id = pick(0);
  for (let k = 1; k <= i; k++) {
    const prev = id;
    id = pick(k);
    if (id === prev) id = pool[(pool.indexOf(id) + 1) % pool.length];
  }
  const level = baseLevel(run.seed) + 2 * i;
  return { id, level, spec: levelSpec(id, level, hash("exp", run.seed, i)) };
}

/** Three perks offered after a stage, none already taken (pure). */
export function perkOffers(run: ExpeditionRun): PerkId[] {
  const rand = mulberry32(hash("perks", run.seed, run.stage));
  const left = PERKS.map((p) => p.id).filter((p) => !run.perks.includes(p));
  const out: PerkId[] = [];
  while (out.length < 3 && left.length) out.push(left.splice(Math.floor(rand() * left.length), 1)[0]);
  return out;
}

/** Records a finished stage. Offers perks unless it was the last stage. */
export function finishStage(run: ExpeditionRun, score: number, spec: LevelSpec): number {
  const pts = stagePoints(score, spec);
  run.stagePoints.push(pts);
  run.score += pts;
  run.stage += 1;
  run.offers = run.stage < EXPEDITION.stages ? perkOffers(run) : [];
  return pts;
}

export function pickPerk(run: ExpeditionRun, perk: PerkId): boolean {
  if (!run.offers.includes(perk)) return false;
  run.perks.push(perk);
  run.offers = [];
  return true;
}

export const expeditionFinished = (run: ExpeditionRun) => run.stage >= EXPEDITION.stages;

export interface ExpeditionReward { shards: number; token: boolean; variant: { id: SquishyId; v: string } | null; best: boolean }

/** Moves a finished run into the profile and clears it. Fixed rewards, never income-scaled. */
export function completeExpedition(s: GameState, rand: () => number): ExpeditionReward | null {
  const run = s.exp.run;
  if (!run || !expeditionFinished(run)) return null;
  const best = run.score > s.exp.best;
  s.exp.done += 1;
  s.exp.best = Math.max(s.exp.best, run.score);
  s.exp.tokens += 1;
  s.exp.run = null;
  let variant: ExpeditionReward["variant"] = null;
  if (s.exp.tokens >= EXPEDITION.tokensPerVariant) {
    s.exp.tokens -= EXPEDITION.tokensPerVariant;
    variant = grantExpeditionVariant(s, rand);
  }
  return { shards: run.score >= 2400 ? 2 : 1, token: true, variant, best };
}
