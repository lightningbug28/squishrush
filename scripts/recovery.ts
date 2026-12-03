// Measures how each material recovers after a full squeeze, against the design-doc targets.
// "settle" = last moment any vertex is still more than 5% of the peak displacement away from rest.
// Run: node scripts/recovery.ts
import { MATERIALS, type MaterialId } from "../src/data.ts";
import { GRID, SoftBody } from "../src/softbody.ts";

const target: Record<MaterialId, string> = { mochi: "0.3–0.5s soft bounce", foam: "1.5–3s slow rise", jelly: "0.5–0.8s, several wobbles", rubber: "0.2–0.3s strong recoil" };
const topCentre = (Math.floor(GRID / 2)) * 2 + 1;
for (const id of Object.keys(MATERIALS) as MaterialId[]) {
  const b = new SoftBody(MATERIALS[id]);
  b.touches.set(1, { x: 0, y: 0.2, press: 1, dx: 0, dy: 0, weights: null });
  for (let t = 0; t < 0.6; t += 1 / 60) b.update(1 / 60);
  const peak = b.maxDisplacement();
  b.touches.delete(1);
  let settled = 0, crossings = 0, prev = 0;
  for (let t = 0; t < 5; t += 1 / 240) {
    b.update(1 / 240);
    if (b.maxDisplacement() > peak * 0.05) settled = t;
    const s = Math.sign(b.pos[topCentre] - b.rest[topCentre]);
    if (prev && s && s !== prev) crossings++;
    if (s) prev = s;
  }
  console.log(`${id.padEnd(7)} settle=${settled.toFixed(2)}s  zero-crossings=${crossings}   target ${target[id]}`);
}
