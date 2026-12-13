"""Round-3: loading screen frames. init_js defers the boot screen's fade (class 'out') to 3.2 s so the hop/blink can be photographed."""
import sys, threading, time
sys.path.insert(0, "tools")
from pathlib import Path
from autoplaytest_game.r3_probe import B
d = Path("playtest/runs/r3-probes"); b = B()
js = "(()=>{const t0=performance.now();const add=DOMTokenList.prototype.add;DOMTokenList.prototype.add=function(...a){const bt=document.getElementById('boot');if(bt&&this===bt.classList&&a.includes('out')&&performance.now()-t0<3200){const s=this;setTimeout(()=>add.apply(s,a),3200-(performance.now()-t0));return;}return add.apply(this,a);};})()"
res = {}
th = threading.Thread(target=lambda: res.update(b.start(seed=51, view={"w": 1216, "h": 684}, init_js=js)))
th.start(); t0 = time.time(); i = 0
while th.is_alive() or i < 3:
    try:
        r = b.call("screenshot", timeout=10)
        if r.get("png"):
            import base64; (d / f"boot-{i:02d}.png").write_bytes(base64.b64decode(r["png"])); print(i, round(time.time() - t0, 2), flush=True); i += 1
    except Exception as e: print("err", e)
    time.sleep(0.12)
    if i > 25: break
print(res)
b.stop()
