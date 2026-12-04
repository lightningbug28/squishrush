// Pure meta-progression logic: challenges, variants, dailies, achievements, pet unlocks, specs, lab.
import { PETS, SPIN, SQUISHIES, SQUISHY_BY_ID, TUNING, type PetId, type SquishyId, type WorldId } from "./data.ts";
import { chapterOf, worldOpen, grantPet, isMastered, masteryLevel, nextSquishy, objectiveProgress, petStage, starPoints } from "./economy.ts";
import { fmt } from "./format.ts";
import { hash, levelSpec, mulberry32, type LevelSpec } from "./levels.ts";
import {
  ACHIEVEMENTS, BASE_BACKDROPS, CHALLENGES, EXPANSION_UNLOCKS, WORLDS, WORLD_BY_ID, worldSquishies, type World, type WorldObjective, STAR_UP_BY_ID, VARIANTS, CHALLENGE_BY_ID, DAILY_COUNT, DAILY_TEMPLATES, EXPEDITION, LAB_BY_ID, LAB_MAX_ACTIVE, LAB_MODS,
  MASTERY_OBJECTIVES, MEDALS, PET_STAGES, RECIPES, SIGNATURE_CHALLENGE, SIGNATURE_SECS, SILVER_TRIES, SPEC_MAX, WEEKLY_TEMPLATES,
  specCost,
  type AchStat, type ChallengeId, type DailyKind, type LabModId, type LabUnlock, type MetricKey, type Recipe, type SpecId, type StarUpId,
  type VariantId, type WeeklyKind,
} from "./meta.ts";
import type { GameState } from "./state.ts";

// ---------- challenges ----------

/** 0 = none, 1 bronze, 2 silver, 3 gold. */
export function medalFor(id: ChallengeId, level: number, score: number): number {
  return levelSpec(id, level).medals.filter((t) => score >= t).length;
}

export const bestScore = (s: GameState, id: ChallengeId, level: number) => s.ch[id][level - 1] ?? 0;
export const bestMedal = (s: GameState, id: ChallengeId, level: number) => {
  const b = bestScore(s, id, level);
  return b > 0 ? medalFor(id, level, b) : 0;
};
export const tries = (s: GameState, id: ChallengeId, level: number) => stat(s, `tries:${id}:${level}`);

/** Gold on the previous level opens the next; so does Silver after a few tries, so nobody gets stuck. */
export function levelUnlocked(s: GameState, id: ChallengeId, level: number): boolean {
  if (level <= 1) return true;
  const m = bestMedal(s, id, level - 1);
  return m >= 3 || (m >= 2 && tries(s, id, level - 1) >= SILVER_TRIES);
}

/** Highest unlocked level (endless). */
export const topLevel = (s: GameState, id: ChallengeId) => {
  let l = 1;
  while (levelUnlocked(s, id, l + 1)) l++;
  return l;
};

/** Why a level is still closed, for the UI. */
export function unlockHint(s: GameState, id: ChallengeId, level: number): string {
  const m = bestMedal(s, id, level - 1);
  if (m >= 2) return `Gold on level ${level - 1}, or ${SILVER_TRIES - tries(s, id, level - 1)} more tries with Silver`;
  return `Gold on level ${level - 1} (or Silver and ${SILVER_TRIES} tries)`;
}

export function totalMedals(s: GameState): { medals: number; golds: number } {
  let medals = 0, golds = 0;
  for (const c of CHALLENGES) s.ch[c.id].forEach((_, i) => {
    const m = bestMedal(s, c.id, i + 1);
    medals += m;
    if (m === 3) golds++;
  });
  return { medals, golds };
}

/** Best medal in any level of a challenge. */
export const anyMedal = (s: GameState, id: ChallengeId) => s.ch[id].reduce((m, _, i) => Math.max(m, bestMedal(s, id, i + 1)), 0);

// ---------- signature challenges ----------

/** A short run built from a squishy's signature move (pure, seeded per squishy). */
export function signatureSpec(id: SquishyId): LevelSpec {
  const sig = SIGNATURE_CHALLENGE[id];
  return levelSpec(sig.base, 1, hash("sig", id), { ...sig.params, secsMult: SIGNATURE_SECS / CHALLENGE_BY_ID[sig.base].secs });
}

