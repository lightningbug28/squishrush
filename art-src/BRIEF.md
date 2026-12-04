# Squishy Clicker art brief (for image generation)

Generate each image with your image generation tool and save the PNG into this `art-src/` folder with the exact filename given. One image per file. Do not edit any other files.

## Shared style (every image)

- Flat 2D toy illustration, like a printed vinyl sticker of a real squishy toy. Matte, soft, slightly powdery surface.
- Exactly three tones per material: one base color, one shadow tone (bottom-right, a cooler darker shift of the base), one small soft highlight tone (top-left). Hard-edged cel shapes, no airbrushing, no smooth gradients.
- Light comes from the top-left in every image. No rim light, no glow, no bloom, no specular hotspots, no glossy reflections, no sparkles, no particles.
- One clean outline, the same weight on every image (about 1.5% of the image width), a darker, desaturated version of the base color (not black). No double outlines.
- Front view, centered, the object fills about 80% of the frame, with simple, readable silhouette that is identifiable when shrunk to 48 px.
- IMPORTANT: NO FACE. No eyes, no mouth, no blush, no expression. The face is added later by code. Leave the front surface clean and flat-shaded where a face would go.
- Background: perfectly flat solid #FF00FF magenta (or true transparency if your tool supports it). No ground shadow, no floor, no scenery, no text, no watermark, no border.
- Square 1024x1024.
- Palette: soft pastels, each toy clearly different in hue from the others. Not oversaturated.
- Shapes should feel hand-designed and slightly imperfect (gentle asymmetry), not perfectly mirrored or vector-perfect.

## Squishies (save as squishy_<id>.png)

1. `squishy_bunny.png` — Mochi Bunny. A round, slightly wide mochi blob with two short rounded bunny ears on top, one ear tilted. Base: warm off-white with a faint pink tint. Inner ears soft pink.
2. `squishy_toast.png` — Toastie. A thick slice of bread toy, classic toast silhouette (domed top, square bottom). Crust a warm golden brown band around the edge; inner face pale cream.
3. `squishy_jellybear.png` — Jelly Bear. A chubby gummy-bear body seen from the front (round head merged with a round belly, two small round ears, stubby arms and feet). Translucent-looking mint green done with flat tones only (a slightly lighter inner area), no gloss.
4. `squishy_frog.png` — Bouncy Frog. A squat round frog blob with two round eye-bump domes on top (the domes are plain, NO eyes drawn in them), tiny front feet at the bottom. Base: soft sage/lime green, pale yellow-green belly patch.
5. `squishy_peach.png` — Peach. A round peach with a gentle vertical crease line, a short brown stem and one green leaf on top. Base: soft peach-orange blending in two flat steps to pinkish on one side.
6. `squishy_cat.png` — Sleepy Cat. A loaf-shaped cat (cat loaf: rounded rectangle body, two triangular ears, tail curled around the bottom-front). Base: lavender grey, slightly darker stripes on the forehead area only near the ears.
7. `squishy_boba.png` — Boba. A short rounded milk-tea cup toy with a domed lid and a fat straw, dark tapioca pearls visible at the bottom inside the cup. Tea color: warm light caramel; lid pale; straw soft pink.
8. `squishy_donut.png` — Donut. A thick ring donut seen from the front at a slight top angle so the hole is visible. Strawberry pink frosting with a wavy drip edge over a golden dough base, a few flat rectangular sprinkles in 3 muted colors (no more than 12 sprinkles).

## Machines (save as machine_<id>.png, same shared style, also no faces)

9. `machine_tiny.png` — Tiny Squeezer: a small hand-cranked clamp press on a wooden base, pastel blue metal.
10. `machine_hand.png` — Mechanical Hand: a small robotic hand on an arm, mid-squeeze pose, pastel mint metal, 4 clearly separated fingers and a thumb.
11. `machine_roller.png` — Squish Roller: two horizontal rubber rollers on a small stand with a crank, pastel yellow.
12. `machine_press.png` — Squish Press: a chunky vertical hydraulic press with a flat plate, pastel lilac.
13. `machine_conveyor.png` — Toy Conveyor: a short conveyor belt segment carrying two small plain pastel blobs, pastel peach frame.
14. `machine_factory.png` — Mini Factory: a tiny cute factory building with one chimney and a round window, pastel pink walls, soft teal roof.

## Icon

15. `coin.png` — Squish Coin: a round coin seen from the front with a simple embossed squishy-blob symbol in the middle, warm butter-yellow with a darker gold edge ring. Same flat three-tone style, no shine streaks.

When finished, list the saved files with their sizes.
