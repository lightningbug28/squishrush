# Playtest: Squish Rush (quick, 2026-12-02 18:26)

Target: http://localhost:5176 (test port, fresh save) · Platform: web (TypeScript + WebGL, Vite) · Method: built-in browser pane at 390×844, real DOM pointer events with human timing, pane visible (rAF at 60 fps) · Budget used: ~24 actions, 3 screenshots, ~15 min
Focus: do players retry challenges; are higher endless levels fair; do signature challenges and expeditions read clearly · Lens weighting: game (engagement and functional QA high, feel high, accessibility low-medium)

## Executive summary
The new challenge systems all work end to end with real input: the signature offer, Toast Rise, the Perfect Rush ladder L1–6 and Bubble Burst L5 and L12, with no console errors. The problem is the retry loop the sprint was meant to create: **a competent player never retries**. Every run was a first-try Gold (11 of 11), usually by 1.4–2.7× the Gold target, and Perfect Rush's Gold target actually falls from 1,960 at L2 to 1,150 at L6 while the levels get harder. The cause is calibration: levels are scaled from the first-timer level-1 targets by a pessimistic bot, so the difficulty a good player feels never rises above "easy". Fix the medal calibration first; everything else is polish.

## Scorecard
| Area | Grade | Why (evidence) |
|---|---|---|
| Functionality | Good | All challenge paths ran with real input; 0 console errors on the clean page |
| Usability | Good | Clear HUD cues (READY/WAIT, modifier list, stepper); signature offer comes very early (U2) |
| Visual polish | Good | Results and offer dialogs are clean at 390×844 |
| Responsiveness | Not tested | No input-latency measurement in quick mode |
| Engagement | Poor (for the focus) | 11/11 first-try Golds → no retries, no near-miss moments (F1, F2) |
| Accessibility | Not tested | Decoy cross mark seen in the previous session only |
| Overall experience | Fair | Content is there; challenge tension isn't |

## Coverage
- Tested (confirmed, real input): onboarding → Toastie by perfects (8 s); signature offer in the unlock dialog; Toast Rise signature run (READY/WAIT cue, early taps); Perfect Rush L1 (with practice) through L6; Bubble Burst L5 and L12 (decoy, golden, split, tiny bubbles); results screen copy; Retry button presence.
- Inferred only: Stretch Master and Sprint endless levels (checked with scripted events earlier this session, not with human timing in this run); expedition flow (fully exercised earlier this session with scripted events).
- Not tested: input latency/feel numbers; Silver-after-3-tries unlock in the UI (never reached Silver-only, since every run was Gold); keyboard-only play.
- **Dev hook disclosed:** Bubble Burst L5 and L12 were unlocked by writing best scores into `__squish.state.ch` (an existing dev global); the runs themselves used real input.
- **Instrument error, not a bug:** my first Bubble Burst run popped only 5 of 50 taps because my driver sent stage-relative coordinates as page coordinates. After the fix, 48 of 55 taps popped. It isn't reported as a game bug.
- Capability: functional QA full; engagement full (scores and outcomes); feel partial (screenshots, no latency); accessibility none.