/** Owned squishies whose signature challenge hasn't been cleared yet. */
export const pendingSignatures = (s: GameState) => SQUISHIES.filter((q) => s.owned.includes(q.id) && !s.sigDone.includes(q.id)).map((q) => q.id);

/** Challenges unlock after a short warm-up (first challenge at ~3–4 minutes). */
export const challengesOpen = (s: GameState) => s.totalSqueezes >= 120 || s.owned.length > 1;

// ---------- variants ----------

export function variantUnlocked(s: GameState, id: SquishyId, v: VariantId): boolean {
  if (!s.owned.includes(id)) return false;
  if (s.variantGrants.includes(`${id}:${v}`)) return true;
  const mat = SQUISHY_BY_ID[id].material;
  switch (v) {
    case "original": return true;
    case "pastel": return masteryLevel(s.mastery[id]) >= 2;
    case "golden": return masteryLevel(s.mastery[id]) >= 5;
    case "rainbow": return isMastered(s, id);
    case "legendary": return false; // granted only (world completion or expedition tokens)
    case "glitter": {
      const c = CHALLENGES.find((x) => x.material === mat);
      return c ? anyMedal(s, c.id) >= 1 : totalMedals(s).golds >= 3;
    }
  }
}

export const unlockedVariantCount = (s: GameState) =>
  SQUISHIES.reduce((n, q) => n + (["pastel", "glitter", "golden", "rainbow", "legendary"] as VariantId[]).filter((v) => variantUnlocked(s, q.id, v)).length, 0);

// ---------- daily and weekly objectives ----------

/** Local calendar day number. Deterministic, no backend: everyone gets the same set on the same date. */
export const dayNumber = (now: number) => Math.floor((now - new Date(now).getTimezoneOffset() * 60_000) / 86_400_000);
export const weekNumber = (day: number) => Math.floor((day + 3) / 7); // weeks start Monday

/** Whether a daily objective can be done with what the player has unlocked. */
function dailyAvailable(s: GameState, kind: DailyKind): boolean {
  switch (kind) {
    case "events": return s.totalSqueezes > 200;
    case "medal": case "silver": case "challenges": case "differentChallenges": case "personalBest": case "signatureChallenge":
      return challengesOpen(s);
    case "labCombo": return labOpen(s);
    case "expedition": return expeditionsOpen(s);
    default: return true;
  }
}

/** Rolls today's objectives when the day changes. Missing days costs nothing. */
export function ensureDaily(s: GameState, now: number): boolean {
  const day = dayNumber(now);
  let changed = false;
  if (s.daily.day !== day) {
    const rand = mulberry32(day * 2654435761);
    const pool = DAILY_TEMPLATES.filter((t) => dailyAvailable(s, t.kind));
    const picked = new Set<number>();
    while (picked.size < DAILY_COUNT) picked.add(Math.floor(rand() * pool.length));
    s.daily = {
      day,
      items: [...picked].map((i) => {
        const t = pool[i];
        return { kind: t.kind, target: t.min + Math.floor(rand() * (t.max - t.min + 1)), prog: 0, done: false };
      }),
    };
    changed = true;
  }
  const week = weekNumber(day);
  if (s.weekly.week !== week) {
    const pool = WEEKLY_TEMPLATES.filter((w) => w.kind !== "expedition" || expeditionsOpen(s));
    const kind = pool[Math.floor(mulberry32(week * 40503)() * pool.length)].kind;
    s.weekly = { week, kind, prog: 0, claimed: false };
    changed = true;
  }
  return changed;
}

export const dailyText = (kind: DailyKind, n: number) => DAILY_TEMPLATES.find((t) => t.kind === kind)!.text(n);
export const weeklyGoal = (s: GameState) => WEEKLY_TEMPLATES.find((w) => w.kind === s.weekly.kind)!;

/**
 * Advances objectives of `kind`. With a `key`, each distinct key counts once (e.g. different challenges).
 * Returns indices of items completed by this call (weekly = -1).
 */
