import json, sys, time
sys.path.insert(0, "tools")
from pathlib import Path
from autoplaytest_game.r3_probe import B
d = Path("playtest/runs/r3-probes"); b = B(); out = {}
# mash callout [seeded: perfects=1 so the callout may show]
b.start(seed=41, view={"w": 1216, "h": 684}); time.sleep(1.2); x, y = b.toy()
b.ev("(()=>{const s=window.__squish.state;s.perfects=1;s.hints=3;})()")
t0 = time.time(); nxt = t0; n = 0; k = 0
while time.time() - t0 < 5:
    b.click(x, y, 20); n += 1; nxt += 1 / 13; dl = nxt - time.time()
    if dl > 0: time.sleep(dl)
    if n % 13 == 6 and k < 6: b.shot(d / f"mash-callout-{k}.png"); k += 1
out["callout_in_dom?"] = "see mash-callout shots"
# machines milestone [seeded]
b.start(seed=42, view={"w": 1216, "h": 684}); time.sleep(1.2)
b.ev("(()=>{const s=window.__squish.state;s.coins=5e5;s.runEarned=5e5;s.lifetimeEarned=5e5;s.perfects=3;s.hints=3;s.machines.tiny=9;s.settings.buyAmount=1;})()"); time.sleep(1.0)
b.ev("document.getElementById('tab-machines').click()"); time.sleep(0.5)
b.ev("document.querySelector('#buyAmount') && 1")
rows = b.ev("[...document.querySelectorAll('#list-machines > *')].slice(0,3).map(e=>({tag:e.tagName,cls:e.className,txt:e.innerText.replace(/\\s+/g,' ').slice(0,60),r:(()=>{const q=e.getBoundingClientRect();return [Math.round(q.x+q.width/2),Math.round(q.y+q.height/2)]})()}))")
print(rows)
r = rows[0]["r"]
b.click(r[0], r[1]); time.sleep(0.1); b.shot(d / "ms1-0.1s.png"); time.sleep(0.35); b.shot(d / "ms2-0.45s.png")
print("tiny", b.ev("window.__squish.state.machines.tiny"))
# wheel odds details
b.start(seed=43, view={"w": 1216, "h": 684}); time.sleep(1.2)
b.ev("(()=>{const s=window.__squish.state;s.spins=2;s.perfects=3;s.hints=3;})()"); time.sleep(0.8)
b.ev("document.getElementById('spinBtn').click()"); time.sleep(0.8)
b.ev("document.querySelector('#wheelDlg summary').click()"); time.sleep(0.5)
b.shot(d / "wheel-odds-open.png")
print(b.ev("document.getElementById('wheelOdds').innerText.replace(/\\s+/g,' ')"))
b.stop()
