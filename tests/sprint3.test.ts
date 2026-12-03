import { describe, expect, it } from "vitest";
import { SQUISHIES } from "../src/data.ts";
import { levelSpec } from "../src/levels.ts";
import { CHALLENGES } from "../src/meta.ts";
import { BOOK_LEVELS, masteryBook, nextBookReward } from "../src/progress.ts";
import { newState, parseSave, serialize } from "../src/state.ts";

describe("Squish Mastery Book", () => {
  it("starts near empty and counts the starter squishy", () => {
    const st = newState(0);
    const book = masteryBook(st);
    expect(book.sections.find((x) => x.id === "squishies")!.done).toBe(st.owned.length);
    expect(book.pct).toBeLessThan(5);
    for (const x of book.sections) expect(x.total).toBeGreaterThan(0);
  });

  it("is derived from state only: no new save fields", () => {
    const st = newState(0);
    const keys = Object.keys(JSON.parse(serialize(st))).sort();
    masteryBook(st);
    nextBookReward(st);
    expect(Object.keys(JSON.parse(serialize(st))).sort()).toEqual(keys);
    expect(masteryBook(parseSave(serialize(st), 0)!)).toEqual(masteryBook(st));
  });

  it("counts golds on levels 1–10 only and reaches 100% when everything is done", () => {
    const st = newState(0);
    for (const c of CHALLENGES) st.ch[c.id] = Array.from({ length: BOOK_LEVELS + 5 }, (_, i) => levelSpec(c.id, i + 1).medals[2]);
    const medals = masteryBook(st).sections.find((x) => x.id === "medals")!;
    expect(medals.done).toBe(medals.total);
    expect(medals.total).toBe(CHALLENGES.length * BOOK_LEVELS);
  });

  it("next reward picks the item furthest along", () => {
    const st = newState(0);
    st.totalSqueezes = 500;
    const id = st.owned[0];
    st.mastery[id] = 190; // pastel needs mastery level 2 (200 squeezes)
    const next = nextBookReward(st)!;
    expect(next.text).toMatch(/Pastel/);
    expect(next.text).toMatch(/10 more squeezes/);
    expect(next.frac).toBeCloseTo(0.95, 2);
  });

  it("next reward is null only when nothing is left to chase", () => {
    const st = newState(0);
    expect(nextBookReward(st)).not.toBeNull();
    expect(SQUISHIES.length).toBeGreaterThan(1);
  });
});

import { baseProduction, prestige, rebuildMachines, runStartMachines } from "../src/economy.ts";
import { STAR_UPS } from "../src/meta.ts";
import { TUNING } from "../src/data.ts";
import { buyStarUp, buySpec, labMaxActive, nextExpansionUnlock, resetSpecs, toggleLabMod } from "../src/progress.ts";

describe("expansions and star upgrades (3.2)", () => {
  const rich = () => { const st = newState(0); st.runEarned = TUNING.prestigeUnit * 100; return st; };

  it("each expansion from the 3rd starts the run at 2^expansions coins/s of base production or more", () => {
    for (let e = 0; e < 3; e++) expect(baseProduction(rebuildMachines(e))).toBe(0);
    for (let e = 3; e <= 14; e++) {
      const ms = rebuildMachines(e);
      expect(baseProduction(ms)).toBeGreaterThanOrEqual(2 ** e);
      expect(baseProduction(ms)).toBeLessThan(2 ** e * 1.5);
      for (const n of Object.values(ms)) expect(n).toBeLessThanOrEqual(25);
    }
  });

  it("prestige applies the head start", () => {
    const st = rich();
    st.expansions = 2;
    prestige(st);
    expect(st.expansions).toBe(3);
    expect(baseProduction(st.machines)).toBeGreaterThanOrEqual(8);
  });

  it("starting kit adds 10 Tiny + 5 Hands per level, now and every run", () => {
    const st = rich();
    prestige(st);
    st.stars = 50;
    expect(buyStarUp(st, "kit")).toBe(true);
    expect(st.machines.tiny).toBe(10);
    expect(st.machines.hand).toBe(5);
    expect(buyStarUp(st, "kit")).toBe(true);
    st.runEarned = TUNING.prestigeUnit * 100;
    prestige(st);
    expect(runStartMachines(st)).toMatchObject({ tiny: 20, hand: 10 });
    expect(st.machines.tiny).toBe(20);
  });

  it("extra Lab slot allows a 4th mod; mastery upgrade needs the 3rd expansion", () => {
    const st = rich();
    prestige(st);
    st.stars = 50;
    st.labOwned = ["extraSoft", "extraStretchy", "glitter", "glow"];
    for (const m of ["extraSoft", "extraStretchy", "glitter"] as const) expect(toggleLabMod(st, m)).toBeNull();
    expect(toggleLabMod(st, "glow")).toMatch(/Up to 3/);
    expect(buyStarUp(st, "labSlot")).toBe(true);
    expect(labMaxActive(st)).toBe(4);
    expect(toggleLabMod(st, "glow")).toBeNull();
    expect(buyStarUp(st, "labSlot")).toBe(false); // max 1
    expect(buyStarUp(st, "mastery")).toBe(false); // expansion 3
  });

  it("respec refunds specializations only; star upgrades stay", () => {
    const st = rich();
    prestige(st);
    st.stars = 50;
    buyStarUp(st, "kit");
    buySpec(st, "perfectPower");
    buySpec(st, "perfectPower");
    const kitCost = STAR_UPS[0].cost(0);
    resetSpecs(st);
    expect(st.starsSpent).toBe(kitCost);
    expect(st.starUps.kit).toBe(1);
  });

  it("names the next expansion unlock and old saves load with no star upgrades", () => {
    const st = newState(0);
    expect(nextExpansionUnlock(st)?.name).toBe("Candyland and the full Lab");
    const old = JSON.parse(serialize(st));
    delete old.starUps;
    expect(parseSave(JSON.stringify(old), 0)!.starUps).toEqual({ kit: 0, labSlot: 0, mastery: 0 });
  });
});