export function bumpDaily(s: GameState, kind: DailyKind | WeeklyKind, amount = 1, key?: string): number[] {
  const done: number[] = [];
  s.daily.items.forEach((it, i) => {
    if (it.kind !== kind || it.done) return;
    if (key !== undefined) {
      it.seen ??= [];
      if (it.seen.includes(key)) return;
      it.seen.push(key);
    }
    it.prog = Math.min(it.target, it.prog + amount);
    if (it.prog >= it.target) { it.done = true; done.push(i); }
  });
  const w = weeklyGoal(s);
  if (kind === w.kind && !s.weekly.claimed) {
    s.weekly.prog = Math.min(w.target, s.weekly.prog + amount);
    if (s.weekly.prog >= w.target) { s.weekly.claimed = true; done.push(-1); }
  }
  return done;
}

/** Sum of mastery levels over owned squishies (weekly "gain mastery levels"). */
export const masteryLevelSum = (s: GameState) => s.owned.reduce((n, id) => n + masteryLevel(s.mastery[id]), 0);

/**
 * Major collection and mastery milestones that give a spin: every 5th squishy collected, every 5th fully mastered.
 * The first check on a save only records where it stands, so old progress doesn't pay out at once.
 */
export function checkSpinMilestones(s: GameState): string[] {
  const out: string[] = [];
  const reached = { spinOwned: Math.floor(s.owned.length / SPIN.milestoneStep), spinMastered: Math.floor(s.owned.filter((id) => isMastered(s, id)).length / SPIN.milestoneStep) };
  for (const key of ["spinOwned", "spinMastered"] as const) {
    const before = s.stats[key];
    s.stats[key] = Math.max(before ?? 0, reached[key]);
    if (before === undefined || reached[key] <= before) continue;
    out.push(`${reached[key] * SPIN.milestoneStep} squishies ${key === "spinOwned" ? "collected" : "fully mastered"}`);
  }
  return out;
}

// ---------- counters, metrics, achievements ----------

export const stat = (s: GameState, key: string) => s.stats[key] ?? 0;
export const addStat = (s: GameState, key: string, n = 1) => { s.stats[key] = stat(s, key) + n; };
export const maxStat = (s: GameState, key: string, v: number) => { if (v > stat(s, key)) s.stats[key] = v; };

/** Records the first time a milestone happens, in seconds of play. */
export function metric(s: GameState, key: MetricKey): void {
  if (s.metrics[key] === undefined) s.metrics[key] = Math.round(s.playSecs);
}

function achValue(s: GameState, st: AchStat): number {
  switch (st) {
    case "squeezes": return s.totalSqueezes;
    case "perfects": return s.perfects;
    case "bestStreak": return stat(s, "bestStreak");
    case "owned": return s.owned.length;
    case "medals": return totalMedals(s).medals;
    case "golds": return totalMedals(s).golds;
    case "pets": return PETS.filter((p) => s.pets[p.id] > 0).length;
    case "adultPets": return PETS.filter((p) => petStage(s.petXp[p.id]) >= 2).length;
    case "expansions": return s.expansions;
    case "frenzies": return stat(s, "frenzies");
    case "labMods": return s.labOwned.length;
    case "rainbows": return SQUISHIES.filter((q) => variantUnlocked(s, q.id, "rainbow")).length;
    case "dailies": return stat(s, "dailies");
    case "events": return stat(s, "events");
    case "runCoins": return s.runEarned;
    case "mastered": return SQUISHIES.filter((q) => s.owned.includes(q.id) && isMastered(s, q.id)).length;
  }
}

export function achievementProgress(s: GameState) {
  return ACHIEVEMENTS.map((a) => ({ ...a, value: Math.min(achValue(s, a.stat), a.target), done: s.achievements.includes(a.id) }));
}

/** Marks newly reached achievements and returns them. */
export function checkAchievements(s: GameState): string[] {
  const fresh: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (!s.achievements.includes(a.id) && achValue(s, a.stat) >= a.target) {
      s.achievements.push(a.id);
      fresh.push(a.name);
    }
  }
  return fresh;
}

// ---------- deterministic pet unlocks ----------

function petConditionMet(s: GameState, pet: PetId): boolean {
  switch (pet) {
    case "pom": return stat(s, "challenges") >= 1;
    case "sprout": return Object.values(s.machines).some((n) => n >= 10);
    case "fizz": return anyMedal(s, "bubbleBurst") >= 3;
    case "glim": return stat(s, "dailies") >= 5;
    case "moth": return anyMedal(s, "perfectRush") >= 3;
    case "whale": return s.expansions >= 2;
  }
}

