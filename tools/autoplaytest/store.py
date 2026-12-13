"""Render the persistent playtest log as one self-contained HTML page (playtest/artifact/index.html)
for publishing as a Claude artifact when the project has no notes vault or tracker.
The page is always regenerated from local files, so nothing is lost between publishes.

    python -m autoplaytest.store artifact [--config playtest/config.json]
"""
from __future__ import annotations

import argparse
import base64
import html
import json
from pathlib import Path

from . import bugs
from .config import load

CSS = """
:root{color-scheme:light dark;--bg:#fbfbfa;--fg:#1d1f21;--mute:#6b6f74;--line:#e3e3e0;--card:#fff;
--crit:#c4352b;--maj:#c27a12;--min:#5b6b7a;--ok:#2f7d4f}
@media (prefers-color-scheme:dark){:root{--bg:#141618;--fg:#e8e8e6;--mute:#9aa0a6;--line:#2a2d31;--card:#1b1e21}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:1040px;margin:0 auto;padding:32px 20px 64px}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:36px 0 10px}
.mute{color:var(--mute)}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--mute);font-weight:600}code{font:13px ui-monospace,Consolas,monospace}.sev{font-weight:600}.critical{color:var(--crit)}.major{color:var(--maj)}.minor{color:var(--min)}
.fixed{color:var(--ok)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.stat{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px}.stat b{display:block;font-size:22px}
img{max-width:100%;border-radius:8px;border:1px solid var(--line)}pre{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px;overflow:auto;font-size:13px;white-space:pre-wrap}
details{margin:6px 0}summary{cursor:pointer}
"""


def render(cfg) -> Path:
    bugs.sync_status(cfg)
    db = bugs.load_db(cfg)["bugs"]
    rows = sorted(db.items(), key=lambda kv: (bugs.ORDER.get(kv[1]["severity"], 3), -kv[1]["count"]))
    an_p = cfg.pt / "store" / "latest_analysis.json"
    an = json.loads(an_p.read_text(encoding="utf-8")) if an_p.exists() else {}
    kdir = cfg.pt / "knowledge"
    e = html.escape
    open_n = sum(1 for _, b in rows if b["status"] in ("open", "regressed"))
    crit = sum(1 for _, b in rows if b["severity"] == "critical" and b["status"] != "fixed")
    out = [f"<!DOCTYPE html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
           f"<title>{e(cfg['game'])} Playtest Log</title><style>{CSS}</style></head><body><main>",
           f"<h1>{e(cfg['game'])} playtest log</h1><p class=mute>Written by the autonomous playtester. Fixes are proposed here, never applied without approval.</p>",
           "<div class=grid>",
           f"<div class=stat><b>{open_n}</b>open bugs</div><div class=stat><b>{crit}</b>critical</div>",
           f"<div class=stat><b>{len(an.get('sessions', []))}</b>sessions in last report</div>",
           f"<div class=stat><b>{len(an.get('unfair', []))}</b>unfair hits</div></div>",
           "<h2>Bugs</h2><table><tr><th>Bug</th><th>Severity</th><th>Status</th><th>Count</th><th>Last seen</th><th>Reproduce</th></tr>"]
    for sig, b in rows:
        out.append(f"<tr><td><code>{e(b['id'])}</code><br><span class=mute>{e(str(b.get('msg') or ''))}</span></td>"
                   f"<td class='sev {b['severity']}'>{b['severity']}</td><td class='{b['status']}'>{b['status']}</td><td>{b['count']}</td>"
                   f"<td>{e(b['last_seen'])}</td><td><code>{e(b.get('replay', ''))}</code></td></tr>")
    if not rows:
        out.append("<tr><td colspan=6 class=mute>No bugs filed yet.</td></tr>")
    out.append("</table>")
    if an:
        out.append("<h2>Latest batch</h2><table><tr><th>Persona</th><th>Seed</th><th>Tactic</th><th>Progress</th><th>Time</th><th>Pickups</th><th>End</th></tr>")
        for s in an.get("sessions", []):
            out.append(f"<tr><td>{e(str(s['persona']))}</td><td>{s['seed']}</td><td>{e(str(s.get('tactic')))}</td><td>{s['progress']}</td>"
                       f"<td>{s['seconds']}s</td><td>{s['pickups']}</td><td>{e(str(s['end']))}</td></tr>")
        out.append("</table>")
        if an.get("heatmap") and Path(an["heatmap"]).exists():
            b64 = base64.b64encode(Path(an["heatmap"]).read_bytes()).decode()
            out.append(f"<h2>Heatmap</h2><img alt='Where the playtesters spent time, with hurt, pickup and failure markers' src='data:image/png;base64,{b64}'>")
        if an.get("reach"):
            r = an["reach"]
            out.append(f"<p>Content reached: {r[0]} of {r[1]} ({round(100 * r[0] / max(1, r[1]))}%). Route overlap across seeds: {an.get('routes')}.</p>")
        note = Path(an.get("note", ""))
        if note.exists():
            out.append(f"<details><summary>Full report text</summary><pre>{e(note.read_text(encoding='utf-8'))}</pre></details>")
    gm = kdir / "game.md"
    if gm.exists():
        out.append(f"<h2>Game model</h2><pre>{e(gm.read_text(encoding='utf-8'))}</pre>")
    if kdir.exists():
        out.append("<h2>What each persona has learned</h2>")
        for f in sorted(kdir.glob("*.json")):
            out.append(f"<details><summary>{e(f.stem)}</summary><pre>{e(f.read_text(encoding='utf-8'))}</pre></details>")
    out.append("</main></body></html>")
    dest = cfg.pt / "artifact" / "index.html"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text("\n".join(out), encoding="utf-8")
    return dest


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=["artifact"])
    ap.add_argument("--config")
    args = ap.parse_args()
    cfg = load(args.config)
    print(render(cfg))
    print("artifact slug:", cfg.get("artifact_slug") or "(none yet: publish, then save the slug with config.save_key)")
