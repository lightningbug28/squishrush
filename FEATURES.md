# Squishy Clicker: feature breakdown

Squishy Clicker is a 2D squishy-toy clicker. You squeeze soft, jiggly toys to earn coins, then spend them on upgrades, machines, new squishies, pets and factory expansions. Short skill challenges, optional events, daily goals and a Squishy Lab give you more reasons to come back. One codebase builds three versions: standalone, CrazyGames and YouTube Playables.

All numbers below come from `src/data.ts`, `src/meta.ts`, `src/economy.ts` and `src/progress.ts`.

---

## The main screen

A painted scene fills the screen and everything else floats on it. Each world has its own place: Toy Shop (cherry-blossom meadow), Candyland, Ocean, Cosmic and Dreamland. The scene follows the equipped squishy, and the toy always stands on that world's mat.

| Where | What it does |
|---|---|
| Coin pill | Coins and income per second |
| Gem pill | Squish Stars. Opens the Expand tab |
| Paw-heart pill | Squeezes with the current squishy. Opens it in the Collection |
| Gift, calendar, trophy, gear | Squish Wheel (badge = free spins), daily goals, achievements, settings |
| Next squishy card | Progress to the next toy |
| Pets, Shop, Quests, Events | Pets, Collection, challenges, and the Events menu (challenges, ASMR, Lab, expedition) |
| **Bump!** | Works exactly like touching the toy: tap, hold, let go on time |
| **Auto** | On/off, saved. A gentle squeeze about every 1.1 s at 0.8× tap pay. Builds no combo, mastery or spins |
| **Boosts** | Ad boosts where the platform has ads, plus the wheel. Shows the time left on a running boost |

Phones show the shop at the bottom and put two menu buttons on each side of the toy. The heart, calendar and trophy buttons are hidden there; the same screens open from Shop and Quests. Layout lives in `src/main-screen.css`, scenes in `src/scene.ts`, and `npm run art` rebuilds all images from `art-src/`.

---

## 1. The squeeze

The toy is a 13×13 spring mesh drawn with WebGL. It runs in fixed 1/240 s steps, so it feels the same on 60, 120 and 144 Hz screens.

| Gesture | How | Payout |
|---|---|---|
| **Tap** | Press and release quickly (or press Space or Enter) | Paid on press, so it feels instant |
| **Hold** | Press for more than 0.18 s. The toy compresses and a ring and a rising tone build up to full charge at 1.1 s | `(1 + 2.5 × charge)` × the material's hold multiplier |
| **Perfect release** | Let go within 0.45 s of full charge. The toy trembles and the ring turns gold and shows "NOW" | Hold payout ×3, with a short freeze, a chime and sparks. Missing the window shows "Too early" or "Too late" |
| **Stretch** | Drag across the toy, then let go | `(1 + 3 × stretch)` × the material's stretch multiplier. The toy snaps back with recoil |
| **Multi-touch** | Several fingers at once | Each touch dents the toy on its own (Octopus pays ×2) |

**How the toy looks and feels under your finger:**
- Your finger visibly sinks in, and material bulges around the dent.
- Squashed areas shade darker and stretched areas catch more light.
- Memory foam shows compression wrinkles.
- Jelly and slime have bubbles drifting inside them.
- The contact shadow darkens as you press down, which sells the toy's weight.
- Faces react differently per material:

| Material | Squeeze face |
|---|---|
| Mochi | `> <` |
| Foam | Content, closed eyes |
| Jelly | Wavy eyes |
| Rubber | Wide eyes and an "O" mouth |
| Slime | `= =` |
| Cosmic | Star eyes |

---

## 2. Materials and signature moves

Each material has one gesture that pays best (its *signature move*). The **Signature Move** upgrade boosts only that gesture, so the best strategy depends on which squishy you choose. `node scripts/gestures.ts` checks this at early, mid and late upgrade levels.