/** Grants pets whose unlock condition is newly met (only if not already owned). */
export function checkPetUnlocks(s: GameState): PetId[] {
  const out: PetId[] = [];
  for (const p of PETS) {
    if (s.pets[p.id] === 0 && !stat(s, `petGift_${p.id}`) && petConditionMet(s, p.id)) {
      s.stats[`petGift_${p.id}`] = 1;
      grantPet(s, p.id);
      out.push(p.id);
    }
  }
  return out;
}

export const petStageName = (xp: number) => PET_STAGES[petStage(xp)].name;

// ---------- Star specializations ----------

export function buySpec(s: GameState, id: SpecId): boolean {
  const lvl = s.spec[id];
  if (lvl >= SPEC_MAX || starPoints(s) < specCost(lvl)) return false;
  s.starsSpent += specCost(lvl);
  s.spec[id] = lvl + 1;
  return true;
}

/** Stars spent on a spec's current level. */
const specStars = (level: number) => { let t = 0; for (let l = 0; l < level; l++) t += specCost(l); return t; };

/** Free respec: refund every specialization star so players can try a different build each run.
 * Star upgrades are permanent and stay. */
export function resetSpecs(s: GameState): void {
  for (const k of Object.keys(s.spec) as SpecId[]) { s.starsSpent -= specStars(s.spec[k]); s.spec[k] = 0; }
  s.starsSpent = Math.max(0, s.starsSpent);
}

// ---------- Star upgrades and expansion unlocks (Sprint 3.2) ----------

export const labMaxActive = (s: GameState) => LAB_MAX_ACTIVE + s.starUps.labSlot;

export const starUpOpen = (s: GameState, id: StarUpId) => s.expansions >= STAR_UP_BY_ID[id].expansions;

/** Buys one level. The Starting kit pays out at once too, so a mid-run purchase isn't wasted. */
export function buyStarUp(s: GameState, id: StarUpId): boolean {
  const u = STAR_UP_BY_ID[id];
  const lvl = s.starUps[id];
  if (lvl >= u.max || !starUpOpen(s, id) || starPoints(s) < u.cost(lvl)) return false;
  s.starsSpent += u.cost(lvl);
  s.starUps[id] = lvl + 1;
  if (id === "kit") { s.machines.tiny += 10; s.machines.hand += 5; }
  return true;
}

/** The next expansion unlock still ahead, or null. */
export const nextExpansionUnlock = (s: GameState) => EXPANSION_UNLOCKS.find((u) => u.at > s.expansions) ?? null;

// ---------- collection tokens (wheel slices and first medals) ----------

/** Unlocks a random Lab mod the player doesn't own yet (any chapter's basic mods). */
export function grantLabToken(s: GameState, rand: () => number): LabModId | null {
  const pool = (Object.keys(LAB_BY_ID) as LabModId[]).filter((id) => !s.labOwned.includes(id) && !LAB_BY_ID[id].unlock && LAB_BY_ID[id].chapter <= 1);
  if (pool.length === 0) return null;
  const id = pool[Math.floor(rand() * pool.length)];
  s.labOwned.push(id);
  return id;
}

/** Unlocks a random locked Pastel/Glitter/Golden variant on an owned squishy. */
export function grantVariantToken(s: GameState, rand: () => number): { id: SquishyId; v: VariantId } | null {
  const pool: { id: SquishyId; v: VariantId }[] = [];
  for (const id of s.owned) for (const v of ["pastel", "glitter", "golden"] as VariantId[]) if (!variantUnlocked(s, id, v)) pool.push({ id, v });
  if (pool.length === 0) return null;
  const pick = pool[Math.floor(rand() * pool.length)];
  s.variantGrants.push(`${pick.id}:${pick.v}`);
  return pick;
}

// ---------- Squishy Lab ----------

export function buyLabMod(s: GameState, id: LabModId): boolean {
  const m = LAB_BY_ID[id];
  if (s.labOwned.includes(id) || m.unlock || chapterOf(s) < m.chapter || s.coins < m.cost) return false;
  s.coins -= m.cost;
  s.labOwned.push(id);
  return true;
}

