"""Round-3 viewport sweep: fresh main-screen shot + checks, then a seeded Expand-tab shot, at every CrazyGames size + phones."""
import json, sys, time
sys.path.insert(0, "tools")
from autoplaytest_game.r3_probe import B
VIEWS = [(907,510),(1216,684),(1077,606),(821,462),(1366,768),(1920,1080),(1536,864),(1280,720),(800,450),(1080,607),(390,844,1),(844,390,1),(768,1024,1)]
out = Path = None
from pathlib import Path
d = Path("playtest/runs/r3-viewports"); d.mkdir(parents=True, exist_ok=True)
b = B(); res = {}
for v in VIEWS:
    w, h = v[0], v[1]; mob = len(v) > 2
    tag = f"{w}x{h}"
    b.start(seed=5, view={"w": w, "h": h, "mobile": mob})
    time.sleep(1.5)
    b.shot(d / f"{tag}-main-fresh.png")
    x, y = b.toy()
    for _ in range(8): b.click(x, y, 40); time.sleep(0.12)
    time.sleep(2.5)
    b.shot(d / f"{tag}-main-played.png")
    # seed a mid/late save so panels, goal, expand tab, toasts have real content
    b.ev("(()=>{const s=window.__squish.state;s.coins=5e6;s.runEarned=3.2e8;s.lifetimeEarned=3.2e8;s.stars=4;s.expansions=1;s.spins=2;})()")
    time.sleep(1.2)
    b.ev("document.getElementById('tab-expand').click()")
    time.sleep(1.0)
    b.shot(d / f"{tag}-expand.png")
    info = b.ev("(()=>{const e=document.getElementById('list-expand');const r=e.getBoundingClientRect();const p=document.querySelector('.panel').getBoundingClientRect();const t=document.getElementById('tab-expand').getBoundingClientRect();const tabs=[...document.querySelectorAll('[role=tab]')].filter(x=>x.offsetParent).map(x=>{const q=x.getBoundingClientRect();return [x.id,Math.round(q.left),Math.round(q.right)]});return {vw:innerWidth,vh:innerHeight,panel:[Math.round(p.top),Math.round(p.bottom),Math.round(p.left),Math.round(p.right)],tabs, expandScroll:[e.scrollHeight,e.clientHeight]}})()")
    time.sleep(2.5)
    ck = b.checks()
    res[tag] = {"info": info, "checks": [(c["id"], c["severity"], c["msg"][:100]) for c in ck]}
    print(tag, json.dumps(res[tag]), flush=True)
json.dump(res, open(d / "views.json", "w"), indent=1)
b.stop()
