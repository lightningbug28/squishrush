"""Round-3: memory-foam probe (change 8) and loading screen frames (change 11). [seeded] state via eval."""
import json, sys, time
sys.path.insert(0, "tools")
from pathlib import Path
from autoplaytest_game.r3_probe import B
d = Path("playtest/runs/r3-probes"); d.mkdir(parents=True, exist_ok=True)
b = B(); out = {}
def trial(sq, tag):
    b.start(seed=31, view={"w": 1216, "h": 684}); time.sleep(1.2)
    b.ev(f"(()=>{{const s=window.__squish.state;s.coins=1e6;s.owned=['bunny','toast','capybara','cat'];s.machines.tiny=30;s.machines.hand=20;s.machines.roller=10;s.settings.auto=true;s.perfects=3;s.hints=3;}})()")
    b.ev(f"window.__squish.game.equip('{sq}', true)"); time.sleep(2.0)
    # sample the softbody displacement for 20 s while nothing touches the toy
    xs = []
    t0 = time.time()
    while time.time() - t0 < 20:
        xs.append(b.ev("window.__squish.game.body.maxDisplacement()")); time.sleep(0.05)
    nz = sum(1 for v in xs if v > 0.02)
    out[tag] = {"squishy": sq, "samples": len(xs), "max_disp": round(max(xs), 3), "mean": round(sum(xs) / len(xs), 4), "frac_samples_pressed_gt_0.02": round(nz / len(xs), 3),
                "auto": b.ev("window.__squish.state.settings.auto"), "equipped": b.ev("window.__squish.game.squishy.id"), "rate": b.ev("document.getElementById('rate').textContent")}
    print(tag, out[tag], flush=True); b.shot(d / f"foam-{tag}.png")
trial("bunny", "mochi_with_machines_auto")
trial("toast", "toastie_with_machines_auto")
trial("capybara", "capybara_with_machines_auto")
# loading screen: reload and shoot frames as fast as possible
b.start(seed=32, view={"w": 1216, "h": 684}); time.sleep(1)
try: b.call("eval", {"expr": "setTimeout(()=>location.reload(),30);1"}, timeout=5)
except Exception as e: print(e)
for i in range(8):
    try: b.shot(d / f"boot-{i}.png"); print("boot shot", i, time.time(), flush=True)
    except Exception as e: print("shot fail", e); break
json.dump(out, open(d / "probe_b.json", "w"), indent=1)
b.stop()
