import sys, time, json
sys.path.insert(0, "tools")
from autoplaytest_game.r3_probe import B
b = B()
for hz in (60, 144, 240):
    b.start(seed=61, view={"w": 1216, "h": 684}, raf_hz=hz); time.sleep(1)
    b.ev("(()=>{const s=window.__squish.state;s.machines.tiny=30;s.machines.hand=10;})()"); time.sleep(0.5)
    c0 = b.ev("window.__squish.state.coins"); p0 = b.ev("window.__squish.state.playSecs"); t0 = time.time()
    # one perfect hold, measure release timing result
    x, y = b.toy(); b.inp({"type": "press", "x": x, "y": y}); time.sleep(1.3); b.inp({"type": "release"})
    time.sleep(18.5)
    c1 = b.ev("window.__squish.state.coins"); p1 = b.ev("window.__squish.state.playSecs"); el = time.time() - t0
    print(json.dumps({"hz": hz, "wall_s": round(el, 1), "game_s": round(p1 - p0, 1), "coins_delta": round(c1 - c0, 1), "perfects": b.ev("window.__squish.state.perfects"), "rafHz": b.ev("window.__rafHz"), "rate": b.ev("document.getElementById('rate').textContent")}), flush=True)
b.stop()
