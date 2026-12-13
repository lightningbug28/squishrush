import { describe, expect, it } from "vitest";
import { MACHINES, PET_BY_ID, PET_MAX_LEVEL, SQUISHIES, TUNING, WHEEL, WHEEL_BIG, WHEEL_PITY } from "../src/data.ts";
import {
  MeterPace, addSpins, bulkCost, buyMachine, chargeMeter, earn, hatchEgg, machineCost, maxAffordable, meterTarget, offlineEarnings, perSecond, prestige,
  rollWheel, sliceAngles, starsFromRun,
} from "../src/economy.ts";
import { fmt } from "../src/format.ts";
import { checkSpinMilestones } from "../src/progress.ts";
import { newState, parseSave, serialize } from "../src/state.ts";

describe("costs", () => {
  it("bulk cost equals the sum of single purchases", () => {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += bulkCost(50, 1.15, 3 + i, 1);
    expect(bulkCost(50, 1.15, 3, 10)).toBeCloseTo(sum, 6);
  });

  it("max affordable never overspends and leaves no affordable extra", () => {
    for (const coins of [0, 49, 50, 1234, 9.9e6, 4.2e15]) {
      const n = maxAffordable(50, 1.15, 7, coins);
      expect(bulkCost(50, 1.15, 7, n)).toBeLessThanOrEqual(coins + 1e-6);
      expect(bulkCost(50, 1.15, 7, n + 1)).toBeGreaterThan(coins);
    }
  });

  it("buying max machines deducts exactly the bulk cost", () => {
    const s = newState(0);
    s.coins = 1e6;
    const before = s.coins;
    const cost = machineCost(s, "tiny", 20);
    expect(buyMachine(s, "tiny", 20)).toBe(20);
    expect(s.coins).toBeCloseTo(before - cost, 6);
  });
});

describe("prestige", () => {
  it("resets the run but keeps the collection and mastery", () => {
    const s = newState(0);
    s.owned.push("toast");
    s.mastery.bunny = 999;
    earn(s, TUNING.prestigeUnit * 9);
    s.machines.tiny = 40;
    s.upgrades.power = 12;
    const gained = prestige(s);
    expect(gained).toBe(3);
    expect(s.stars).toBe(3);
    expect(s.coins).toBe(0);
    expect(s.machines.tiny).toBe(0);
    expect(s.upgrades.power).toBe(0);
    expect(s.owned).toContain("toast");
    expect(s.mastery.bunny).toBe(999);
  });

  it("does nothing when no star is available", () => {
    const s = newState(0);
    earn(s, TUNING.prestigeUnit * 0.5);
    expect(starsFromRun(s.runEarned)).toBe(0);
    expect(prestige(s)).toBe(0);
    expect(s.coins).toBeGreaterThan(0);
  });
});

describe("offline earnings", () => {
  it("pays 50% of passive income, capped at 8 hours", () => {
    const s = newState(0);
    s.machines.tiny = 10;
    const rate = perSecond(s, 0);
    const day = offlineEarnings(s, 24 * 3600 * 1000);
    expect(day.secs).toBe(TUNING.offlineCapSecs);
    expect(day.coins).toBeCloseTo(rate * TUNING.offlineCapSecs * TUNING.offlineRate);
  });

  it("ignores clocks that moved backwards", () => {
    const s = newState(10_000);
    s.machines.tiny = 10;
    expect(offlineEarnings(s, 0).coins).toBe(0);
  });
});

describe("save parsing", () => {
  it("keeps the mute switch and a chosen Legendary look", () => {
    const s = newState(0);
    s.settings.muted = true;
    s.variant.bunny = "legendary";
    const back = parseSave(serialize(s), 0)!;
    expect(back.settings.muted).toBe(true);
    expect(back.variant.bunny).toBe("legendary");
  });

  it("round-trips a state", () => {
    const s = newState(123);
    s.coins = 4567;
    s.owned.push("jellybear");
    s.machines.press = 3;
    expect(parseSave(serialize(s), 200)).toEqual({ ...s });
  });

  it("returns null for corrupt or empty data", () => {
    for (const bad of [null, "", "{", "[]", "42", "null"]) expect(parseSave(bad, 0)).toBeNull();
  });

  it("repairs invalid fields instead of crashing", () => {
    const s = parseSave(JSON.stringify({
      coins: -5, owned: ["toast", "griffin", 7], equipped: "griffin", machines: { tiny: "lots", hand: 3.7 },
      settings: { music: 9, haptics: "yes" }, lastSavedAt: 9e15,
    }), 1000)!;
    expect(s.coins).toBe(0);
    expect(s.owned).toEqual(["bunny", "toast"]);
    expect(s.equipped).toBe("bunny");
    expect(s.machines.tiny).toBe(0);
    expect(s.machines.hand).toBe(3);
    expect(s.settings.music).toBe(1);
    expect(s.settings.haptics).toBe(true);
    expect(s.lastSavedAt).toBe(1000);
    for (const m of MACHINES) expect(typeof s.machines[m.id]).toBe("number");
  });

  it("stays far below the 64 KiB YouTube exit-flush limit with everything maxed", () => {
    const s = newState(0);
    s.coins = 1.7e300;
    s.owned = ["bunny", "toast", "jellybear", "frog", "peach", "cat", "boba", "donut"];
    expect(serialize(s).length).toBeLessThan(8192);
  });

  it("a worst-case endgame save (every squishy, 500 levels everywhere) stays under 48 KiB (YouTube limit 64 KiB)", () => {
    const s = newState(0);
    s.coins = 1.7e300;
    s.owned = SQUISHIES.map((q) => q.id);
    for (const q of SQUISHIES) { s.mastery[q.id] = 1e9; s.variantGrants.push(`${q.id}:legendary`); }
    for (const c of Object.keys(s.ch) as (keyof typeof s.ch)[]) s.ch[c] = Array.from({ length: 500 }, () => 1e9);
    expect(serialize(s).length).toBeLessThan(48 * 1024);
  });
});

