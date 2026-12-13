"""Round-3 targeted probes (changes 1,2,3,4,6,7,10,11). Seeded state via eval is marked [seeded]."""
import json, sys, time
sys.path.insert(0, "tools")
from pathlib import Path
from autoplaytest_game.r3_probe import B
d = Path("playtest/runs/r3-probes"); d.mkdir(parents=True, exist_ok=True)
b = B(); out = {}
G = "(()=>{const g=document.getElementById('guide');return g?{hidden:g.hidden,cls:g.className,label:g.textContent.trim()}:null})()"
S = "(()=>{const s=window.__squish.state;return {hints:s.hints,perfects:s.perfects,sq:s.totalSqueezes,coins:s.coins,life:s.lifetimeEarned}})()"
def view(w=1216, h=684, seed=21, **kw):
    b.start(seed=seed, view={"w": w, "h": h}, **kw); time.sleep(1.2)
# ---- 1 guide ----
view()
rec = {}
rec["t0"] = b.ev(G); b.shot(d / "g1-tap.png")
x, y = b.toy()
b.inp({"type": "press", "x": x, "y": y}); time.sleep(0.25); rec["pressed"] = b.ev(G); b.inp({"type": "release"})
for i in range(3): b.click(x, y, 40); time.sleep(0.15)
rec["after3taps"] = {"g": b.ev(G), "s": b.ev(S)}
t0 = time.time(); shown = None
while time.time() - t0 < 4:
    g = b.ev(G)
    if not g["hidden"]: shown = round(time.time() - t0, 2); break
    time.sleep(0.1)
rec["guide_reappear_s_after_last_tap"] = shown; rec["g_hold"] = b.ev(G); b.shot(d / "g2-hold.png")
b.inp({"type": "press", "x": x, "y": y}); time.sleep(0.4); rec["g_during_press"] = b.ev(G)
b.shot(d / "g3-ring-0.4s.png"); time.sleep(0.35); b.shot(d / "g3-ring-0.75s.png"); time.sleep(0.3); b.shot(d / "g3-ring-1.05s.png")
time.sleep(0.4); b.shot(d / "g3-ring-1.45s.png"); b.inp({"type": "release"})
time.sleep(0.25); b.shot(d / "g4-first-perfect-0.25s.png"); rec["after_first_release"] = b.ev(S)
time.sleep(0.5); b.shot(d / "g4-first-perfect-0.75s.png")
time.sleep(2.0); rec["after_release_2.5s"] = {"g": b.ev(G), "s": b.ev(S)}; b.shot(d / "g5-drag.png")
b.inp({"type": "drag", "x": x, "y": y, "dx": 120, "dy": -50, "ms": 500, "hold": 200}); time.sleep(0.5)
rec["after_drag"] = {"g": b.ev(G), "s": b.ev(S)}; time.sleep(2.2); rec["g_final"] = b.ev(G)
rec["goal_text"] = b.ev("document.getElementById('goal').innerText.replace(/\\s+/g,' ')")
rec["goal_html_len"] = b.ev("document.querySelectorAll('#goal svg, #goal img, #goal .sil, #goal canvas').length")
rec["hint_text"] = b.ev("document.getElementById('hint').textContent")
out["1_guide"] = rec; print(json.dumps(rec), flush=True)
# ---- 3 mashing ----
view(seed=22); x, y = b.toy()
b.ev("window.__squish.state.perfects=1;window.__squish.state.hints=2")
def rate_test(r, secs=6):
    s0 = b.ev(S); n = 0; t0 = time.time(); nxt = t0
    while time.time() - t0 < secs:
        b.click(x, y, 20); n += 1; nxt += 1 / r; dl = nxt - time.time()
        if dl > 0: time.sleep(dl)
    s1 = b.ev(S); el = time.time() - t0
    return {"rate_target": r, "taps": n, "secs": round(el, 1), "actual_rate": round(n / el, 1), "squeezes": s1["sq"] - s0["sq"], "coins_per_s": round((s1["life"] - s0["life"]) / el, 2)}
