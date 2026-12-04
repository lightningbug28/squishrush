# Squishy Clicker: scene backgrounds and UI icons (UI refresh)

Reference for mood, palette and composition only: the mockup PNG named in the task. Open it and look at it first. Do not copy its text or UI.

## Hard rules (every image)
- Drawn like a hand-inked 2D picture book / animation background: flat gouache shapes, exactly 2–3 tones per material, hard cel edges. One light source: sun from the TOP LEFT.
- NO gloss, plastic or wax surfaces, specular hotspots, rim light, bloom, glow, god rays, lens flare, floating sparkles or particles, airbrush gradients, 3D-render look or photoreal texture.
- Colours cheerful but not oversaturated; a clear accent colour and quiet supporting colours rather than everything equally bright.
- One consistent line weight. No double, fuzzy or broken outlines.
- Purposeful detail only: few, large, readable shapes with slight hand-made asymmetry. No random ornaments, no repeated texture, nothing floating or merging with its neighbour. Correct, consistent perspective.
- No text, letters, numbers, logos, UI, borders, watermark.

## Scenes
Game backgrounds. NO characters, animals or faces anywhere. The player's toy (about 45% of the image height) stands in the middle on a flat "mat", so the centre behind it must be calm and lower in contrast: put interest at the left and right edges and the top.
The mat is the stage: its centre is at 50% of the width. Ground fills the lower 45% of the image. Foreground plants or props only in the two bottom corners.
- LANDSCAPE: 1536x1024, mat centre at about 72% of the height.
- PORTRAIT: 1024x1536, the SAME place, redrawn for a tall frame, mat centre at about 62% of the height; keep the landmark objects visible near the edges.

| id | Place | Mat |
|---|---|---|
| toyShop | Spring meadow: big cherry-blossom tree on the left with one hanging paper lantern, small thatched cottage with a water wheel, short waterfall and pond on the right, soft hills, blue sky, simple rainbow | pink-and-cream gingham picnic blanket |
| candyland | Candy valley: lollipop trees left, gingerbread house with icing roof right, pale pink hills, strawberry-milk stream, peach-pink sky | large round biscuit with pale icing |
| ocean | Sunlit shallow sea floor: tall coral and kelp left, a shell cottage with round window right, teal water fading lighter upward, a few large plain bubbles near the edges | big flat scallop shell on pale sand |
| cosmic | Small friendly lilac planet surface: rounded crystal rocks left, a dome observatory with telescope right, deep periwinkle sky with a few simple stars and one large ringed planet high up | smooth flat pale round stone disc |
| dreamland | Cloud kingdom at dawn: cloud tree with a hanging crescent moon left, a small pillow-like castle tower right, lavender and peach sky, rolling cloud ground | patchwork quilt in soft pastels |

## WIDE landscapes (final desktop version, `<id>_wide.png`, 1536x1024)
A UI panel covers the right 30% of the screen, so recompose the existing landscape of the same place:
- The mat is centred at 42% of the width and 74% of the height, about 48% of the image wide.
- The left landmark (tree / lollipops / coral / crystals / cloud tree) stays at the far left, 0–22%.
- The right landmark (cottage with wheel and waterfall / gingerbread house / shell cottage / observatory / castle tower) sits between 57% and 71% of the width, its base at about 52% of the height, smaller so it fits.
- From 72% to 100%: only quiet continuation of sky and ground, no landmark.
- Foreground plants or props in the bottom-left and bottom-right corners.

## Props sheet (`props.png`, 1024x1024, flat #00FF00 background, no green in the props, so carrot leaves are teal-blue-green #2f8f86)
Strict 4x4 grid, only the first 10 cells used, one object per cell, no faces, same outline as the icon sheets:
carrot lying down; star-shaped biscuit; wrapped candy; pink gumdrop | orange starfish; white pearl in a small shell; lilac crystal; small yellow toy comet | blue pillow; yellow crescent-moon biscuit