| Material | Feel | Signature move |
|---|---|---|
| Mochi | Soft bounce (~0.33 s) | Perfect release |
| Memory foam | Slow rise (~2.9 s) | Tap only once fully risen (×13). The nameplate turns gold and reads "risen!" when it's ready |
| Jelly | Long wobble (~0.9 s) | Stretch and let go |
| Rubber | Snappy recoil (~0.26 s) | Rapid taps |
| Slime *(Toy Factory)* | Sticky, slow | Stretch and *hold* the stretch; it pays up to ×5 after 2 s ("Ooze") |
| Cosmic gel *(Cosmic Factory)* | Floaty orbiting wobble | Hybrid: every gesture pays about the same, and combos are 60% stronger |

---

## 3. Squishies (29) and Squish Worlds

Each owned squishy adds **+10% to all income**, and each has an ability that works while it's equipped. Squishies are grouped into five **worlds**; a world's squishies can be bought once the world is open.

| World | Opens | Squishies (cost) |
|---|---|---|
| Toy Shop | Start | Mochi Bunny (free), Toastie 1.2K, Dumpling 4K, Jelly Bear 8K, Axolotl 25K, Bouncy Frog 80K, Penguin 250K, Peach 600K, Capybara 1.5M, Sleepy Cat 4M, Avocado 10M, Strawberry Milk 30M, Boba 30M, Donut 150M |
| Candyland | 1st expansion | Marshmallow 80M, Gumdrop 150M, Ghost 250M, Cotton Candy 400M |
| Jelly Ocean | 2nd expansion | Jellyfish 500M, Octopus 800M, Pufferfish 1.2B, Seal Pup 1.8B |
| Cosmic Squish | 4th expansion | Baby Dragon 3B, Planet 6B, Alien Blob 12B, Moon Bun 16B |
| Dreamland | 5th expansion | Cloud 50B, Unicorn 100B, Star Puff 200B |

New abilities: Marshmallow ×1.5 on hold-and-release · Gumdrop +8 combo per stretch · Cotton Candy combos fade 80% slower · Jellyfish combo never below 15 · Pufferfish 15% free extra taps · Seal Pup machines +40% · Planet Frenzy +5 s · Alien Blob multi-finger ×2.5 · Moon Bun golden taps ×2.5 · Cloud ×3 offline · Unicorn Frenzy ×2.5 · Star Puff every 5th squeeze ×10.

**Worlds** (Collection, grouped by world):
- Each world re-themes the stage (colours and backdrop decor) when you equip one of its squishies.
- Opening a world grants its physical modifier as a free Lab mod: Candyland **Sticky**, Jelly Ocean **Tidal**, Cosmic **Zero-G**, Dreamland **Dream mix**.
- Each world has 4–6 objectives (own its squishies, their signature runs, specific challenge Golds, Lab recipes, expeditions, adult pets, mastery).
- **Completing a world** grants a **Legendary look** for one of its squishies, the world's backdrop for ASMR mode and a free spin, with a "{World} complete!" message.

- **Next-squishy card** (top left of the stage): shows the next reachable squishy, its material and a progress bar. Tap it to unlock once you can afford it.
- **Unlocking:** equips the new squishy immediately, and plays a celebration.
- **Optional trial:** watch an ad to try the next locked squishy for 3 minutes (10-minute cooldown).
- **Fusion** *(Mega Factory)*: fuse a second owned squishy to add its ability on top of the equipped one.

### Mastery

- **Mastery levels** come from squeezes (50 / 200 / 600 / 1.5K / 4K / 10K / 25K). Each level gives +5% squeeze income while that squishy is equipped.
- **Mastery objectives:** each squishy has three. One is specific to that squishy, for example:
  - Mochi Bunny: 10 perfect releases in a row
  - Toastie: 25 fully risen squeezes
  - Jelly Bear: 15 maximum-length stretches
  - Bouncy Frog: reach a 50 combo
  - Sleepy Cat: own 25 Tiny Squeezers
  - Boba: pop 100 pearls

  The other two are "Squeeze 400 times" and "Reach Frenzy 3 times".
- **Fully mastered** squishies get ★, +25% squeeze income and the Rainbow variant.
- **Optional ad:** +100 mastery progress on the equipped squishy (15-minute cooldown).