/** Toggles a mod; returns a reason string when it can't be enabled. */
export function toggleLabMod(s: GameState, id: LabModId): string | null {
  if (s.labActive.includes(id)) {
    s.labActive = s.labActive.filter((m) => m !== id);
    return null;
  }
  if (!s.labOwned.includes(id)) return "Unlock it first";
  const clash = LAB_BY_ID[id].conflicts?.find((c) => s.labActive.includes(c));
  if (clash) return `Doesn't mix with ${LAB_BY_ID[clash].name}`;
  if (s.labActive.length >= labMaxActive(s)) return `Up to ${labMaxActive(s)} mods at once`;
  s.labActive.push(id);
  return null;
}

export const labOpen = (s: GameState) => chapterOf(s) >= 1 || s.labOwned.length > 0;
export const expeditionsOpen = (s: GameState) => s.expansions >= EXPEDITION.expansions;

function labUnlockMet(s: GameState, u: LabUnlock): boolean {
  switch (u) {
    case "mastery": return s.owned.some((id) => masteryLevel(s.mastery[id]) >= 1);
    case "stretchMedal": return anyMedal(s, "stretchMaster") >= 1;
    case "bubbleMedal": return anyMedal(s, "bubbleBurst") >= 1;
    case "riseMedal": return anyMedal(s, "perfectRise") >= 1;
    case "own6": return s.owned.length >= 6;
    case "golds5": return totalMedals(s).golds >= 5;
    case "world": return false; // handled per mod by its world (checkLabUnlocks)
  }
}

/** Grants Lab mods whose play condition is newly met. */
export function checkLabUnlocks(s: GameState): LabModId[] {
  const out: LabModId[] = [];
  for (const m of LAB_MODS) {
    const met = m.unlock === "world"
      ? WORLDS.some((w) => w.modifier === m.id && worldOpen(s, w.id))
      : m.unlock && labUnlockMet(s, m.unlock);
    if (m.unlock && !s.labOwned.includes(m.id) && met) {
      s.labOwned.push(m.id);
      out.push(m.id);
    }
  }
  return out;
}

/** The recipe matching the active mods exactly (any order), if any. */
export function activeRecipe(s: GameState): Recipe | null {
  // With the Extra Lab slot a 4th mod may ride along; the recipe still needs all three of its own.
  if (s.labActive.length < 3) return null;
  return RECIPES.find((r) => r.mods.every((m) => s.labActive.includes(m))) ?? null;
}

/** Records a newly discovered recipe. */
export function discoverRecipe(s: GameState): Recipe | null {
  const r = activeRecipe(s);
  if (!r || s.recipesFound.includes(r.id)) return null;
  s.recipesFound.push(r.id);
  return r;
}

/** Records a 3-mod combination tried for the first time (daily "new Lab combination"). */
export function noteLabCombo(s: GameState): boolean {
  if (s.labActive.length < 2) return false;
  const key = `combo:${[...s.labActive].sort().join("+")}`;
  if (s.stats[key]) return false;
  s.stats[key] = 1;
  return true;
}

// ---------- purposeful return ----------

export type ReturnAction =
  | { kind: "challenge"; id: ChallengeId; level: number }
  | { kind: "signature"; id: SquishyId }
  | { kind: "collection" }
  | { kind: "squishy"; id: SquishyId };

export interface ReturnGoal { text: string; button: string; action: ReturnAction }

