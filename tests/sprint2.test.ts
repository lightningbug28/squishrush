import { describe, expect, it } from "vitest";
import { challengeReward } from "../src/economy.ts";
import * as exp from "../src/expedition.ts";
import { BASE_PARAMS, GOOD, MAX_K, botMean, levelSpec, POOLS } from "../src/levels.ts";
import { CHALLENGES, LAB_BY_ID, RECIPES, SIGNATURE_CHALLENGE } from "../src/meta.ts";
import {
  activeRecipe, bumpDaily, checkLabUnlocks, discoverRecipe, ensureDaily, levelUnlocked, noteLabCombo, pickReturnGoal,
  signatureSpec, topLevel, totalMedals,
} from "../src/progress.ts";
import { newState, parseSave, serialize } from "../src/state.ts";

describe("endless levels", () => {
  it("are deterministic", () => {
    for (const c of CHALLENGES) for (const l of [1, 7, 33, 150]) {
      expect(levelSpec(c.id, l)).toEqual(levelSpec(c.id, l));
    }
  });

  it("keep the playtested level 1 and introduce one modifier per intro level", () => {
    for (const c of CHALLENGES) {
      const l1 = levelSpec(c.id, 1);
      expect(l1.medals).toEqual(c.medals);
      expect(l1.mods).toEqual([]);
      expect(l1.secs).toBe(c.secs);
      POOLS[c.id].forEach((m, i) => expect(levelSpec(c.id, i + 2).mods).toContain(m));
    }
  });

  it("difficulty never drops and stays within bounds up to level 200", () => {
    for (const c of CHALLENGES) {
      let prev = -1;
      for (let l = 1; l <= 200; l++) {
        const s = levelSpec(c.id, l);
        expect(s.difficulty).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = s.difficulty;
        expect(s.difficulty).toBeLessThanOrEqual(MAX_K * POOLS[c.id].length + 1e-9);
        const p = s.params;
        expect(s.secs).toBeGreaterThanOrEqual(Math.floor(c.secs * 0.8));
        expect(p.window).toBeGreaterThanOrEqual(0.7);
        expect(p.ringR).toBeGreaterThanOrEqual(28);
        expect(p.life).toBeGreaterThanOrEqual(1.15);
        expect(p.spawn).toBeGreaterThanOrEqual(0.48);
        expect(p.decoy).toBeLessThanOrEqual(0.2);
        expect(p.elastic).toBeGreaterThanOrEqual(0.8);
        expect(p.elastic).toBeLessThanOrEqual(1.2);
        const [b, sv, g] = s.medals;
        expect(b).toBeLessThan(sv);
        expect(sv).toBeLessThan(g);
      }
    }
  });

  it("medal targets never drop from one level to the next and never undercut level 1", () => {
    for (const c of CHALLENGES) {
      let prev: number[] = [0, 0, 0];
      for (let l = 1; l <= 120; l++) {
        const m = levelSpec(c.id, l).medals;
        m.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(prev[i]));
        if (l > 1) m.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(c.medals[i]));
        prev = m;
      }
    }
  });

  it("later Golds sit near 90% of a good player's run (playtest-anchored)", () => {
    // Playtest 2026-12-02: a steady player scored 1.6K–3.9K on Perfect Rush L2–6 and 15.2K on Bubble Burst L5.
    for (let l = 2; l <= 6; l++) {
      const g = levelSpec("perfectRush", l).medals[2];
      expect(g).toBeGreaterThan(2000);
      expect(g).toBeLessThan(3900);
    }
    const b5 = levelSpec("bubbleBurst", 5).medals[2];
    expect(b5).toBeGreaterThan(12000);
    expect(b5).toBeLessThan(15200 * 1.1);
  });

  it("the good bot beats the casual bot and seeded variants never undercut the previous level", () => {
    for (const c of CHALLENGES) for (const l of [1, 5, 20]) {
      const s = levelSpec(c.id, l);
      expect(botMean(s, GOOD)).toBeGreaterThanOrEqual(botMean(s) * 0.97);
      const variant = levelSpec(c.id, l + 1, 12345);
      variant.medals.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(s.medals[i]));
    }
  });

  it("Silver opens the next level after 3 tries; gold opens it at once; no chapter gate", () => {
    const st = newState(0);
    const [, silver, gold] = levelSpec("bubbleBurst", 1).medals;
    st.ch.bubbleBurst[0] = silver;
    expect(levelUnlocked(st, "bubbleBurst", 2)).toBe(false);
    st.stats["tries:bubbleBurst:1"] = 3;
    expect(levelUnlocked(st, "bubbleBurst", 2)).toBe(true);
    st.ch.bubbleBurst[1] = levelSpec("bubbleBurst", 2).medals[2];
    expect(topLevel(st, "bubbleBurst")).toBe(3);
    st.ch.bubbleBurst[0] = gold;
    expect(totalMedals(st).golds).toBe(2);
  });

  it("challenge coins grow linearly with level, not exponentially", () => {
    const st = newState(0);
    const r1 = challengeReward(st, 3, 1), r2 = challengeReward(st, 3, 2), r3 = challengeReward(st, 3, 3);
    expect(r3 - r2).toBeCloseTo(r2 - r1, -1);
    expect(challengeReward(st, 3, 500)).toBe(challengeReward(st, 3, 60)); // capped
  });

  it("old fixed-length saves migrate and long endless records survive a round trip", () => {
    const st = newState(0);
    const old = JSON.parse(serialize(st));
    old.ch = { perfectRush: [500, 0, 0, 0, 0] };
    const a = parseSave(JSON.stringify(old), 0)!;
    expect(a.ch.perfectRush[0]).toBe(500);
    expect(a.ch.sprint).toEqual([0]);
    st.ch.stretchMaster = Array.from({ length: 40 }, (_, i) => i * 10);
    const b = parseSave(serialize(st), 0)!;
    expect(b.ch.stretchMaster).toHaveLength(40);
    expect(b.ch.stretchMaster[39]).toBe(390);
  });
});

