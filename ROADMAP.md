# Squishy Clicker: retention roadmap

**Goal:** a player with 10T coins still wants to beat their Stretch Master record, try a new Lab mix, run another expedition and chase a rare squishy. Progress should come from playing with the toys, not from buying machines and spinning the wheel.

**Sources:**
- The Dec 2 agent playtest (`Documents/Codex/2026-12-02/.../Squish Rush/index.html`): 15m 48s, 11/17 toys, first expansion reached.
- Design review 3 (`Downloads/Design Addictive Crossplatform Game 3.pdf`).
- The current code.

What the playtest observed is marked *(playtest)*. Design proposals are marked *(design)*. Nothing below has been measured with real players yet.

---

## What the evidence says

| Finding | Evidence | Root cause in code |
|---|---|---|
| **F1** The economy beats the toy. The best strategy is buy machines → spin → repeat | *(playtest)* spins paid 1.14K → 189K → 10.1M as production grew; the first spin crossed the Toastie price | Every reward is "N minutes of income": `incomeFor` (`src/economy.ts:133`), used by the wheel (`main.ts:540`), medals (`modes.ts:125`), events (`modes.ts:261–320`) and dailies (`main.ts:121`). Passive income feeds all of them |
| **F2** The first perfect release is learned late | *(playtest)* first Perfect Rush scored 0. A 1.28 s hold works, but nothing on screen teaches the timing first | The hold hint only appears after 4 taps (`main.ts` hints); the first window is 0.45 s, the same as later |
| **B1** The goal card covers the combo label at phone width | *(playtest)* 390×844: goal ends at y=129.9 and combo starts at y=122.4, a 7.5 px overlap; the machine strip also hits the signature text | Both are positioned on their own (`style.css:154`, `:473`, `:227`) |
| **U1** Challenges teach unevenly | *(playtest)* Stretch Master was the best moment; Perfect Rise was "inscrutable"; Bubble Burst targets look like decorative bubbles; Sprint hits are unclear | Each cue is missing, listed per challenge in Sprint 1 |
| **F3** Effects compete with cues | *(playtest)* +105, the wallet count-up and the goal counter update on different beats | Routine taps still spawn coins and particles |
| **U2** The shop and collection undersell the toys | *(playtest)* "???" names; every card has the same weight | `ui.ts:239`, `:308`, `:443` |
| **F4** The best replay hooks arrive late | *(playtest)* the Lab and ASMR only appeared after the economy took over | Lab needs chapter 1; ASMR is buried on Collection cards |
| Late game runs dry around 10T | *(your observation)* | The last content gate is a 3B squishy; after that only bigger numbers remain |
| Daily objectives are repetitive | *(playtest)* "Squeeze 441 times" | `meta.ts:180` squeeze-count template |
| Coin HUD flashes 0 on load | *(playtest)* | `index.html` shows "0" until the first frame; `ui.ts` doesn't write the HUD in its constructor |

---

## Targets for the next playtest *(design, from review 3)*

| Metric | Target |
|---|---|
| First successful Perfect | ≤ 30 s |
| First new material (Toastie) | ≤ 90 s, earned by playing |
| First challenge started | ≤ 3 min |
| Challenge replays (retry rate) | ≥ 40% of challenge players |
| First Lab interaction | ≤ 5 min |
| A meaningful new mechanic | Every 5–15 min early on |
| Session length | 20+ min |
| Late-game progress | Several hours past 10T |

Most of these already exist as **Playtest milestones** in Settings (`state.metrics`). Sprint 1 adds `firstChallengeRetry`, `firstLabPreview` and `firstSignatureChallenge`.

---

## Design principles

1. **Feed acceleration into play, not into skipping it.** Don't slow the economy; redirect it.
2. **Cap any reward that could skip a collection milestone.** Coins can't jump you past the next toy early on.
3. **Every new thing changes what your hands do.** A new toy, world or expansion arrives with a playable moment, not just a price tag.
4. **Renewable content beats bigger numbers.** Endless challenge levels, expeditions and Lab recipes keep working at any income level.
5. **Keep feedback in proportion.** Ordinary squeezes stay quiet so rewards feel special.
6. **One shared engine.** Worlds, expeditions and signature challenges reuse the existing physics, `modes.ts` runner, targets and UI. No separate mini-games.

---

