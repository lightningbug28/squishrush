# Notes: quick challenge-focused playtest (390×844, test port 5176, fresh save)

Input: real DOM pointer events on the stage (`#fx`) with human timing (holds released 0.15–0.35 s after the charge; reaction 250–400 ms), pane visible, rAF at 60 fps. Inputs reach the "registered" and "effect" levels; "feel" is judged from screenshots and timing.

## First impressions (black-box, written before any white-box look)
- 0:00 The hint "Tap the squishy!" is clear. After 5 taps it says "Hold until it shakes, then let go!".
- 0:08 Three perfect holds earn Toastie. The unlock dialog offers "Squeeze it!" and a pink primary button, "Signature challenge" (Toast Rise, 35 s, "Clear it for the Pastel look").
  - The game's first challenge invite comes 8 s into the game, before I've seen any coins grow or opened a menu. The pink button pulls the eye. It's exciting but early: I don't yet know what a "signature challenge" or "Pastel look" is.

## Feature map
| Feature | Status |
|---|---|
| Onboarding hints → Toastie by perfects | confirmed |
| Signature offer on unlock | confirmed (dialog) |