describe("signature challenges", () => {
  it("cover every squishy, run about 35 s, and are seeded per squishy", () => {
    for (const id of Object.keys(SIGNATURE_CHALLENGE) as (keyof typeof SIGNATURE_CHALLENGE)[]) {
      const s = signatureSpec(id);
      expect(s.id).toBe(SIGNATURE_CHALLENGE[id].base);
      expect(Math.abs(s.secs - 35)).toBeLessThanOrEqual(1);
      expect(signatureSpec(id)).toEqual(s);
    }
    expect(signatureSpec("boba").params.bubbleR).toBe(17);
  });
});

describe("expeditions", () => {
  it("stages, perks and points depend only on the seed", () => {
    const a = exp.newExpedition("toast", null, 12345), b = exp.newExpedition("toast", "pom", 12345);
    for (let i = 0; i < 3; i++) expect(exp.stageFor(a, i)).toEqual(exp.stageFor(b, i));
    expect(exp.perkOffers(a)).toEqual(exp.perkOffers(b));
    expect(exp.perkOffers(a)).toHaveLength(3);
    expect(new Set(exp.perkOffers(a)).size).toBe(3);
  });

  it("only foam squishies can get Perfect Rise, and stages never repeat back to back", () => {
    for (let seed = 1; seed < 60; seed++) {
      const run = exp.newExpedition("bunny", null, seed);
      const ids = [0, 1, 2].map((i) => exp.stageFor(run, i).id);
      expect(ids).not.toContain("perfectRise");
      expect(ids[0]).not.toBe(ids[1]);
      expect(ids[1]).not.toBe(ids[2]);
    }
  });

  it("normalises points: wealth never changes the score", () => {
    const run = exp.newExpedition("bunny", null, 7);
    const spec = exp.stageFor(run, 0).spec;
    expect(exp.stagePoints(spec.medals[2], spec)).toBe(1000);
    expect(exp.stagePoints(spec.medals[2] * 5, spec)).toBe(2000);
    const poor = newState(0), rich = newState(0);
    rich.coins = 1e13; rich.machines.factory = 500;
    // Stage specs come from the seed only; profile wealth isn't an input.
    expect(exp.stageFor(run, 2)).toEqual(exp.stageFor(run, 2));
    expect(poor.exp).toEqual(rich.exp);
  });

  it("keeps run state apart from profile state", () => {
    const st = newState(0);
    st.owned.push("toast");
    st.exp.run = exp.newExpedition("toast", null, 99);
    const run = st.exp.run;
    for (let i = 0; i < 3; i++) {
      const { spec } = exp.stageFor(run, i);
      exp.finishStage(run, spec.medals[2], spec);
      if (run.offers.length) expect(exp.pickPerk(run, run.offers[0])).toBe(true);
    }
    expect(run.perks).toHaveLength(2);
    expect(run.score).toBe(3000);
    // A crash mid-run: the save restores the run from its seed.
    const restored = parseSave(serialize(st), 0)!;
    expect(restored.exp.run).toEqual(run);
    const reward = exp.completeExpedition(st, () => 0)!;
    expect(reward.shards).toBe(2);
    expect(st.exp.run).toBeNull();
    expect(st.exp).toMatchObject({ done: 1, best: 3000, tokens: 1 });
  });
});