import { SQUISHY_BY_ID } from "../src/data.ts";
import { canUnlock, worldOpen } from "../src/economy.ts";
import { MASTERY_OBJECTIVES, SIGNATURE_CHALLENGE, WORLDS, worldSquishies } from "../src/meta.ts";
import { checkLabUnlocks, checkWorlds, currentWorld, grantExpeditionVariant, openBackdrops, variantUnlocked, worldObjectives } from "../src/progress.ts";
const ASSETS = Object.keys(import.meta.glob("../public/assets/squishy_*.webp"));
const existsSync = (p: string) => ASSETS.includes(`../${p}`);

describe("Squish Worlds (3.1) and Legendary variants (3.4)", () => {
  it("every squishy belongs to a world, has art, objectives and a signature run; worlds have 3–4 new toys and 4–6 objectives", () => {
    expect(SQUISHIES.length).toBe(29);
    for (const q of SQUISHIES) {
      expect(WORLDS.some((w) => w.id === q.world)).toBe(true);
      expect(existsSync(`public/assets/squishy_${q.id}.webp`)).toBe(true);
      expect(MASTERY_OBJECTIVES[q.id].length).toBeGreaterThan(0);
      expect(SIGNATURE_CHALLENGE[q.id]).toBeTruthy();
    }
    for (const w of WORLDS.slice(1)) {
      expect(worldSquishies(w.id).length).toBeGreaterThanOrEqual(3);
      expect(worldSquishies(w.id).length).toBeLessThanOrEqual(4);
    }
    for (const w of WORLDS) {
      expect(w.objectives.length).toBeGreaterThanOrEqual(4);
      expect(w.objectives.length).toBeLessThanOrEqual(6);
    }
    expect(SQUISHY_BY_ID.ghost.world).toBe("candyland");
    expect(SQUISHY_BY_ID.octopus.world).toBe("ocean");
    expect(SQUISHY_BY_ID.dragon.world).toBe("cosmic");
  });

  it("worlds open with expansions 1, 2, 4 and 5 and gate their squishies", () => {
    const st = newState(0);
    expect(currentWorld(st).id).toBe("toyShop");
    expect(canUnlock(st, SQUISHY_BY_ID.marshmallow)).toBe(false);
    for (const [e, w] of [[1, "candyland"], [2, "ocean"], [4, "cosmic"], [5, "dreamland"]] as const) {
      st.expansions = e;
      expect(worldOpen(st, w)).toBe(true);
      expect(currentWorld(st).id).toBe(w);
    }
    expect(canUnlock(st, SQUISHY_BY_ID.star)).toBe(true);
  });

  it("opening a world grants its physical modifier as a Lab mod", () => {
    const st = newState(0);
    st.expansions = 1;
    expect(checkLabUnlocks(st)).toContain("sticky");
    st.expansions = 5;
    const got = checkLabUnlocks(st);
    expect(got).toContain("tidal");
    expect(got).toContain("dreamMix");
  });

  it("completing a world grants a Legendary look, its backdrop and 3 spins, once", () => {
    const st = newState(0);
    st.expansions = 1;
    const ids = worldSquishies("candyland");
    st.owned.push(...ids);
    st.sigDone.push(...ids);
    st.recipesFound = ["a", "b", "c"];
    st.ch.stretchMaster = Array.from({ length: 5 }, (_, i) => levelSpec("stretchMaster", i + 1).medals[2]);
    st.ch.bubbleBurst = Array.from({ length: 6 }, (_, i) => levelSpec("bubbleBurst", i + 1).medals[2]);
    const candy = WORLDS.find((w) => w.id === "candyland")!;
    expect(worldObjectives(st, candy).every((o) => o.done)).toBe(true);
    const spins = st.spins;
    const r = checkWorlds(st, () => 0, 99);
    expect(r.map((x) => x.world.id)).toContain("candyland");
    const leg = r.find((x) => x.world.id === "candyland")!.legendary!;
    expect(ids).toContain(leg);
    expect(variantUnlocked(st, leg, "legendary")).toBe(true);
    expect(openBackdrops(st)).toContain(candy.backdrop);
    expect(st.spins).toBeGreaterThanOrEqual(spins + 3);
    expect(checkWorlds(st, () => 0, 99).find((x) => x.world.id === "candyland")).toBeUndefined();
  });

  it("legendary looks are never earned by mastery; expedition tokens give them after the 5th expansion", () => {
    const st = newState(0);
    st.mastery.bunny = 1e9;
    expect(variantUnlocked(st, "bunny", "legendary")).toBe(false);
    expect(grantExpeditionVariant(st, () => 0)?.v).not.toBe("legendary");
    st.expansions = 5;
    expect(grantExpeditionVariant(st, () => 0)).toEqual({ id: "bunny", v: "legendary" });
  });

  it("saves from before worlds load with no completed worlds", () => {
    const old = JSON.parse(serialize(newState(0)));
    delete old.worldsDone;
    expect(parseSave(JSON.stringify(old), 0)!.worldsDone).toEqual([]);
  });
});