### Variants (6 per squishy)

Picked in the Collection, and drawn by the shader, so they need no extra art.

| Variant | Unlock |
|---|---|
| Original | Owned |
| Pastel | Mastery level 2 |
| Glitter (sparkles moving inside the toy) | Any medal in that material's challenge |
| Golden | Mastery level 5 |
| Rainbow (shifting colours) | All three mastery objectives |
| **Legendary** (animated pearl sheen, sweeping light, twinkles, extra glitter and cosmic particles) | Never earned by play: granted by completing a world, and from expedition tokens after the 5th expansion. Never from ads |

---

## 4. Combo and Squish Frenzy

**Building combo:** tap +1, hold +4 per second, drag +1 per short distance, plus bonuses from squishy abilities.

**Losing combo:** after 1.1 s without a squeeze, combo fades gradually rather than resetting.

| Combo | Multiplier |
|---|---|
| 10 | ×1.25 |
| 25 | ×1.5 |
| 50 | ×2 |
| 100 (70 with Star Whale) | **Squish Frenzy** |

**Squish Frenzy:**
- ×3 payouts for 10 s; upgrades, pets and Strawberry Milk extend it, and Baby Dragon doubles it.
- The room warms, the toy turns gold, an arpeggio joins the music, and your pet dances.

---

## 5. Upgrades and machines

**Upgrades:**

| Upgrade | Base cost | Effect per level |
|---|---|---|
| Squeeze Power | 35 | +1 coin per squeeze (×2 at levels 10/25/50/100/150/200) |
| **Signature Move** | 250 | Your squishy's signature move pays +25% (Cosmic: +12.5% on every gesture) |
| Combo Mastery | 600 | Combo bonuses +15% stronger |
| Elasticity | 350 | Combo lasts +12% longer, faster spring-back |
| Golden Touch | 1.5K | 1% + 0.4% per level of **all** squeezes turn golden (×20). Applied to every gesture so it doesn't favour tapping |
| Frenzy Power | 4K | Frenzy +0.5× and +1 s |

**Machines:**
- Six machines, from Tiny Squeezer (1/s, 75 coins) to Mini Factory (2.5K/s, 250K).
- Costs grow ×1.15 per machine, and output doubles at 10/25/50/100/150/200 owned.
- Your first of each machine visibly squeezes the toy. After that, a machine pumps every 2.6 s and shows grouped earnings.
- **Optional ad (in Boosts):** 2× production for 5 minutes (12-minute cycle).

---

## 6. Squish Challenges (30–60 s skill runs)

Open them with the trophy button. They unlock after about 120 squeezes, roughly 3–4 minutes in.

| Challenge | Featured squishy | Goal |
|---|---|---|
| Perfect Rush (30 s) | Mochi Bunny | Perfect releases; consecutive ones raise the multiplier, a miss resets it |
| Bubble Burst (35 s) | Jelly Bear | Pop bubbles on the jelly before they fade; quick pops chain up to ×5 |
| Perfect Rise (45 s) | Toastie | Tap only when fully risen; early taps break the streak |
| Stretch Master (40 s) | Ghost | Stretch onto target rings; closer scores more, rings shrink as you go |
| Squish Sprint (60 s) | Your squishy | Every gesture scores; switching gestures gives a variety bonus |

- **Trials:** if you don't own the featured squishy, it's a free trial for that run.
- **Scoring:** a 3-2-1 countdown starts each run. Coins pause during runs; you score points instead.
- **Endless levels:** every challenge has unlimited seeded levels (`src/levels.ts`). Level 1 is the playtested original. Each following level adds one modifier until the challenge's list runs out; after that, levels are seeded mixes whose total difficulty keeps rising slowly but is capped so they stay doable. The Goals card has a level stepper (‹ Level N ›) that lists the level's modifiers.

  | Challenge | Modifiers, in the order they arrive |
  |---|---|
  | Stretch Master | smaller rings → farther rings → moving rings → ring sequences (next ring shown faint; chaining a set scores a bonus) → less time → stiffer or looser stretch |
  | Bubble Burst | faster fade → golden bubbles (×3) → red decoys with a cross (popping one costs points and the chain) → splitting bubbles → more bubbles → tiny bubbles |
  | Perfect Rush | faster shake → shorter perfect window → unsteady shake timing (each hold differs) → less time |
  | Perfect Rise | slower rise → uneven rise speed → less time |
  | Squish Sprint | gesture sequences (2, later 3–4) → off-sequence moves score less → less time |

  Points per action grow 15% per level, so scores keep climbing.