mash = []
for r in (3, 5, 6, 8, 10, 13):
    mash.append(rate_test(r)); print(mash[-1], flush=True)
    if r == 13: b.shot(d / "m1-mash13.png")
    time.sleep(1.5)
out["3_mash_rates"] = mash
# ---- 4 machine milestone [seeded] ----
view(seed=23)
b.ev("(()=>{const s=window.__squish.state;s.coins=5e5;s.runEarned=5e5;s.lifetimeEarned=5e5;s.perfects=3;s.hints=3;s.machines.tiny=9;})()"); time.sleep(1.0)
b.ev("document.getElementById('tab-machines').click()"); time.sleep(0.6)
b.shot(d / "ms0-before.png")
row = b.ev("(()=>{const r=document.querySelector('#list-machines button, #list-machines .item');const q=r.getBoundingClientRect();return [Math.round(q.x+q.width/2),Math.round(q.y+q.height/2)]})()")
b.click(row[0], row[1]); time.sleep(0.12); b.shot(d / "ms1-after-0.12s.png"); time.sleep(0.4); b.shot(d / "ms2-after-0.5s.png")
out["4_machines"] = b.ev("window.__squish.state.machines.tiny"); print("tiny", out["4_machines"], flush=True)
# ---- 6 backdrop close ----
b.ev("window.__squish.state.perfects=3"); 
res = {}
for dlg, btn in (("collectionDlg", "collectionBtn"), ("settingsDlg", "settingsBtn"), ("goalsDlg", "goalsBtn")):
    try:
        b.ev(f"document.getElementById('{btn}').click()"); time.sleep(0.7)
        opened = b.ev(f"document.getElementById('{dlg}').open")
        b.click(4, 4); time.sleep(0.6)
        res[dlg] = {"opened": opened, "open_after_backdrop_click": b.ev(f"document.getElementById('{dlg}').open")}
        if res[dlg]["open_after_backdrop_click"]: b.inp({"type": "down", "keys": ["Escape"]}); b.inp({"type": "up", "keys": ["Escape"]}); time.sleep(0.4)
    except Exception as e:
        res[dlg] = str(e)
out["6_backdrop"] = res; print(res, flush=True)
# ---- 7 gem naming ----
txt = {}
for dlg, btn in (("collectionDlg", "collectionBtn"), ("settingsDlg", "settingsBtn"), ("goalsDlg", "goalsBtn"), ("hubDlg", "hubBtn")):
    try:
        b.ev(f"document.getElementById('{btn}').click()"); time.sleep(0.6)
        txt[dlg] = b.ev(f"document.getElementById('{dlg}').innerText.match(/[^.\\n]*(star|gem)[^.\\n]*/gi)")
        b.ev(f"document.getElementById('{dlg}').close()"); time.sleep(0.2)
    except Exception as e: txt[dlg] = str(e)
txt["page"] = b.ev("document.body.innerText.match(/[^.\\n]*(star)[^.\\n]*/gi)")
out["7_gem_text"] = txt; print(txt, flush=True)
# ---- 10 wheel dialog [seeded] ----
for (w, h, tag) in ((1216, 684, "1216"), (907, 510, "907"), (390, 844, "390")):
    view(w, h, seed=24)
    b.ev("(()=>{const s=window.__squish.state;s.spins=3;s.perfects=3;s.hints=3;s.coins=2000;s.lifetimeEarned=2000;})()"); time.sleep(1.0)
    b.ev("document.getElementById('spinBtn').click()"); time.sleep(0.9); b.shot(d / f"w-{tag}.png")
    if tag == "1216":
        out["10_wheel_dialog_text"] = b.ev("document.getElementById('wheelDlg').innerText.replace(/\\s+/g,' ')")
        print(out["10_wheel_dialog_text"], flush=True)
json.dump(out, open(d / "probe_a.json", "w"), indent=1)
b.stop()
