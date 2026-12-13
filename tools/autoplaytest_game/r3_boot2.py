import sys, time
sys.path.insert(0, "tools")
from pathlib import Path
from autoplaytest_game.r3_probe import B
d = Path("playtest/runs/r3-probes"); b = B()
b.start(seed=52, view={"w": 1216, "h": 684}); time.sleep(1)
print(b.ev("(async()=>{const t=await (await fetch('/index.html')).text();const doc=new DOMParser().parseFromString(t,'text/html');const el=doc.getElementById('boot');if(!el)return 'no boot';document.body.appendChild(document.importNode(el,true));return el.outerHTML.length})()"))
t0 = time.time()
for i in range(9):
    b.shot(d / f"bootclone-{i}.png"); print(i, round(time.time() - t0, 2)); time.sleep(0.1)
print(b.ev("document.getElementById('boot').innerText"))
b.stop()
