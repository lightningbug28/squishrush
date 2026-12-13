import { describe, expect, it } from "vitest";
import { TUNING, WHEEL } from "../src/data.ts";
import { bonusCoins, challengeReward, incomeFor, perfectWindow, practiceHold, TOASTIE_PERFECTS } from "../src/economy.ts";
import { grantLabToken, grantVariantToken, variantUnlocked } from "../src/progress.ts";
import { newState } from "../src/state.ts";

describe("Sprint 1: first five minutes", () => {
  it("the first perfects are forgiving and the first hold is practice", () => {
    const s = newState(0);
    s.hints = 1;
    expect(practiceHold(s)).toBe(true);
    expect(perfectWindow(s)).toBeCloseTo(TUNING.perfectWindow * 2);
    s.perfects = 1;
    expect(practiceHold(s)).toBe(false);
    s.perfects = 4;
    expect(perfectWindow(s)).toBeCloseTo(TUNING.perfectWindow * 1.5);
    s.perfects = 9;
    expect(perfectWindow(s)).toBeCloseTo(TUNING.perfectWindow);
    expect(TOASTIE_PERFECTS).toBe(3);
  });
});

describe("Sprint 1: rewards follow play, not production", () => {
  it("challenge rewards are identical at 1K/s and 10M/s with the same collection", () => {
    const poor = newState(0), rich = newState(0);
    for (const s of [poor, rich]) s.owned.push("toast", "dumpling");
    poor.machines.tiny = 10;
    rich.machines.factory = 200;
    for (const medal of [0, 1, 2, 3]) expect(challengeReward(poor, medal, 2)).toBe(challengeReward(rich, medal, 2));
    expect(challengeReward(poor, 3, 1)).toBeGreaterThan(challengeReward(poor, 1, 1));
    expect(challengeReward(poor, 1, 3)).toBeGreaterThan(challengeReward(poor, 1, 1));
  });

  it("early bonus coins can't skip the next squishy", () => {
    const s = newState(0);
    s.machines.hand = 40; // big passive income in chapter 1
    const raw = incomeFor(s, 0, 6);
    const capped = bonusCoins(s, 0, 6);
    expect(raw).toBeGreaterThan(1200);
    expect(capped).toBeLessThanOrEqual(1200 * 0.4 + 1e-9); // 40% of Toastie
    s.expansions = 1;
    expect(bonusCoins(s, 0, 6)).toBe(incomeFor(s, 0, 6)); // later chapters are uncapped
  });

  it("a third of the wheel is collection progress, and coin prizes are small", () => {
    const total = WHEEL.reduce((a, w) => a + w.weight, 0);
    const nonCash = WHEEL.filter((w) => w.prize.kind !== "coins").reduce((a, w) => a + w.weight, 0);
    expect(nonCash / total).toBeGreaterThan(0.5);
    // Coin slices are capped by bonusCoins in the first chapter, so even the 15-minute jackpot can't skip a squishy.
    for (const w of WHEEL) if (w.prize.kind === "coins") expect(w.prize.minutes).toBeLessThanOrEqual(15);
  });

  it("tokens unlock Lab mods and variants once", () => {
    const s = newState(0);
    const mod = grantLabToken(s, () => 0);
    expect(mod).not.toBeNull();
    expect(s.labOwned).toContain(mod);
    const v = grantVariantToken(s, () => 0)!;
    expect(variantUnlocked(s, v.id, v.v)).toBe(true);
  });
});
