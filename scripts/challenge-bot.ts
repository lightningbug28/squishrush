// Prints each challenge's level curve: modifiers, bot mean and calibrated medals. Run: node scripts/challenge-bot.ts
import { GOOD, botMean, levelSpec } from "../src/levels.ts";
import { CHALLENGES } from "../src/meta.ts";

const levels = [1, 2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 30, 50, 100, 200];
for (const c of CHALLENGES) {
  console.log(`\n${c.name}`);
  for (const l of levels) {
    const s = levelSpec(c.id, l);
    console.log(`  L${String(l).padEnd(4)} ${String(s.secs).padStart(3)}s  diff ${s.difficulty.toFixed(2).padStart(5)}  casual ${Math.round(botMean(s)).toString().padStart(6)}  good ${Math.round(botMean(s, GOOD)).toString().padStart(6)}  medals ${s.medals.join("/").padEnd(18)} ${s.modText.join(", ")}`);
  }
}
