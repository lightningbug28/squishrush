// Coins per real second for each gesture on each material (playtest F1).
// Each material's signature move should win clearly; otherwise players ignore material differences.
// Assumes: rapid taps at 5/s, hold cycle = charge time + 0.25s, stretch cycle 0.75s at ~85% stretch,
// "risen" taps limited by the foam's measured recovery after a tap. Combo effects excluded (same for all).
// Run: node scripts/gestures.ts
import { MATERIALS, TUNING, type MaterialId } from "../src/data.ts";
import { SoftBody } from "../src/softbody.ts";

function riseTime(id: MaterialId): number {
  const b = new SoftBody(MATERIALS[id]);
  b.touches.set(1, { x: 0, y: 0.2, press: 0.6, dx: 0, dy: 0, weights: null });
  for (let t = 0; t < 0.075; t += 1 / 240) b.update(1 / 240);
  b.touches.delete(1);
  let t = 0;
  for (; t < 6; t += 1 / 240) {
    b.update(1 / 240);
    if (b.maxDisplacement() < 0.05) break;
  }
  return t + 0.075;
}

const perfect = 3; // base perfect multiplier (Signature Move only boosts the signature gesture)
for (const id of Object.keys(MATERIALS) as MaterialId[]) {
  const m = MATERIALS[id].moves;
  const rates: Record<string, number> = {
    tap: 5 * m.tap,
    perfectHold: ((1 + 2.5) * perfect * m.hold) / (TUNING.holdChargeTime + 0.25),
    stretch: ((1 + 3 * 0.85) * m.stretch) / 0.75,
  };
  if (m.risen > 1) rates.risenTap = m.risen / riseTime(id);
  const sorted = Object.entries(rates).sort((a, b) => b[1] - a[1]);
  const lead = sorted[0][1] / sorted[1][1];
  console.log(`${id.padEnd(7)} best=${sorted[0][0].padEnd(11)} lead ×${lead.toFixed(2)}   ` + sorted.map(([k, v]) => `${k} ${v.toFixed(2)}`).join("  "));
}

// Full-build check (design review §10): mid-game upgrades and the strongest gesture-specific bonuses.
const builds = [{ name: "early", lvl: 0 }, { name: "mid (Signature Move 10)", lvl: 10 }, { name: "late (Signature Move 25)", lvl: 25 }];
for (const b of builds) {
  console.log(`\n${b.name}`);
  for (const id of Object.keys(MATERIALS) as MaterialId[]) {
    const m = MATERIALS[id].moves;
    const mat = MATERIALS[id];
    const sig = (g: string) => (mat.sig === "all" ? 1 + 0.125 * b.lvl : mat.sig === g ? 1 + 0.25 * b.lvl : 1);
    const rates: Record<string, number> = {
      tap: 5 * m.tap * sig("tap"),
      perfectHold: ((1 + 2.5) * 3 * m.hold * sig("perfect")) / (TUNING.holdChargeTime + 0.25),
      stretch: ((1 + 3 * 0.85) * m.stretch * sig("stretch")) / 0.75,
    };
    // Slime: holding the stretch for 2 s multiplies the payout.
    if (mat.stretchHold) rates.stretchHold2s = ((1 + 3 * 0.85) * m.stretch * (1 + 2 * mat.stretchHold) * sig("stretch")) / 2.75;
    if (m.risen > 1) rates.risenTap = (m.risen * sig("risen")) / riseTime(id);
    const sorted = Object.entries(rates).sort((a, c) => c[1] - a[1]);
    console.log(`  ${id.padEnd(7)} best=${sorted[0][0].padEnd(11)} ` + sorted.map(([k, v]) => `${k} ${v.toFixed(1)}`).join("  "));
  }
}