## Sprint 1: fix the first five minutes (small effort, very high impact): **done Dec 2**

Shipped: earned Toastie via 3 Perfects, practice hold, forgiving early windows; wheel coins cut to 0.5/1.5/6 min with Lab-mod and variant tokens and an early cap; collection-tier challenge rewards and first-medal collection rewards; per-challenge cues; next-medal gap and instant Retry; top-left stack fixing B1 (verified 0 px overlap at 390×844); next-two squishy names; Best value ribbon; Play hub; quieter routine feedback. Still open: the manual audio listening pass.

### 1.1 A guaranteed, interaction-earned Toastie *(F2, F1)*
- **New opening:**

  | Time | What happens |
  |---|---|
  | 0–5 s | Tap Mochi Bunny |
  | 5–20 s | One practice hold where you can't fail |
  | 20–40 s | First upgrade |
  | 40–60 s | Three perfect releases unlock **Toastie for free** |
  | 1–2 min | Toastie's slow rise, plus its signature challenge (see 2.3) |

- **Practice hold:** after the 4th tap, the next hold can't fail. It freezes at full charge with a large pulsing "Let go!" ring until you release, then pays the first-perfect ×10.
- **Forgiving start:** the first 3 perfect windows are doubled (0.45 → 0.9 s) and shrink back by the 5th.
- **Toastie quest:** a card on the stage reads "Toastie: 2/3 perfect releases". The coin price stays as the alternative route.
- **Data:** `state.quests: { toastie: number }` and `perfectWindow()` gets a `perfects < 3 ? 2 : 1` term.
- **Players who already know the move:** if a natural perfect comes first, the practice step is skipped (the current "skip if done" logic already handles this).

### 1.2 Wheel rebalance *(F1)*

| Change | Now | New |
|---|---|---|
| Coin slices | 2 / 5 / 10 min | 0.5 / 1.5 / 3 min, jackpot 6 min |
| Early cap | none | In chapter 0, coin prizes are capped at **40% of the remaining cost of the next squishy** |
| Non-cash slices | egg, shard, golden, boost, Frenzy | Add **Lab mod unlock token**, **cosmetic variant token** and **pet progress** (+1 shard). These replace about a third of the coin weight |

- **Code:** a single `capReward(state, coins)` in `economy.ts`, used by the wheel, events and dailies.
- **Check:** `npm run sim` with a "spin every token" bot. Toastie still arrives in 1–2 min, and the 10.1M spin no longer lands before the matching collection milestone.

### 1.3 Challenge rewards independent of passive income *(F1)*
- **First medal per challenge:** pays a **fixed collection reward** instead of coins:
  - first Bronze: a Lab mod token
  - first Silver: a variant token
  - first Gold: a pet shard plus a token
- **Repeat rewards:** coins scaled by **level and medal**, against a progress index (`collectionTier = owned squishies + expansions × 4`) rather than passive income: `rewardCoins = base[medal] × 1.35^(level−1) × tierScale[collectionTier]`.
- **Check:** at a fixed collection tier, two saves with 10M/s and 1K/s production get the same medal reward.

### 1.4 Challenge UX *(U1)*
- **Results screen:** score, personal best, the **next medal and the gap** ("412 to Silver"), a big **Retry** button that already has focus, then Return. (Today it shows score and best only.)
- **Perfect Rush:** a 3-attempt practice before the timer starts (skippable), and a large "NOW" ring over the toy, not only at the finger.
- **Perfect Rise:** a persistent ready marker floating above Toastie (a pulsing ring that turns gold) that stays until the next valid tap, plus a "READY / WAIT" chip next to the score.
- **Stretch Master:** show the **scoring endpoint** (a small dot at the deformed release point) while dragging, and make the first ring a practice target that never times out.
- **Bubble Burst:** live targets get a thick rim, a shrinking lifespan ring and a pop at the hit point. Decorative jelly bubbles are hidden during the challenge.
- **Sprint:** show a "Variety ×1.5" badge beside the score when it applies, and rename "hits" to "scoring moves", with a one-line explainer on the results screen.

