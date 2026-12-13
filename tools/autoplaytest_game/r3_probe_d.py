import sys, time
sys.path.insert(0, "tools")
from pathlib import Path
from autoplaytest_game.r3_probe import B
d = Path("playtest/runs/r3-probes"); b = B()
b.start(seed=42, view={"w": 1216, "h": 684}); time.sleep(1.2)
b.ev("(()=>{const s=window.__squish.state;s.coins=5e5;s.runEarned=5e5;s.lifetimeEarned=5e5;s.machines.tiny=9;s.hints=3;})()"); time.sleep(1.5)
print("dialog open?", b.ev("!!document.querySelector('dialog[open]')"))
b.inp({"type": "down", "keys": ["Escape"]}); b.inp({"type": "up", "keys": ["Escape"]}); time.sleep(0.6)
b.ev("document.getElementById('tab-machines').click()"); time.sleep(0.5)
r = b.ev("(()=>{const q=document.querySelector('#list-machines .item').getBoundingClientRect();return [Math.round(q.x+q.width/2),Math.round(q.y+q.height/2)]})()")
b.shot(d / "ms0-before.png")
b.click(r[0], r[1]); time.sleep(0.12); b.shot(d / "ms1-0.12s.png"); time.sleep(0.4); b.shot(d / "ms2-0.5s.png"); time.sleep(0.8); b.shot(d / "ms3-1.3s.png")
print("tiny", b.ev("window.__squish.state.machines.tiny"))
# 25th
b.ev("window.__squish.state.machines.tiny=24"); time.sleep(0.5); b.click(r[0], r[1]); time.sleep(0.12); b.shot(d / "ms25-0.12s.png"); print("tiny", b.ev("window.__squish.state.machines.tiny"))
b.stop()