/** One unfinished goal for the welcome-back screen, in a fixed priority order (pure). */
export function pickReturnGoal(s: GameState): ReturnGoal | null {
  // 1. Near medal: the best score is within 15% of the next medal.
  let near: { id: ChallengeId; level: number; gap: number; medal: number } | null = null;
  for (const c of CHALLENGES) s.ch[c.id].forEach((best, i) => {
    if (!best) return;
    const targets = levelSpec(c.id, i + 1).medals;
    const m = targets.filter((t) => best >= t).length;
    if (m >= 3) return;
    const gap = (targets[m] - best) / targets[m];
    if (gap <= 0.15 && (!near || gap < near.gap)) near = { id: c.id, level: i + 1, gap, medal: m };
  });
  if (near) {
    const n = near as { id: ChallengeId; level: number; gap: number; medal: number };
    const name = CHALLENGE_BY_ID[n.id].name;
    return {
      text: `You were ${Math.max(1, Math.round(n.gap * 100))}% from ${MEDALS[n.medal]} in ${name} level ${n.level}.`,
      button: `Play ${name} L${n.level}`, action: { kind: "challenge", id: n.id, level: n.level },
    };
  }
  // 2. Unfinished signature challenge (only once challenges are open).
  const sig = challengesOpen(s) ? pendingSignatures(s).filter((id) => id !== "bunny").at(-1) : undefined;
  if (sig) {
    return {
      text: `${SQUISHY_BY_ID[sig].name}'s signature challenge is waiting: clear it for the Pastel look.`,
      button: `Play ${SIGNATURE_CHALLENGE[sig].name}`, action: { kind: "signature", id: sig },
    };
  }
  // 3. Collection item one step away.
  const next = nextSquishy(s);
  if (next && s.coins >= next.cost * 0.6) {
    const text = s.coins >= next.cost
      ? `You can unlock ${next.name} right now!`
      : `${next.name} is almost yours: ${Math.floor((s.coins / next.cost) * 100)}% of the way there.`;
    return { text, button: "Open the collection", action: { kind: "collection" } };
  }
  // 4. Favourite toy's mastery.
  const fav = [...s.owned].sort((a, b) => s.sq[b].squeezes - s.sq[a].squeezes)[0];
  if (fav && !isMastered(s, fav) && s.sq[fav].squeezes > 0) {
    const obj = MASTERY_OBJECTIVES[fav][0];
    return { text: `Master your favourite, ${SQUISHY_BY_ID[fav].name}: ${obj.text.toLowerCase()}.`, button: `Squeeze ${SQUISHY_BY_ID[fav].name}`, action: { kind: "squishy", id: fav } };
  }
  // 5. A new challenge level.
  if (challengesOpen(s)) {
    for (const c of CHALLENGES) {
      const top = topLevel(s, c.id);
      if (top > 1 && bestScore(s, c.id, top) === 0) {
        return { text: `${c.name} level ${top} is open and unplayed.`, button: `Play ${c.name} L${top}`, action: { kind: "challenge", id: c.id, level: top } };
      }
    }
  }
  return null;
}

// ---------- Squish Mastery Book (derived entirely from state) ----------

export interface BookSection { id: string; name: string; done: number; total: number; detail: string }
/** Challenge levels per challenge that count toward the book's medal section. */
export const BOOK_LEVELS = 10;
const BOOK_EXP_MILESTONES = [1, 5, 10, 25] as const;
const BOOK_EXP_SCORES = [2400, 3000] as const;

export function masteryBook(s: GameState): { sections: BookSection[]; pct: number } {
  const n = SQUISHIES.length;
  const golds = CHALLENGES.reduce((t, c) => {
    let g = 0;
    for (let l = 1; l <= BOOK_LEVELS; l++) if (bestMedal(s, c.id, l) >= 3) g++;
    return t + g;
  }, 0);
  const petsOwned = PETS.filter((p) => s.pets[p.id] > 0);
  const growth = petsOwned.reduce((t, p) => t + 1 + petStage(s.petXp[p.id]), 0);
  const mastered = s.owned.filter((id) => isMastered(s, id)).length;
  const expDone = BOOK_EXP_MILESTONES.filter((m) => s.exp.done >= m).length + BOOK_EXP_SCORES.filter((m) => s.exp.best >= m).length;
  const sections: BookSection[] = [
    { id: "squishies", name: "Squishies", done: s.owned.length, total: n, detail: `${s.owned.length} of ${n} collected` },
    { id: "variants", name: "Variants", done: unlockedVariantCount(s), total: n * 5, detail: "Pastel, Glitter, Golden, Rainbow and Legendary for each squishy" },
    { id: "medals", name: "Gold medals", done: golds, total: CHALLENGES.length * BOOK_LEVELS,
      detail: `Levels 1–${BOOK_LEVELS} of each challenge · highest: ${CHALLENGES.map((c) => `${c.name} L${topLevel(s, c.id)}`).join(", ")}` },
    { id: "signatures", name: "Signature challenges", done: s.sigDone.length, total: n, detail: "Clear each squishy's signature run" },
    { id: "recipes", name: "Lab recipes", done: s.recipesFound.length, total: RECIPES.length, detail: "Three-mod combinations in the Squishy Lab" },
    { id: "pets", name: "Pets and growth", done: growth, total: PETS.length * PET_STAGES.length, detail: `${petsOwned.length} of ${PETS.length} pets · each grows Baby → Teen → Adult` },
    { id: "worlds", name: "Worlds completed", done: s.worldsDone.length, total: WORLDS.length,
      detail: `${WORLDS.filter((w) => worldOpen(s, w.id)).length} of ${WORLDS.length} open · now: ${currentWorld(s).name}` },
    { id: "expeditions", name: "Expedition records", done: expDone, total: BOOK_EXP_MILESTONES.length + BOOK_EXP_SCORES.length,
      detail: `${s.exp.done} finished (1, 5, 10, 25) · best ${s.exp.best} pts (2,400, 3,000)` },
    { id: "mastery", name: "Fully mastered", done: mastered, total: n, detail: "Every mastery objective on a squishy" },
  ];
  const pct = Math.floor((100 * sections.reduce((t, x) => t + Math.min(1, x.done / x.total), 0)) / sections.length);
  return { sections, pct };
}