### 1.5 UI fixes *(B1, U2, F4)*
- **Layout:** put the goal card, combo bar and hint in **one top-left stack** (a flex column inside the stage), so nothing can overlap. Give the machine strip its own row below the signature line at compact widths. Verify at 390 px, 768 px and the 1.1 aspect breakpoint, with a wrapped unlock title and 6 machine types.
- **Collection:** show **names and silhouettes** of the next 2 locked squishies with a one-line move preview ("Ghost · Slime · stretch and hold"); keep "???" only beyond that.
- **Shop:** mark the **best affordable upgrade** with a "Best value" ribbon (highest income gain per coin).
- **Play hub button:** one HUD button that opens Challenges / ASMR / Lab (Lab shown as a preview before chapter 1).
- **Layering:** cue layers (charge ring, ready marker, endpoint dot) draw **after** particles and tallies (`fx.draw` order).
- **No zero flash:** write the HUD immediately in the `Ui` constructor and render the real value into the boot markup.

### 1.6 Feedback proportions *(F3)*
- **Ordinary tap:** deformation, face change and a quiet sound. Remove the routine coin particles and keep the side tally.
- **Signature move:** a material-specific sound and accent, with one particle type.
- **Perfect, bullseye or pop chain:** a brief freeze, a chime and focused sparks.
- **Major moments** (first Perfect, unlocks, medals, world completion): fanfare, burst and reveal.
- **Audio listening pass** (manual; the agent can't hear): 5 minutes of rubber taps, a bubble chain, wheel → egg sequences. Check on headphones and a phone speaker; lower the routine tap level before raising peaks; make the ready transient audible over the music.

**Sprint 1 done when:** `npm test` is green, B1 doesn't reproduce at 390×844, the sim shows Toastie earned by perfects in ≤ 90 s, and medal rewards match across different production levels.

---

## Sprint 2: replayability (medium effort, very high impact): **done Dec 2**

> **Shipped:** `src/levels.ts` (seeded endless levels with a calibration bot and `scripts/challenge-bot.ts`), `src/expedition.ts` (pure run logic), signature challenges for all 17 squishies, Lab play-unlocks with Slow motion, Rainbow gel and 10 recipes, the new dailies and weeklies, and `pickReturnGoal`. Covered by `tests/sprint2.test.ts`: determinism, bounded and nondecreasing difficulty to level 200, the bot clearing levels 1–30, normalisation, run/profile separation and save migration. Deviations: medals are calibrated relative to the playtested level-1 targets, and `state.ch` stays a growable array (old saves load unchanged). The agent playtest for retries hasn't been run yet.

### 2.1 Endless challenge levels *(review §7, top priority)*
- **Replace** the fixed 5 levels with **unlimited seeded levels**.
- **Data:**
  ```ts
  interface LevelSpec { id: ChallengeId; level: number; secs: number; params: Record<string, number>; mods: LevelMod[]; medals: [number, number, number] }
  function levelSpec(id: ChallengeId, level: number): LevelSpec // pure, seeded by hash(id, level), bounded difficulty
  state.ch: Record<ChallengeId, { top: number; best: Record<number, number> }> // sparse; migrates the current number[5]
  ```
- **Level curve for Stretch Master:**

  | Level | Change |
  |---|---|
  | 1 | Large, still rings |
  | 2 | Smaller rings |
  | 3 | Farther away |
  | 4 | Moving |
  | 5 | Sequences |
  | 6 | Less time |
  | 7 | Changed elasticity |
  | 8+ | Seeded mixes of mods, capped so it stays doable |

- **The others follow the same pattern:**
  - Bubble Burst: bubble patterns and types (golden, splitting, decoy)
  - Perfect Rush: varying charge time and window
  - Perfect Rise: changing recovery speed
  - Sprint: required gesture sequences
- **Medal thresholds** are calibrated per level by a scripted bot (`scripts/challenge-bot.ts`): Bronze ≈ 50% of a good bot run, Gold ≈ 90%.
- **Unlocking:** Gold opens the next level; Silver on N also opens N+1 after 3 tries, so nobody gets stuck.
- **Check:** `levelSpec` is deterministic; difficulty stays monotonic and within its bounds up to level 200; the bot clears levels 1–30.

### 2.2 Retry loop
- **Retry button:** Retry is the default focus; Enter or Space retries.
- **Fast restart:** challenge restart takes under 300 ms (skip the countdown on Retry and use "3…" only).
- **Near-medal nudge:** on the results screen, "You were 6% from Gold" when it applies.

### 2.3 Signature challenge per squishy *(review §5)*
- **When it appears:** each new squishy brings an optional 30–45 s intro challenge built from its signature move, offered straight after the unlock. Examples:
  - Ghost: a stretch course
  - Boba: pearl popping
  - Toastie: rise timing
  - Penguin: a slide-tap chain
- **Data:** `SIGNATURE_CHALLENGE: Record<SquishyId, { base: ChallengeId; params: Partial<LevelSpec> }>`. 17 entries, no new runtime.
- **Reward:** completing it gives a mastery objective plus the **Pastel variant immediately**, so there's a reason to play the toy before buying the next one.
- **Metric:** `signatureTried` per squishy, to see whether players try a new material before replacing it.

### 2.4 Squish Expeditions *(review §8)*
- **Unlock:** after the **second** expansion (review §11 table).
- **One run, about 3–5 minutes:**
  1. Pick a squishy and a pet.
  2. Stage 1: a random challenge at the run's base level.
  3. Pick 1 of 3 perks.
  4. Stage 2: harder.
  5. Pick a perk.
  6. Final stage.
  7. A permanent reward.
- **Perks:**

  | Perk | Effect |
  |---|---|
  | Super Soft | Larger deformation |
  | Elastic Master | Better stretching |
  | Bubble Chain | Bigger popping combos |
  | Timekeeper | Wider perfect window |
  | Golden Touch | Bonus challenge points |
  | Frenzy Burst | Temporary score multiplier |

  The list grows over time (target 12).
- **Normalized scoring:** points only, no coins in the run; difficulty scales with the run seed, not the player's wealth. A 10T player doesn't outscore a 10M player.
- **State, following the roguelite rule:** **run state** (seed, stage, perks, score) is separate from **profile state** (expeditions done, best score, rewards). A crash resumes the run from its seed; quitting discards it.
  ```ts
  interface ExpeditionRun { seed: number; squishy: SquishyId; pet: PetId | null; stage: 0 | 1 | 2 | 3; perks: PerkId[]; offers: PerkId[]; score: number }
  ```
- **Rewards:** expedition tokens towards legendary variants and expedition-only Lab mods. Also a natural rewarded slot (bonus) and interstitial slot (on completion).

### 2.5 Lab earlier and deeper *(review §10, F4)*
- **Free preview at about 3–5 minutes:** one mod trial for 60 s (Extra soft), with a "Get the full Lab in the Squishy Shop" note.
- **Mods unlocked by play,** replacing coin prices where it makes sense:

  | Mod | Unlock |
  |---|---|
  | Extra soft | Early mastery |
  | Extra stretchy | Stretch Master |
  | Bubble filled | Bubble Burst |
  | Glitter | Collection milestone |
  | Slow motion *(new)* | Perfect Rise |
  | Color changing | World completion |
  | Zero-G | Cosmic world |
  | Rainbow gel *(new)* | Advanced medals |

- **Discoverable recipes:** a specific 3-mod set unlocks a named preset with its own look, for example Extra stretchy + Bubble filled + Glitter = **Galaxy Jelly**. Add 8–12 recipes. There's no inventory; you discover them by experimenting with the existing 3 slots.
  - **Data:** `RECIPES: { mods: [LabModId, LabModId, LabModId]; name: string; preset: ShaderPreset }[]` and `state.recipesFound: string[]`.

### 2.6 Better daily and weekly objectives *(review §12)*
- **Remove** raw squeeze counts.
- **New daily templates:**
  - complete 2 different challenges
  - beat a personal best
  - discover a Lab combination
  - perform 3 signature moves
  - play a signature challenge
  - finish an expedition (once unlocked)
- **New weekly templates:**
  - earn 12 medals
  - master 3 squishies
  - complete 5 expeditions
  - unlock 3 variants
- **Kept:** date-seeded, no streaks, no penalty for missing days.

### 2.7 Purposeful return *(review §13)*
- **Welcome-back screen:** shows **one** unfinished goal from a pure `pickReturnGoal(state)`. Priority order:
  1. near medal (≥ 85% of the next medal)
  2. unfinished signature challenge
  3. collection item one step away
  4. favourite toy (most squeezes) mastery
  5. new challenge level
- **Its button goes straight there,** for example "Play Stretch Master L18". Offline coins are shown below it.

**Sprint 2 done when:**
- Endless levels and expeditions are covered by tests (determinism, normalization, run/profile separation).
- The 30-minute sim reaches a challenge ≤ 3 min, the Lab preview ≤ 5 min, and a new mechanic every 5–15 min.
- An agent "challenge-focused" playtest shows retries.

---

## Sprint 3: late-game expansion (medium effort, very high impact): **done Dec 2**

**Before Sprint 3 (Dec 2, from the challenge playtest):**
- Medal targets from level 2 on now come from a good-player bot, anchored to the measured good level-1 score (≈ Gold ÷ 0.73). Gold is about 90% of a good run, and targets never drop from one level to the next.
- After a Gold, the main button is "Play level N+1"; the result line names the next level's new modifier.
- Signature runs pay coins at the Bronze rate at most.
- The first earned squishy no longer offers its signature run 8 s into the game.

| Item | Status |
|---|---|
| 3.3 Squish Mastery Book | **Done Dec 2** (Goals → Book) |
| 3.2 Expansion unlocks and star QoL | **Done Dec 2** (Expand tab: unlock track, star upgrades, head start) |
| 3.5 Late-game sim and seeded saves | **Done Dec 2** (`npm run sim:late`, `npm run seed-saves`) |
| 3.1 Worlds | **Done Dec 2** (5 worlds, 12 new squishies drawn with Codex, world themes, mods and objectives) |
| 3.4 Legendary variants | **Done Dec 2** (animated shader + particles; world completion and late expedition tokens) |

**Late-game sim results (72 h, seed 7):**

| Bot | Longest goal gap, first 4 h | 10T / 100T / 1Qa |
|---|---|---|
| Active | 21 min at 3h32m (**fails** the 15-min bar) | 10.0 h / 18.5 h / 36.8 h |
| Passive | 15 min (pass) | 17.1 h / 29.1 h / 53.5 h |
| Challenge-focused | 9 min (pass) | 7.7 h / 13.9 h / 30.6 h |
| Collection-focused | 8 min (pass) | 12.0 h / 21.2 h / 41.9 h |

Passive vs challenge-focused collection: worst 0.33× (pass, limit 2×).

**Known gaps:**
- The active bot waits ~20 min for the late Cosmic squishies (12B, 16B) right after the 5th expansion. Candidate fix: lower Alien Blob/Moon Bun, or a goal between them.
- Jelly Ocean never completes in the sim, because pets are not modelled and it needs an adult pet. Check by hand.
- Expedition tokens after the 5th expansion give a Legendary every time; by 1Qa the challenge bot has ~25 of them, which may be too many for a "legendary" tier.

### 3.1 Squish Worlds replace chapters *(review §6, §11)*
- **Worlds become the chapter system.** Each world has:
  - a backdrop (code-drawn, as chapter themes already are)
  - 3–4 new squishies, drawn by Luna with existing material physics
  - one new physical modifier
  - 4–6 challenge objectives
  - themed cosmetics

| World | Stage | Expansion unlock | New modifier |
|---|---|---|---|
| 1 Toy Shop | Early | Start | (today's content) |
| 2 Candyland | Midgame | 1st: full Lab | Sticky (slime family), chain-pop challenges |
| 3 Jelly Ocean | Late midgame | 2nd: Expeditions | Liquid-filled, floating bubbles, big stretch |
| 4 Cosmic Squish | 10T+ | 4th | Gravity modifiers, legendary variants |
| 5 Dreamland | Extended endgame | 5th+ | Mixed materials, advanced challenges |

- **Existing squishies** are redistributed: Ghost and Octopus go to Candyland/Ocean, Baby Dragon to Cosmic.
- **New art:** about 12 squishies across worlds 2–5. Luna can do these with the same brief, using the "generate only, copy from `~/.codex/generated_images`" workflow that works.
- **Data:**
  ```ts
  interface World { id: WorldId; name: string; theme: ChapterTheme; squishies: SquishyId[]; modifier: LabModId; objectives: Objective[]; cosmetics: VariantId[]; unlock: { expansions: number } }
  ```

### 3.2 Expansions that change what you can do *(review §11)*
- **Each expansion unlocks a feature:**

  | Expansion | Unlock |
  |---|---|
  | 1st | Full Lab |
  | 2nd | Expeditions |
  | 3rd | Advanced material modifiers |
  | 4th | Cosmic world |
  | 5th | Legendary variants |
  | Later | Challenge modifiers, permanent upgrades |

- **Stars buy permanent quality-of-life:**
  - **Starting kit:** begin each run with 10 Tiny Squeezers and 5 Hands, per level.
  - **+1 Lab slot.**
  - **Better mastery rewards.**

  These sit beside the current specializations.
- **Faster rebuild:** each expansion after the 2nd starts production at `2^expansions` of the old opening (a target the sim can verify). The goal is that the first 5 minutes of a new run never repeat the first run's slow climb.

### 3.3 Squish Mastery Book *(review §9)*
- **One screen** with completion percentages:
  - squishies and variants (17 × 5 now, more with worlds)
  - medals and highest levels
  - Lab recipes discovered
  - pets and growth stages
  - worlds completed
  - expedition records
  - special mastery achievements
- **Next reward:** always shows the closest unfinished item, for example "Next reward: Rainbow Ghost (2 Stretch Master levels)".
- **Derived entirely from state** (pure functions in `progress.ts`), so it needs no new save fields.

### 3.4 Legendary variants and late cosmetics
- **Legendary variant** for each squishy: an animated shader preset plus particles, earned from expedition tokens or world completion. Never from ads.

### 3.5 Late-game simulation and seeded saves *(review §16)*
- `scripts/sim.ts` gets **playstyle bots** (active, passive, challenge-focused, collection-focused) and runs to 1 quadrillion coins.
- `scripts/seed-save.mjs` writes test saves at **10T, 100T and 1Qa** for agent playtests.
- **Pass condition:** every bot gets a meaningful new goal at least every 15 minutes up to 4 hours. Passive-only never beats challenge-focused by more than 2× on collection progress.

---

## Ads *(review §15)*

> **Replaced Dec 4:** interstitials are gone and the wheel has an ad-funded free spin. See FEATURES.md §14.

| Placement | Type | Change |
|---|---|---|
| Offline earnings | Rewarded | Keep |
| Challenge results | Rewarded | Keep (doubles repeat-medal coins, not first-medal collection rewards) |
| Expedition completion | Rewarded + Interstitial-eligible | **New** |
| World completion | Interstitial-eligible | **New** |
| Locked squishy trial | Rewarded | Keep |
| Income boost / Overdrive | Rewarded | Keep |
| Wheel bonus | Rewarded, guaranteed choice | Keep (already not random) |
| Ordinary squeezing, ASMR, during a challenge or expedition | — | **Never** |

The current pacing stays: no interstitials in the first 5 minutes, at least 5 minutes apart, never after a rewarded ad. Worlds and collections can never require an ad.

---

## Order of work and effort

| # | Item | Impact | Effort | Depends on |
|---|---|---|---|---|
| 1 | 1.5 UI fixes (B1, zero flash, names, layering) | High | S | — |
| 2 | 1.1 Earned Toastie + practice perfect | Very high | S | — |
| 3 | 1.2 + 1.3 Reward caps and fixed first-medal rewards | Very high | S | — |
| 4 | 1.4 + 2.2 Challenge cues, results, retry | Very high | S–M | — |
| 5 | 1.6 Feedback proportions + listening pass | High | S | Manual audio check |
| 6 | 2.1 Endless levels + bot calibration | Very high | M | 4 |
| 7 | 2.3 Signature challenges | High | S | 6 |
| 8 | 2.5 Lab preview, play unlocks, recipes | High | S–M | 3 |
| 9 | 2.6 + 2.7 Better dailies, purposeful return | High | S | 6 |
| 10 | 2.4 Expeditions | Very high | M | 6 |
| 11 | 3.1 + 3.2 Worlds and expansion unlocks | Very high | M–L (art) | 10 |
| 12 | 3.3 + 3.4 Mastery Book, legendary variants | High | S–M | 11 |
| 13 | 3.5 Late-game sims and seeded saves | High | S | 11 |

---

## Decisions to confirm before Sprint 1

1. **Free Toastie via 3 perfects** (recommended). The alternative keeps the coin price and only adds a guaranteed first spin; the review and the playtest both favour the earned unlock.
2. **Worlds replace chapters** (recommended) rather than sitting on top of them. This avoids two parallel progression ladders. Chapter names become world names; saves migrate by `expansions`.
3. **Art budget:** about 12 new squishies for worlds 2–5, drawn by Luna. Backdrops stay code-drawn.
