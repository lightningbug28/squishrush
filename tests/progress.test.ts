import { describe, expect, it } from "vitest";
import { levelSpec } from "../src/levels.ts";
import {
  buyLabMod, buySpec, bumpDaily, checkPetUnlocks, ensureDaily, levelUnlocked, medalFor, resetSpecs, toggleLabMod, variantUnlocked,
} from "../src/progress.ts";
import { newState } from "../src/state.ts";

describe("challenges", () => {
  it("awards medals by threshold and scales harder levels", () => {
    const [b, s, g] = levelSpec("perfectRush", 1).medals;
    expect([b, s, g]).toEqual([300, 800, 1500]); // playtested level 1 unchanged
    expect(medalFor("perfectRush", 1, b - 1)).toBe(0);
    expect(medalFor("perfectRush", 1, s)).toBe(2);
    expect(medalFor("perfectRush", 1, g)).toBe(3);
  });

  it("unlocks the next level on gold, with no chapter gate", () => {
    const st = newState(0);
    expect(levelUnlocked(st, "sprint", 2)).toBe(false);
    st.ch.sprint[0] = 1e9;
    expect(levelUnlocked(st, "sprint", 2)).toBe(true);
    st.ch.sprint[1] = 1e9; st.ch.sprint[2] = 1e9;
    expect(levelUnlocked(st, "sprint", 4)).toBe(true);
  });
});

describe("daily objectives", () => {
  it("are deterministic per day and never punish missed days", () => {
    const a = newState(0), b = newState(0);
    const day = Date.UTC(2026, 11, 1, 12);
    ensureDaily(a, day);
    ensureDaily(b, day);
    expect(a.daily.items).toEqual(b.daily.items);
    expect(a.daily.items).toHaveLength(3);
    const tomorrow = newState(0);
    ensureDaily(tomorrow, day + 86_400_000 * 5);
    expect(tomorrow.daily.items.every((i) => i.prog === 0 && !i.done)).toBe(true);
  });

  it("completes objectives once and feeds the weekly medal goal", () => {
    const st = newState(0);
    st.daily = { day: 1, items: [{ kind: "medal", target: 2, prog: 0, done: false }] };
    st.weekly = { week: 1, kind: "medal", prog: 0, claimed: false };
    expect(bumpDaily(st, "medal")).toEqual([]);
    expect(bumpDaily(st, "medal")).toEqual([0]);
    expect(bumpDaily(st, "medal")).toEqual([]);
    expect(st.weekly.prog).toBe(3);
  });
});

describe("lab, specializations, variants, pets", () => {
  it("lab mods cost coins once and conflicting mods can't mix", () => {
    const st = newState(0);
    st.expansions = 1;
    st.coins = 1e6;
    expect(buyLabMod(st, "superBouncy")).toBe(true);
    expect(buyLabMod(st, "slowRising")).toBe(true);
    expect(toggleLabMod(st, "superBouncy")).toBeNull();
    expect(toggleLabMod(st, "slowRising")).toMatch(/mix/);
    expect(buyLabMod(st, "zeroG")).toBe(false); // Cosmic chapter only
  });

  it("star specializations cost rising stars and refund for free", () => {
    const st = newState(0);
    st.stars = 3; st.expansions = 1;
    expect(buySpec(st, "perfectPower")).toBe(true); // 1 star
    expect(buySpec(st, "perfectPower")).toBe(true); // 2 stars
    expect(buySpec(st, "perfectPower")).toBe(false); // needs 3, only 0 left
    expect(buySpec(st, "production")).toBe(false); // Toy Factory chapter only
    resetSpecs(st);
    expect(st.starsSpent).toBe(0);
    expect(st.spec.perfectPower).toBe(0);
  });

  it("variants unlock from mastery, challenges and objectives", () => {
    const st = newState(0);
    expect(variantUnlocked(st, "bunny", "pastel")).toBe(false);
    st.mastery.bunny = 200;
    expect(variantUnlocked(st, "bunny", "pastel")).toBe(true);
    expect(variantUnlocked(st, "bunny", "glitter")).toBe(false);
    st.ch.perfectRush[0] = 1e9;
    expect(variantUnlocked(st, "bunny", "glitter")).toBe(true);
    expect(variantUnlocked(st, "toast", "pastel")).toBe(false); // not owned
  });

  it("grants pets deterministically, once", () => {
    const st = newState(0);
    expect(checkPetUnlocks(st)).toEqual([]);
    st.stats.challenges = 1;
    expect(checkPetUnlocks(st)).toEqual(["pom"]);
    expect(checkPetUnlocks(st)).toEqual([]);
    expect(st.pet).toBe("pom");
  });
});
