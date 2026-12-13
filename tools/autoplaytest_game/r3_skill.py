"""Round-3 skill test: toy input only, same seed/view/duration, compare lifetimeEarned.
python -X utf8 tools/autoplaytest_game/r3_skill.py <player> [seconds] [rate]   player: perfect|mash|random"""
import json, random, sys, time
sys.path.insert(0, "tools")
from autoplaytest_game.r3_probe import B

player = sys.argv[1]; secs = float(sys.argv[2]) if len(sys.argv) > 2 else 150; rate = float(sys.argv[3]) if len(sys.argv) > 3 else 13
b = B()
print(b.start(seed=11, view={"w": 1216, "h": 684}))
time.sleep(1.5)
rng = random.Random(7)
x, y = b.toy()
t0 = time.time(); n = 0; nxt = t0; last_toy = t0
def clear_dialog():
    """A player closes whatever popped up (Toastie earned, etc.) before squeezing again."""
    if b.ev("!!document.querySelector('dialog[open]')"):
        b.inp({"type": "down", "keys": ["Escape"]}); b.inp({"type": "up", "keys": ["Escape"]}); time.sleep(0.5)
        if b.ev("!!document.querySelector('dialog[open]')"):
            r = b.ev("(()=>{const d=document.querySelector('dialog[open]');const bt=[...d.querySelectorAll('button')].filter(x=>x.offsetParent);const q=bt.length?bt[bt.length-1].getBoundingClientRect():null;return q?[q.x+q.width/2,q.y+q.height/2]:null})()")
            if r: b.click(r[0], r[1]); time.sleep(0.5)
        return True
    return False
dlgs = 0
while time.time() - t0 < secs:
    if n % 8 == 0 and clear_dialog(): dlgs += 1
    if time.time() - last_toy > 10:
        try:
            x, y = b.toy()
        except Exception: pass
        last_toy = time.time()
    if player == "perfect":
        b.inp({"type": "press", "x": x, "y": y}); time.sleep(1.25); b.inp({"type": "release"}); time.sleep(0.15); n += 1
    elif player == "mash":
        b.inp({"type": "click", "x": x + rng.uniform(-15, 15), "y": y + rng.uniform(-15, 15), "ms": 25}); n += 1
        nxt += 1 / rate; d = nxt - time.time()
        if d > 0: time.sleep(d)
    else:
        r = rng.random()
        if r < 0.5: b.inp({"type": "click", "x": x + rng.uniform(-60, 60), "y": y + rng.uniform(-60, 60), "ms": 50}); time.sleep(rng.uniform(0.05, 0.4))
        elif r < 0.75: b.inp({"type": "drag", "x": x, "y": y, "dx": rng.randint(-150, 150), "dy": rng.randint(-100, 100), "ms": rng.randint(100, 600)}); time.sleep(0.1)
        else: b.inp({"type": "press", "x": x, "y": y}); time.sleep(rng.uniform(0.1, 2.0)); b.inp({"type": "release"})
        n += 1
st = b.ev("(()=>{const s=window.__squish.state;return {life:s.lifetimeEarned,coins:s.coins,perfects:s.perfects,squeezes:s.totalSqueezes,hints:s.hints,owned:s.owned.length}})()")
print(json.dumps({"player": player, "rate": rate, "secs": secs, "actions": n, "dialogs_closed": dlgs, **st}))
b.stop()