## Critical bugs
### B1 · Medal targets don't track difficulty; Gold targets fall on harder levels — Confirmed bug · Severity High · Confidence High
- **What happens:** for Perfect Rush, the Gold target goes 1,500 (L1), 1,960 (L2), 1,700 (L3), 1,240 (L4), 1,450 (L5), 1,150 (L6). A human-timed player (release 0.12–0.48 s after the charge) scored 2,050, 2,099, 3,608, 2,030, 3,920 and 1,619: every level was a first-try Gold. In Bubble Burst, L5 scored 15.2K against a 12K Gold and L12 scored 74.8K against 30K.
- **Expected:** later levels need a better performance; Gold should take a few tries for a good player (the roadmap's "Gold ≈ 90% of a good run").
- **Repro:** fresh save → earn Toastie → Goals → Perfect Rush → play each level with consistent ~0.3 s releases (reproduced on 6/6 levels, then 2 Bubble Burst levels).
- **Likely cause (white-box):** `src/levels.ts:343` `calibrate()` scales the playtested *first-timer* level-1 targets by `botMean(level)/botMean(1)`. The bot is much worse than a competent human at the very things the modifiers change (`src/levels.ts:242` success `0.93·√window − 0.9·jitter`; `:252` rise jitter), so its score drops on harder levels and drags the targets down. Meanwhile, level points (+15%/level) and quadratic streak multipliers inflate a good human's score.

## UX and design problems
### U1 · After a Gold with nothing left to chase, "Retry" is still the primary button — Usability issue · Impact M · Effort S
- **Observation:** the Toast Rise result shows "Gold medal!", a red "Gold!" line, then a pink primary **Retry** next to **Return to squishy** (`shot-02-signature-gold.jpg`). The same happens on level Golds, where the next level is already open.
- **Why it hurts:** the big button invites repeating a solved run instead of the natural next step (the next level, or back to the toy). The "Gold!" line repeats the title.
- **Suggestion:** after a Gold, make the primary button "Play level N+1" (or "Back to squishy" for signature runs) and keep Retry secondary. Replace the redundant "Gold!" with the next goal ("Level 7 is open: unsteady shake").

### U2 · The first challenge invite arrives 8 seconds into the game — Design critique · Impact M · Effort S
- **Observation:** three perfect holds earn Toastie at 0:08, and the unlock dialog's pink primary button is "Signature challenge" ("Clear it for the Pastel look", `shot-01-signature-offer.jpg`) before the player has seen coins grow, a menu or the word "challenge".
- **Why it hurts:** it splits the very first session between learning the core squeeze and a mode with its own rules; "Pastel look" means nothing yet.
- **Suggestion:** for the first earned squishy, keep "Squeeze it!" as the primary button and surface Toast Rise later (e.g. from the return goal or the first time the Goals tab opens). Keep the offer for later unlocks.

### U3 · Signature runs pay a large share of the next squishy very early — Design critique · Impact M · Effort S
- **Observation:** the first Toast Rise Gold at 0:47 paid **+1.00K coins** plus the Pastel look and a spin, when the next squishy (Dumpling) costs 4.00K: a quarter of the next purchase, at a point where coins are 167.
- **Why it hurts:** with B1 making Gold easy, signature runs become a dominant early coin source and skip the first purchase beats.
- **Suggestion:** cap signature coin rewards at the Bronze rate (`src/economy.ts:167`, medal index) or pay Pastel + spin only.

## Feel and enjoyability
- **Time to first meaningful interaction:** under 1 s (first tap). First perfect release within ~2 s of the hold hint, and Toastie at 8 s. The opening is quick and clear.
- **Challenge tension:** there are no near-misses. No result screen showed "You were N% from…"; every one showed "Gold!". The streak multiplier means a steady player snowballs, so 30 s runs end far above the targets. The ladder from L1 to L6 took about 3.5 minutes of play with zero retries: momentum without stakes. This is where an engaged player would get bored; a first-timer may still find L1 hard, which is what the playtested L1 targets were tuned for.
- **Readability:** Perfect Rise's READY/WAIT marker and HUD line were followed without hesitation, the modifier list on the Goals card and HUD tells you what changed, and decoys were mostly avoided (6 of 64 bubbles at L5, 0 at L12).

## Highest-impact improvements
| # | Change | Why | Impact | Effort | Refs |
|---|---|---|---|---|---|
| 1 | Recalibrate medals: from level 2 on, take each level's targets from a **stronger bot's absolute score** (Bronze ≈ 50%, Silver ≈ 75%, Gold ≈ 90–95% of a good run) and never let a target drop below the previous level's | Restores retries and makes "harder" levels read as harder | High | M | B1 |
| 2 ★ | Make the targets nondecreasing level to level (`max(previous, calibrated)`) as a stopgap | Removes the visible "Gold went down" oddity in minutes | Med | S | B1 |
| 3 ★ | After Gold, primary button = "Play level N+1"; drop the duplicate "Gold!" line | Turns the result into forward momentum | Med | S | U1 |
| 4 ★ | Cap signature-run coins at the Bronze rate | Keeps the early economy intact | Med | S | U3 |
| 5 | Delay the first signature offer until after the first purchase or the first Goals visit | Protects the first-session learning curve | Med | S | U2 |

## Hypotheses to validate
- H1: a real first-time player on L1 (not this steady scripted player) lands around Bronze/Silver, so L1 tuning is right and only L2+ is off. Confirm with a human playtest or a "novice" bot (0.3–0.7 s releases, 20% early taps).
- H2: Stretch Master and Sprint endless levels have the same calibration gap. Confirm by running the same human-timed driver on them.

## Confidence and limitations
Scores come from a scripted human model with consistent reaction times (stated above), driving the real input path at 60 fps; actual players vary more. B1's root cause comes from reading source (white-box) after the black-box runs. Feel and latency were not measured.

## Open issues
| ID | Title | Type | Severity |
|---|---|---|---|
| B1 | Medal targets don't track difficulty; Gold falls on harder levels | Confirmed bug | High |
| U1 | Retry stays primary after a Gold | Usability issue | Medium |
| U2 | First challenge invite at 8 s | Design critique | Medium |
| U3 | Signature runs pay 25% of the next squishy early | Design critique | Medium |
| H1 | L1 tuning right for novices | Hypothesis | — |
| H2 | Same gap in Stretch Master / Sprint | Hypothesis | — |