- **Medals:** Bronze, Silver and Gold, with a personal best per level. Thresholds come from a scripted "good player" bot that uses the real scoring rules: each level's targets are the playtested level-1 targets scaled by how the bot does there compared with level 1 (`node scripts/challenge-bot.ts` prints the curves).
- **Unlocking:** Gold opens the next level. Silver also opens it after 3 tries, so nobody gets stuck. There's no chapter gate any more.
- **Rewards:** coins scale with your collection (the next squishy's price) and grow **linearly** with level (capped at level 60), never with machine income. Your first Bronze, Silver and Gold in each challenge give fixed collection rewards (a Lab mod, a variant, a pet shard plus a mod).
- **Signature challenges:** every squishy has its own 35-second run built from its signature move, for example Pearl Popping (Boba), Spooky Stretch Course (Ghost) and Slide-Tap Chain (Penguin). It's offered right after you unlock the squishy, and you can start it from the Collection or the Goals tab. Your first Bronze gives that squishy's **Pastel variant**.
- **Teaching:** your first Perfect Rush starts with 3 untimed practice holds; a big "LET GO!" ring shows the window. Perfect Rise shows a TAP / WAIT marker above the toy. Stretch Master shows where your stretch will score, and its first ring is untimed. Bubble Burst targets have thick rims and a lifespan ring. Sprint shows its variety bonus live.
- **Results:** shows the gap to the next medal ("75 more for Bronze"), or "You were 6% from Gold!" when you're within 15%, and focuses **Retry**, which restarts with a 1-second countdown.
- **Results screen:**
  - **Play again**
  - **Optional ad · Double coins**
  - **Return to squishy**

### Squish Expeditions (after the 2nd factory expansion)

A 3–5 minute roguelite run, started from the Events menu.
1. Pick a squishy and a pet.
2. Play **3 seeded stages**: a random challenge at a seed-chosen level (3–6), then +2 levels per stage. There's no back-to-back repeat, and Perfect Rise only appears for foam squishies.
3. Between stages, **pick 1 of 3 perks**:

   | Perk | Effect |
   |---|---|
   | Super Soft | Deeper squish, holds charge 15% faster |
   | Elastic Master | Stretch farther; rings count from 35% farther away |
   | Bubble Chain | Chains go to ×8 and last 1.5 s |
   | Timekeeper | +5 s per stage, 40% wider perfect window |
   | Golden Touch | +20% stage points |
   | Frenzy Burst | Double points for the first 8 s of each stage |

- **Scoring:** points only, normalised so Gold = 1,000 points per stage (capped at 2,000). Coins and income never matter, so a rich player and a new player score the same.
- **Rewards:** 1 pet shard (2 at 2,400+ points) and an expedition token; every 3 tokens unlock a random variant. An optional ad doubles the shards.
- **Run state is separate from profile state:** the run (seed, stage, perks, points) is saved, so a crash or "Later" resumes it from the Events menu or the welcome-back screen. Abandoning discards it. Finished runs, your best score and tokens live in the profile.

---

## 7. Short events (optional, 15–20 s)

After 3 minutes of play, an event starts every 2.5–4 minutes, unless you're in a menu, a challenge or a Frenzy. Ignoring an event costs nothing.

| Event | What to do | Reward |
|---|---|---|
| Bubble shower | Pop floating bubbles | 5 s of income each |
| Mini squishies | Tap 5 tiny copies of your toy | 8 s of income each |
| Rainbow squeeze | Tap, perfect release and stretch | 2 minutes of income |
| Factory rush | Nothing; machines run ×5 and pump fast | The extra income |
| Super stretch | Stretch onto 3 targets | 20 s each + 1 minute bonus |
| Giant squishy | The toy grows ×1.35 and everything pays ×3 | ×3 coins |

After an event, the Boosts menu can double what it earned for an optional ad, for 3 minutes.

---

## 8. Squish Wheel

Open it with the gift button. Each slice's size and printed number are its real odds.

### Getting spins (up to 3 stored; older saves keep any extra)

| Source | Spins |
|---|---|
| Spin meter: 1 point per squeeze, 3 per stretch, 6 per Perfect. Needs 400 points, then 800, then 1,200 every time. It takes in 2 points a second on average, so fast tapping doesn't fill it faster | +1 each time it fills (about every 10–12 minutes of active play; the first two come sooner) |
| Your first Perfect | +1 |
| Every 5th squishy collected, every 5th fully mastered | +1 |
| Each daily objective, the weekly goal | +1 |
| Each Lab recipe, each completed world | +1 |
| Each expansion | +1 |
| Optional ad, when you're out of spins (5-minute cooldown) | +1 |

With 3 spins stored, the meter waits at full and milestone spins become 10 golden squeezes.

### Prizes

| Prize | Chance |
|---|---|
| Pet shard (4 = a Rare+ egg) | 25% |
| Double income for 3 minutes | 20% |
| 10 golden squeezes | 15% |
| Pet egg | 12% |
| Squish Frenzy | 12% |
| Cosmetic variant (the jackpot, if you own them all) | 10% |
| 5-minute income jackpot | 6% |

In the Bedroom Workshop, any bonus coins (wheel, events, dailies) are capped at 40% of what's left on the next squishy, so luck can't skip collection milestones.

- **Spin:** 3 s. Pegs on the slice edges click and flick the sprung pointer. Skip any time with the button or by tapping the wheel.
- **No staged near misses:** the result is rolled first, and the wheel stops at a random point inside that slice, the same distance from the edges for every prize.
- **Win:** the other slices fade and the prize hops off the wheel into the reward line.

---

## 9. Pets (6)

| Pet | Rarity | Ability | Earn it without eggs |
|---|---|---|---|
| Pom | Common | Pokes your squishy every 3.5 s | Finish your first challenge |
| Sprout | Common | Machines +25% | Own 10 of any machine |
| Fizz | Rare | Combos last 1.8× longer | Gold in Bubble Burst |
| Glim | Rare | +3% golden squeezes | Complete 5 daily objectives |
| Mochi Moth | Epic | Wider Perfect window, Perfects ×1.5 | Gold in Perfect Rush |
| Star Whale | Legendary | Frenzy at combo 70, +5 s, ×1.5 | Reach the Toy Factory |

**Hatching eggs:**
- Base odds: Common 60%, Rare 28%, Epic 10%, Legendary 2%.
- You're guaranteed an Epic or better within 8 eggs and a Legendary by the 25th.
- Duplicates level a pet up, to Lv 5 (+25% effect per level).

**Growing pets:**
- Pets earn XP from squeezes (Perfects ×3) and from being tapped.
- Growth stages: Baby, then Teen at 250 XP, then Adult at 1,200 XP. Each stage makes the pet bigger and its effect stronger (×1.1, then ×1.25).
- Accessories: Teen unlocks a Bow and Adult unlocks a Crown.

**On the shelf:**
- Your pet bobs beside the toy, hops when you squeeze, and chirps and wiggles when tapped.
- Each pet reacts to what it cares about:
  - Star Whale dances during Frenzy.
  - Mochi Moth celebrates Perfects.
  - Glim sparkles on golden squeezes.
  - Sprout waves when machines pump.
  - Fizz cheers every 25 combo.

---

## 10. Factory chapters and prestige

Factory Expansion trades your run for **Squish Stars**: `floor(√(coins earned this run ÷ 70M))`.
- The first expansion comes at about 26–32 minutes (`npm run sim`).
- Each star gives +10% income permanently and is also a point to spend.

**What resets:**
- **Kept:** squishies, pets, mastery, stars, Lab unlocks, medals.
- **Reset:** coins, upgrades, machines.
- **Bonus:** +1 spin.

Each expansion moves you to the next chapter. Each chapter adds something new (the room colours only show on ASMR mode's plain backdrops):

| Chapter | Unlocks |
|---|---|
| 1. Bedroom Workshop | Squeezing, machines, starter collection |
| 2. Squishy Shop | Candyland world, Squishy Lab, Star specializations |
| 3. Toy Factory | Jelly Ocean world, Factory specializations, Expeditions |
| 4. Mega Factory | Fusion, advanced material mods, head start, challenge levels 4–5 |
| 5. Cosmic Factory | Cosmic Squish world, Zero-G Lab mod, endgame achievements |

Dreamland opens with the 5th expansion (the room stays Cosmic Factory).

The first expansion also starts golden coins drifting across the stage every 60–120 s.

### Expansion unlocks, star upgrades and the head start
- **Unlock track** (Expand tab): 1st Full Lab, 2nd Expeditions, 3rd Advanced material mods (Heavy gel, Jelly wobble), Better mastery rewards and Fusion, 4th Cosmic Factory, 5th Dreamland and Legendary variants. The track also opens the worlds: 1st Candyland, 2nd Jelly Ocean, 4th Cosmic Squish. The next one is highlighted.
- **Star upgrades** are permanent and never refunded by a respec:
  - Starting kit (5 levels, ★2/4/6/8/10): +10 Tiny Squeezers and +5 Mechanical Hands per level, at once and at the start of every run.
  - Extra Lab slot (★5): 4 active mods instead of 3.
  - Better mastery rewards (3 levels, ★3/6/9, from the 3rd expansion): +2% per mastery level and +25% for fully mastered toys, per level.
- **Head start:** from the 3rd expansion, each run starts with free machines making at least 2^expansions coins/s before bonuses (8/s after the 3rd, 1,024/s after the 10th), at most 25 of each machine.

### Star specializations

Each node has up to 5 levels; the next level costs (current level + 1) stars. You can refund every star for free at any time.

| Branch | Node | Per level |
|---|---|---|
| Squeeze | Perfect power | Perfect payouts +20% |
| Squeeze | Combo power | Combo bonuses +15% |
| Factory *(Toy Factory)* | Production | Machine output +20% |
| Factory *(Toy Factory)* | Automation | Offline earnings +10% of income |
| Collector | Pet abilities | Pet effects +10% |
| Collector | Mastery power | Mastery bonus +1% per level per mastery level |

---

## 11. Squishy Lab (Squishy Shop chapter)

Mix up to **3 mods** on any squishy. Mods change feel only, never earnings. Some unlock by playing, the rest with coins; all stay unlocked permanently. You can save three mixes.

- **Free preview:** at about 3 minutes (or 150 squeezes), before the Lab opens, you get Extra soft for 60 s with a note that the full Lab comes with the Squishy Shop.
- **Play unlocks open the Lab early**, without waiting for the first expansion.

| Mod | Effect | Unlock |
|---|---|---|
| Extra soft | Deeper compression | Mastery level 1 on any squishy |
| Extra stretchy | Greater deformation | Any Stretch Master medal |
| Super bouncy | Stronger recoil *(doesn't mix with Slow rising or Slow motion)* | 12K |
| Slow rising | Longer recovery | 12K |
| Glitter | Moving internal sparkles | Own 6 squishies |
| Bubble filled | Poppable air pockets (small coin bonus) *(doesn't mix with Liquid)* | Any Bubble Burst medal |
| Slow motion | Everything wobbles at half speed | Any Perfect Rise medal |
| Rainbow gel | Shifting rainbow colours | 5 gold medals |
| Crunchy | Crackling sound | 30K |
| Color changing | Shifts hue where compressed | 40K |
| Liquid filled | Liquid sloshes inside | 50K |
| Glow | Lights up when squeezed | 60K |
| Zero-G *(Cosmic Factory)* | Floaty, weightless wobble | 250K |

**Recipes (10):** an exact 3-mod set, in any order, reveals a named look and gives a free spin the first time. Examples: Extra stretchy + Bubble filled + Glitter = **Galaxy Jelly**, and Liquid + Glow + Color changing = **Lava Lamp**. The Lab lists found recipes and gives a one-ingredient hint for each unfound one.

---

## 12. Daily objectives, weekly goal and achievements

- **Daily:** three objectives a day, chosen from the date so everyone gets the same set, with no server needed. Only objectives you can do right now are rolled. Examples: perfects, stretches, Frenzies, medals, bubble pops, events, play 2 different challenges, beat a personal best, try a new Lab combination, your squishy's signature move 10–20 times, play a signature challenge, finish an expedition. Raw squeeze counts are gone.
  - Each objective pays **1 spin + 5 minutes of coins**, granted the moment it's done.
  - Missing days costs nothing, and there are no streaks.
- **Weekly:** one goal per week, seeded from the date: earn 12 medals, gain 3 mastery levels, complete 5 expeditions (once unlocked) or unlock 3 variants. It pays a **Rare+ egg + 1 spin**.
- **Welcome back:** shows **one** unfinished goal with a button that goes straight there, in this priority order: a medal you're within 15% of, an unplayed signature challenge, a squishy you can almost (or already) afford, your favourite squishy's mastery, a new challenge level. Offline coins are shown below it, and a saved expedition can be resumed.
- **Achievements:** 20 of them, from "Squeeze 1,000 times" to "Reach the Cosmic Factory". Each gives 10 golden squeezes.

---

### Squish Mastery Book (Goals → Book)
- One completion percentage across 9 sections: squishies, variants, Gold medals on levels 1–10, signature challenges, Lab recipes, pets and growth stages, factory chapters, expedition records and fully mastered squishies.
- "Next reward" always names the closest unfinished item and the work left, e.g. "Pastel Toastie (10 more squeezes)".
- Derived from the save; it adds no new save fields.

## 13. ASMR mode

Open it from any squishy's **ASMR** button in the Collection. All game UI disappears. You can:
- switch between your squishies (‹ ›)
- adjust softness
- pick one of 4 backdrops (plus each completed world's backdrop) and 3 surfaces
- choose lighting (Daylight / Warm / Night)
- turn particles on or off
- turn music on or off independently of the main setting

Coins, combo and challenges are switched off. Leave with **Done** or Esc.

---

## 14. Ads (all optional; you can always continue without one)

Every ad is a rewarded ad the player asks for. There are no interstitials.

| Placement | Reward |
|---|---|
| Welcome back | 2× offline earnings |
| Challenge results | 2× coins |
| Boosts, for 3 minutes after an event | 2× what the event earned |
| Expedition complete | 2× pet shards |
| Boosts | 2× income for 5 minutes |
| Boosts | 2× production for 5 minutes |
| Squish Wheel, when out of spins | 1 free spin (5-minute cooldown) |
| Collection | 3-minute trial of the next squishy; +100 mastery |

- **Where:** menus and result screens only, never the squeeze screen. The free choice has the same size and colour.
- **New players:** no ad options in the first 5 minutes of play.
- **Cooldown:** after any ad, every ad option hides for 90 seconds.
- **Saying no:** an offer you pass on (welcome back, challenge, expedition) stays away for 10 minutes.
- **No ads available** (blocker, portal setting, offline build): the options don't appear.

After 2 failed ad requests, or at once if CrazyGames says ads are off (as in Basic Launch), ad buttons hide for the session.

---

## 15. Onboarding and first 30 minutes

**Hints:**
1. "Tap the squishy!" (desktop adds "Space works too")
2. "Hold until it shakes, then let go!" Your first hold is practice: it waits at full charge until you let go, so it can't be missed. Your first Perfect pays ×10 and gives a free spin. The Perfect window is doubled for your first 3 Perfects.
3. **Three Perfects earn Toastie for free** (the goal card tracks "2/3 perfect releases · or 1.20K").
3. "Now drag it to stretch!" Skipped if you've already stretched.

**First-session timeline** (simulated with an active player):

| Time | Milestone |
|---|---|
| 9 s | First upgrade |
| 24 s | First machine |
| ~1 min | First Perfect and first spin |
| ~2.5 min | Toastie |
| 3–4 min | First challenge |
| ~4.5 min | Dumpling |
| After the first challenge | Pom (earned) |
| ~5 min | First optional boost appears |
| 5–20 min | Five more squishies (Jelly Bear, Axolotl, Frog, Penguin, Peach) |
| ~26–32 min | First expansion, then Squishy Lab and specializations |

---

## 16. Game feel, animation and sound

**Feedback tiers:**

| Tier | Events | Feedback |
|---|---|---|
| Small | Tap, pet poke | Light feedback |
| Medium | Hold, stretch, machine install | Bigger sound and more particles |
| Large | Perfect, golden, Frenzy, prizes | Shake, a short freeze, a musical sting, music ducking |

**Readability:**
- Payouts merge into one tally beside the toy.
- Milestone messages appear one at a time above its head.
- Particles fly away from the face.

**Animation:**
- UI motion uses a strong ease-out curve, transforms and opacity only, and reduced-motion variants.
- This round's animation audit fixed four things:

  | Fix | What changed |
  |---|---|
  | Modal entry and exit | No more overshoot bounce, and dialogs now animate out |
  | Toasts | Use transitions with an exit, instead of restarting keyframes |
  | Attention loops | No longer infinite; they run 3 times |
  | Button presses | Ease instead of snapping |

**Sound:**
- **Mix:** separate music, effects and UI volumes with a safety limiter; music ducks for big moments.
- **Adaptive music:** layers add up with combo (pad → bells → shaker → Frenzy arpeggio).
- **Variations:** never repeat back to back.
- **Material layers:** each material has release sounds as well as squeeze sounds.
- **Extras:** a hold-tension tone, a pet chirp, and a crunch for the Lab mod.

---

## 17. Settings, saving and platforms

- **Settings:**
  - Music and SFX sliders, Vibration, Reduced effects.
  - Stats, plus a **Playtest milestones** list. These are local, first-time timings (first squeeze, upgrade, perfect, machine, spin, squishy, challenge, boost, pet, variant, specialization, expansion, Lab) to compare against the design targets.
  - **Reset all progress**, behind a confirmation.
- **Save:** version 3, compact JSON, kept small. Older saves migrate field by field. Writes happen one at a time.
- **Platforms:**
  - **YouTube:** cloud save via `loadData`/`saveData`, `onPause`/`onResume`, `isAudioEnabled`, `sendScore`.
  - **CrazyGames:** Data module, `gameplayStart`/`gameplayStop`, `muteAudio`, `happytime`.
- **Bundle:** about 1.9 MB total (mostly the ten painted scenes, loaded one at a time), about 100 KB gzipped before play starts, checked by `npm run check:bundle`.

---

## 18. Developer tools

| Command | Purpose |
|---|---|
| `npm run dev` | Local play (`?fakeads=1` simulates ads) |
| `npm run build` | Builds standalone, CrazyGames and YouTube |
| `npm run check:bundle` | Platform bundle rules |
| `npm test` | 72 tests: economy, saves, eggs, wheel, challenges, dailies, Lab, specializations, variants, pet unlocks, medals, Mastery Book, expansions, worlds, legendaries |
| `npm run sim -- <taps/s> <minutes>` | First-session pacing |
| `node scripts/gestures.ts` | Gesture balance per material at early, mid and late builds |
| `node scripts/recovery.ts` | Material recovery times |
| `npm run sim:late [hours]` | Late-game pacing: four playstyle bots (active, passive, challenge, collection), goal gaps up to 4 h and the time to 10T / 100T / 1Qa |
| `npm run seed-saves` | Writes `saves/seed-10T.json`, `seed-100T.json`, `seed-1Qa.json` for playtests (load on a test port, see `saves/README.md`) |
| `npm run art` | Process `art-src` PNGs into game WebPs |