describe("number formatting", () => {
  it("formats huge values without throwing", () => {
    expect(fmt(950)).toBe("950");
    expect(fmt(12_480)).toBe("12.4K");
    expect(fmt(1.5e9)).toBe("1.50B");
    expect(fmt(1e40)).toMatch(/e/);
    expect(fmt(Infinity)).toBe("∞");
  });
});

describe("pets, eggs and the wheel", () => {
  it("guarantees an Epic-or-better within 8 eggs and a Legendary by the 25th", () => {
    const s = newState(0);
    const alwaysCommon = () => 0.99; // worst luck every roll
    const rarities: string[] = [];
    for (let i = 0; i < 25; i++) rarities.push(PET_BY_ID[hatchEgg(s, "common", alwaysCommon).pet].rarity);
    expect(rarities.slice(0, 8)).toContain("epic");
    expect(rarities[24]).toBe("legendary");
  });

  it("levels duplicates instead of wasting them, capped at max level", () => {
    const s = newState(0);
    for (let i = 0; i < 12; i++) hatchEgg(s, "common", () => 0.99);
    const total = Object.values(s.pets).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(0);
    for (const lvl of Object.values(s.pets)) expect(lvl).toBeLessThanOrEqual(PET_MAX_LEVEL);
    expect(s.pet).not.toBeNull();
  });

  it("wheel outcomes follow the slice weights shown on the wheel", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const counts = new Array(WHEEL.length).fill(0);
    const N = 40_000;
    for (let i = 0; i < N; i++) counts[rollWheel(rand)]++;
    const total = WHEEL.reduce((a, w) => a + w.weight, 0);
    WHEEL.forEach((w, i) => expect(counts[i] / N).toBeCloseTo(w.weight / total, 1));
    const angles = sliceAngles();
    expect(angles.at(-1)!.end).toBeCloseTo(360);
  });

  it("the spin meter pays a token and raises the next target", () => {
    const s = newState(0);
    const first = meterTarget(s);
    expect(chargeMeter(s, first - 1)).toBe(false);
    expect(chargeMeter(s, 1)).toBe(true);
    expect(s.spins).toBe(1);
    expect(meterTarget(s)).toBeGreaterThan(first);
  });

  it("banks at most 3 spins, keeps older bigger banks, and the meter waits while full", () => {
    const s = newState(0);
    expect(addSpins(s, 5)).toBe(3);
    expect(chargeMeter(s, 5000)).toBe(false);
    s.spins = 2;
    expect(chargeMeter(s, 0)).toBe(true); // the waiting spin arrives
    s.spins = 5;
    expect(parseSave(serialize(s), 0)!.spins).toBe(5);
    expect(addSpins(s, 1)).toBe(0);
    expect(s.spins).toBe(5);
  });

  it("meter points follow time played, not tapping speed", () => {
    const fill = (perSec: number) => {
      const pace = new MeterPace();
      let total = 0;
      for (let i = 0; i < 600; i++) { pace.tick(1); for (let k = 0; k < perSec; k++) total += pace.take(1); }
      return total;
    };
    expect(fill(10)).toBeLessThan(fill(2) * 1.1);
  });

  it("milestone spins ignore progress made before the first check", () => {
    const s = newState(0);
    s.owned.push(...SQUISHIES.slice(1, 12).map((q) => q.id));
    expect(checkSpinMilestones(s)).toEqual([]);
    s.owned.push(...SQUISHIES.slice(12, 15).map((q) => q.id));
    expect(checkSpinMilestones(s)).toHaveLength(1);
    expect(checkSpinMilestones(s)).toEqual([]);
  });

  it("wheel odds are whole percentages", () => {
    expect(WHEEL.reduce((a, w) => a + w.weight, 0)).toBe(100);
    expect(Object.fromEntries(WHEEL.map((w) => [w.id, w.weight]))).toEqual({ coins: 22, boost: 18, golden: 15, shard: 15, frenzy: 10, egg: 9, variant: 6, jackpot: 5 });
  });

  it("a big prize lands at least once every WHEEL_PITY spins", () => {
    let dry = 0;
    let worst = 0;
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 5_000; i++) {
      const slice = WHEEL[rollWheel(rand, dry)];
      dry = WHEEL_BIG.includes(slice.id) ? 0 : dry + 1;
      worst = Math.max(worst, dry);
    }
    expect(worst).toBeLessThan(WHEEL_PITY);
  });

  it("loads a version-1 save without pets or spins", () => {
    const v1 = JSON.stringify({ version: 1, coins: 10, owned: ["bunny"], equipped: "bunny" });
    const s = parseSave(v1, 0)!;
    expect(s.pet).toBeNull();
    expect(s.spins).toBe(0);
    expect(s.pets.whale).toBe(0);
  });
});