/** The closest unfinished book item, with the work left (pure). Ranked by how far along it already is. */
export function nextBookReward(s: GameState): { text: string; frac: number } | null {
  const cands: { text: string; frac: number }[] = [];
  const add = (frac: number, text: string) => { if (frac < 1) cands.push({ frac: Math.max(0, frac), text }); };
  // Squishies: the next purchase.
  const next = nextSquishy(s);
  if (next) add(s.coins / next.cost, `${next.name} (${Math.max(0, Math.ceil(next.cost - s.coins)).toLocaleString("en-US")} more coins)`);
  for (const id of s.owned) {
    const q = SQUISHY_BY_ID[id];
    const sq = s.mastery[id];
    const lvl = masteryLevel(sq);
    // Mastery-level variants.
    for (const [v, need] of [["pastel", 2], ["golden", 5]] as const) {
      if (variantUnlocked(s, id, v) || lvl >= need) continue;
      const target = TUNING.masteryThresholds[need - 1];
      add(sq / target, `${VARIANTS.find((x) => x.id === v)!.name} ${q.name} (${target - sq} more squeezes)`);
    }
    // Glitter: any medal in the material's challenge.
    const c = CHALLENGES.find((x) => x.material === q.material);
    if (c && !variantUnlocked(s, id, "glitter")) {
      const best = bestScore(s, c.id, 1);
      add(best / levelSpec(c.id, 1).medals[0], `Glitter ${q.name} (a ${c.name} medal)`);
    }
    // Rainbow: every mastery objective.
    if (!variantUnlocked(s, id, "rainbow")) {
      const objs = objectiveProgress(s, id);
      const left = objs.filter((o) => !o.done).length;
      add(objs.reduce((t, o) => t + o.prog / o.target, 0) / objs.length, `Rainbow ${q.name} (${left} mastery objective${left === 1 ? "" : "s"} left)`);
    }
  }
  // Gold on the open top level of each challenge (within the book's range).
  if (challengesOpen(s)) for (const c of CHALLENGES) {
    const top = topLevel(s, c.id);
    if (top > BOOK_LEVELS) continue;
    const gold = levelSpec(c.id, top).medals[2];
    add(bestScore(s, c.id, top) / gold, `${c.name} level ${top} Gold (${fmt(gold)} points)`);
  }
  // Pet growth.
  for (const p of PETS) {
    if (!(s.pets[p.id] > 0)) continue;
    const st = petStage(s.petXp[p.id]);
    if (st + 1 >= PET_STAGES.length) continue;
    const need = PET_STAGES[st + 1].xp;
    add(s.petXp[p.id] / need, `${p.name} grows to ${PET_STAGES[st + 1].name} (${need - s.petXp[p.id]} more XP)`);
  }
  if (!cands.length) return null;
  const best = cands.reduce((a, b) => (b.frac > a.frac ? b : a));
  return { text: `Next reward: ${best.text}`, frac: best.frac };
}

// ---------- Squish Worlds and legendary variants (Sprints 3.1 and 3.4) ----------