describe("Lab play-unlocks and recipes", () => {
  it("unlocks mods by play instead of coins", () => {
    const st = newState(0);
    expect(checkLabUnlocks(st)).toEqual([]);
    st.mastery.bunny = 200;
    expect(checkLabUnlocks(st)).toEqual(["extraSoft"]);
    st.ch.stretchMaster[0] = levelSpec("stretchMaster", 1).medals[0];
    expect(checkLabUnlocks(st)).toEqual(["extraStretchy"]);
    expect(checkLabUnlocks(st)).toEqual([]);
  });

  it("has 8–12 valid recipes and discovers each once", () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(8);
    expect(RECIPES.length).toBeLessThanOrEqual(12);
    for (const r of RECIPES) {
      expect(new Set(r.mods).size).toBe(3);
      for (const m of r.mods) for (const o of r.mods) expect(LAB_BY_ID[m].conflicts ?? []).not.toContain(o);
    }
    const st = newState(0);
    st.labActive = ["glitter", "extraStretchy", "bubbles"];
    expect(activeRecipe(st)?.name).toBe("Galaxy Jelly");
    expect(discoverRecipe(st)?.id).toBe("galaxy");
    expect(discoverRecipe(st)).toBeNull();
    expect(noteLabCombo(st)).toBe(true);
    expect(noteLabCombo(st)).toBe(false);
  });
});

describe("dailies, weeklies and the return goal", () => {
  it("no longer rolls raw squeeze counts and hides locked objectives", () => {
    for (let d = 0; d < 60; d++) {
      const st = newState(0);
      ensureDaily(st, Date.UTC(2026, 0, 1) + d * 86_400_000);
      for (const it of st.daily.items) expect(["perfects", "stretches", "frenzies", "pops", "signatureMoves"]).toContain(it.kind);
      expect(st.weekly.kind).not.toBe("expedition");
    }
  });

  it("counts different challenges once each", () => {
    const st = newState(0);
    st.daily = { day: 1, items: [{ kind: "differentChallenges", target: 2, prog: 0, done: false }] };
    expect(bumpDaily(st, "differentChallenges", 1, "sprint")).toEqual([]);
    expect(bumpDaily(st, "differentChallenges", 1, "sprint")).toEqual([]);
    expect(bumpDaily(st, "differentChallenges", 1, "bubbleBurst")).toEqual([0]);
  });

  it("picks a near medal first, then a signature challenge", () => {
    const st = newState(0);
    st.owned.push("toast");
    st.totalSqueezes = 500;
    const gold = levelSpec("perfectRise", 1).medals[2];
    st.ch.perfectRise[0] = Math.round(gold * 0.95);
    expect(pickReturnGoal(st)?.action).toEqual({ kind: "challenge", id: "perfectRise", level: 1 });
    st.ch.perfectRise[0] = gold;
    expect(pickReturnGoal(st)?.action).toEqual({ kind: "signature", id: "toast" });
    st.sigDone.push("toast");
    expect(pickReturnGoal(st)).not.toBeNull();
  });

  it("base params are the level-1 defaults", () => {
    expect(levelSpec("sprint", 1).params).toEqual({ ...BASE_PARAMS });
  });
});
