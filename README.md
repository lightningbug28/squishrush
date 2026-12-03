# Squish Rush

A 2D squishy clicker for YouTube Playables and CrazyGames. You squeeze a soft-body toy (tap, hold or drag) to earn coins. Coins buy upgrades, machines, new squishies and factory expansions.

## Commands

```sh
npm install
npm run dev              # local play, localStorage saves (add ?fakeads=1 to simulate ads)
npm run dev:crazygames   # loads the CrazyGames SDK (runs in its "local" environment)
npm run build            # dist/standalone, dist/crazygames, dist/youtube
npm run check:bundle     # checks each build against the platform bundle rules
npm test                 # economy + save parsing tests
npm run sim              # economy pacing simulator: npm run sim -- <taps/sec> <minutes>
node scripts/gestures.ts # coins/sec per gesture per material (each material's signature move should win)
node scripts/recovery.ts # soft-body recovery time per material vs the design targets
npm run art              # art-src/*.png → public/assets/*.webp (keys out the magenta background)
```

## Layout

| Path | What it holds |
| --- | --- |
| `src/data.ts` | Every tunable: materials, squishies, upgrades, machines, pacing. Adding a squishy means adding art plus one entry here. |
| `src/economy.ts` | Pure economy math (costs, income, prestige, offline earnings). |
| `src/state.ts` | Save shape, plus a parser that repairs bad or old saves instead of crashing. |
| `src/softbody.ts` | 13×13 damped spring mesh. Fixed 240 Hz substeps, so it behaves the same at any refresh rate. |
| `src/renderer.ts` | Small WebGL renderer for the deformed textured mesh. |
| `src/faces.ts` | Code-drawn faces, one texture per expression, so the features deform with the body. |
| `src/game.ts` | Input (tap, hold, drag, multitouch, keyboard), rewards, combo, Frenzy and the frame loop. |
| `src/ui.ts` | HUD, shop panel, collection, settings and dialogs. |
| `src/platform/*` | One adapter per platform. Vite bundles only the one for the current build mode. |

## Platform notes

**YouTube Playables (`dist/youtube`)**
- The SDK loads before the game code. `firstFrameReady` fires on the boot screen and `gameReady` once the toy can be squeezed.
- Saves use `loadData`/`saveData` only. The game never saves before a successful load. Saves are under 4 KB.
- Pause and resume use `onPause`/`onResume` only, not the Page Visibility API. Audio follows `isAudioEnabled`/`onAudioEnabledChange`. There is no master mute button in the game; music and SFX sliders are allowed.
- There's a haptics toggle. Esc closes dialogs. No orientation lock, exit button or external links.
- Score sent: total squeezes, which matches the stat shown in Settings.
- Before submitting, run the YouTube Playables test suite and set up monetization in the Developer Portal.

**CrazyGames (`dist/crazygames`)**
- Uses SDK v3 with `init`. `loadingStart`/`loadingStop` wrap the boot. `gameplayStart` fires when the squish screen is active and `gameplayStop` whenever a dialog or ad is open.
- Progress is saved through the Data module. Select the Progress Save option when you submit.
- `muteAudio` overrides the in-game volume. Midgame ads are requested only after a squishy unlock or a factory expansion. Rewarded ads pay out only on `adFinished`, and after two failed requests the rewarded buttons stay hidden for the session (ads are off during Basic Launch).
- `happytime` fires on unlocks and expansions.

## Content systems

See [FEATURES.md](FEATURES.md) for the full breakdown. In short:
- `src/meta.ts`: data for challenges, mastery objectives, variants, Lab mods, chapters, Star specializations, daily objectives, events, achievements and pet growth.
- `src/progress.ts`: the rules that read that data (medals, level unlocks, seeded dailies, achievements, pet unlocks, specializations, Lab).
- `src/modes.ts`: the Squish Challenge and short-event runtime.
- `src/screens.ts`: the Goals, Lab, results, reward-choice and ASMR screens.

## Squish Wheel and pets

- **Free spins** come from the spin meter (squeezes fill it, perfects count 6x), your first perfect release, every new squishy (+1) and every factory expansion (+3). With no free spins left, there's an opt-in "Watch ad · Free spin" on a 4-minute cooldown.
- **Odds are honest.** Each slice's angle matches its probability, and the odds are listed under the wheel. Coin prizes scale with current income (CrazyGames' reward-scaling advice). Nothing can be bought, so there's no paid randomness.
- **Pets** (6, Common to Legendary) hatch from wheel eggs. You're guaranteed an Epic or better within 8 eggs and a Legendary by the 25th. Duplicates level a pet up, to Lv 5.
- **Reset all progress** is in Settings, behind a confirmation screen. Sound settings are kept.

## Ads

- Rewarded: "2× income for 5 min" in the HUD (after 40 squeezes, with a cooldown) and "double offline earnings" on the welcome-back screen. Both always offer an equal free option.
- Interstitial: after the squishy-unlock and factory-expansion screens close. Never in the first 3 minutes, and at least 3 minutes apart.

## Art

`art-src/BRIEF.md` is the image-generation brief: flat matte toy stickers, one light direction, one outline weight, no faces. `npm run art` keys out the magenta background, trims the image, puts the toy's base on a shared baseline and exports power-of-two WebP files.