/** The newest open world. */
export const currentWorld = (s: GameState): World => [...WORLDS].reverse().find((w) => worldOpen(s, w.id))!;

export interface WorldObjectiveProgress { text: string; prog: number; target: number; done: boolean }

function objectiveState(s: GameState, w: World, o: WorldObjective): WorldObjectiveProgress {
  const mk = (text: string, prog: number, target: number) => ({ text, prog: Math.min(prog, target), target, done: prog >= target });
  const ids = worldSquishies(w.id);
  switch (o.kind) {
    case "ownWorld": return mk(`Own every ${w.name} squishy`, ids.filter((id) => s.owned.includes(id)).length, ids.length);
    case "worldSigs": return mk(`Clear every ${w.name} signature run`, ids.filter((id) => s.sigDone.includes(id)).length, ids.length);
    case "gold": {
      const c = CHALLENGE_BY_ID[o.ch];
      const gold = levelSpec(o.ch, o.level).medals[2];
      const best = bestMedal(s, o.ch, o.level) >= 3 ? gold : bestScore(s, o.ch, o.level);
      return mk(`Gold in ${c.name} level ${o.level}`, best, gold);
    }
    case "golds": return mk(`Earn ${o.n} Gold medals`, totalMedals(s).golds, o.n);
    case "recipes": return mk(`Discover ${o.n} Lab recipes`, s.recipesFound.length, o.n);
    case "expeditions": return mk(`Finish ${o.n} Squish Expeditions`, s.exp.done, o.n);
    case "expBest": return mk(`Score ${o.n.toLocaleString("en-US")} points in one expedition`, s.exp.best, o.n);
    case "adultPets": return mk(o.n === 1 ? "Raise a pet to Adult" : `Raise ${o.n} pets to Adult`, achValue(s, "adultPets"), o.n);
    case "mastered": return mk(`Fully master ${o.n} squishies`, achValue(s, "mastered"), o.n);
    case "frenzies": return mk(`Reach Squish Frenzy ${o.n} times`, achValue(s, "frenzies"), o.n);
  }
}

export const worldObjectives = (s: GameState, w: World) => w.objectives.map((o) => objectiveState(s, w, o));
export const worldComplete = (s: GameState, w: World) => worldOpen(s, w.id) && worldObjectives(s, w).every((o) => o.done);

/** Grants a Legendary look to one squishy from `ids` the player owns and lacks it on. */
export function grantLegendary(s: GameState, ids: readonly SquishyId[], rand: () => number): SquishyId | null {
  const pool = ids.filter((id) => s.owned.includes(id) && !s.variantGrants.includes(`${id}:legendary`));
  if (!pool.length) return null;
  const id = pool[Math.floor(rand() * pool.length)];
  s.variantGrants.push(`${id}:legendary`);
  return id;
}

export interface WorldReward { world: World; legendary: SquishyId | null }

/** Completes worlds whose objectives are all done: a Legendary look and the world's backdrop (the caller adds a spin). */
export function checkWorlds(s: GameState, rand: () => number): WorldReward[] {
  const out: WorldReward[] = [];
  for (const w of WORLDS) {
    if (s.worldsDone.includes(w.id) || !worldComplete(s, w)) continue;
    s.worldsDone.push(w.id);
    out.push({ world: w, legendary: grantLegendary(s, worldSquishies(w.id), rand) });
  }
  return out;
}

/** ASMR backdrops available: the 4 base ones plus each completed world's. */
export const openBackdrops = (s: GameState) =>
  [...Array.from({ length: BASE_BACKDROPS }, (_, i) => i), ...WORLDS.filter((w) => s.worldsDone.includes(w.id)).map((w) => w.backdrop)];

/** Expedition tokens: Legendary looks once the 5th expansion is done, otherwise a regular variant. */
export function grantExpeditionVariant(s: GameState, rand: () => number): { id: SquishyId; v: VariantId } | null {
  if (s.expansions >= 5) {
    const id = grantLegendary(s, s.owned, rand);
    if (id) return { id, v: "legendary" };
  }
  return grantVariantToken(s, rand);
}

export const worldOf = (id: SquishyId) => WORLD_BY_ID[SQUISHY_BY_ID[id].world];
export type { WorldId };
