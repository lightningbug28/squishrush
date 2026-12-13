"""Batch report: sessions, failures, unfair hits, balance, boring areas, content reach, route
overlap, heatmap. Telemetry conventions (references/interface.md): samples carry `pos` and any
numeric vitals; events carry `kind` (hurt {dmg}, death {cause}, pickup {item}, capture, phase {name})
and `pos`. The start oracle may list `content`: [[x, y, z, label], ...] (or `loot`)."""
from __future__ import annotations

import json
import math
import time
from collections import Counter, defaultdict
from pathlib import Path

from .bugs import link, notes_dir, signature
from .config import plane


def load_run(d: Path) -> dict:
    out = {"dir": d, "samples": [], "events": [], "result": {}, "start": {}}
    tel = d / "telemetry.jsonl"
    if tel.exists():
        for line in tel.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue
            (out["samples"] if r.get("type") == "sample" else out["events"]).append(r)
    for key, name in (("result", "result.json"), ("start", "oracle_start.json")):
        if (d / name).exists():
            out[key] = json.loads((d / name).read_text(encoding="utf-8")) or {}
    return out


def reports_dir(cfg) -> Path:
    return notes_dir(cfg) / "Reports"


def heatmap(cfg, runs: list[dict], out: Path) -> bool:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return False
    ext, cs, axes = cfg["extent"], cfg["cell"], cfg["axes"]
    n, px = ext * 2 // cs, 6
    counts = Counter()
    for r in runs:
        for s in r["samples"]:
            p = plane(s.get("pos"), axes)
            if p:
                counts[(math.floor(p[0] / cs), math.floor(p[1] / cs))] += 1
    img = Image.new("RGB", (n * px, n * px), (14, 18, 24))
    dr = ImageDraw.Draw(img)
    top = max(counts.values()) if counts else 1
    for (cx, cz), c in counts.items():
        x, y = cx + n // 2, cz + n // 2
        if 0 <= x < n and 0 <= y < n:
            f = math.log1p(c) / math.log1p(top)
            dr.rectangle([x * px, y * px, x * px + px - 1, y * px + px - 1], fill=(int(40 + 215 * f), int(60 + 170 * f * f), int(120 * (1 - f) + 30)))

    def at(p):
        return ((p[0] + ext) / cs * px, (p[1] + ext) / cs * px)

    for name, xy in (cfg.get("landmarks") or {}).items():
        u, v = at(xy)
        dr.rectangle([u - 3, v - 3, u + 3, v + 3], outline=(230, 230, 230))
        dr.text((u + 5, v - 6), name, fill=(200, 200, 200))
    marks = {"hurt": ((230, 50, 40), 3), "death": ((255, 255, 255), 5), "pickup": ((80, 220, 100), 2), "capture": ((240, 60, 240), 5)}
    for r in runs:
        for e in r["events"]:
            p = plane(e.get("pos"), axes)
            if p and e.get("kind") in marks:
                (col, rad), (u, v) = marks[e["kind"]], at(p)
                dr.ellipse([u - rad, v - rad, u + rad, v + rad], fill=col)
        for uf in r["result"].get("unfair", []):
            p = plane(uf.get("pos"), axes)
            if p:
                u, v = at(p)
                dr.ellipse([u - 7, v - 7, u + 7, v + 7], outline=(255, 150, 0), width=2)
        for f in r["result"].get("failures", []):
            p = plane((f.get("ctx") or {}).get("pos"), axes)
            if p:
                u, v = at(p)
                dr.line([u - 4, v - 4, u + 4, v + 4], fill=(255, 230, 0), width=2)
                dr.line([u - 4, v + 4, u + 4, v - 4], fill=(255, 230, 0), width=2)
    dr.text((6, 6), "time spent (blue->yellow)  red=hurt  white=death  green=pickup  magenta=captured  orange=unfair  X=failure", fill=(220, 220, 220))
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out)
    return True


def analyse(cfg, runs: list[dict]) -> dict:
    axes, macro = cfg["axes"], cfg["cell"] * 4
    a = {"sessions": [], "boring": [], "routes": None, "unfair": [], "failures": [], "reach": None, "cold": [], "vitals": {}}
    dwell, eventful, routes = Counter(), set(), []
    content_total, content_reached = 0, 0
    cold = Counter()
    visited_all = set()
    for r in runs:
        res, smp, evs = r["result"], r["samples"], r["events"]
        cells = set()
        for s in smp:
            p = plane(s.get("pos"), axes)
            if not p:
                continue
            m = (math.floor(p[0] / macro), math.floor(p[1] / macro))
            dwell[m] += 1
            cells.add(m)
        visited_all |= cells
        for e in evs:
            p = plane(e.get("pos"), axes)
            if p and e.get("kind") in ("hurt", "pickup", "death", "capture"):
                eventful.add((math.floor(p[0] / macro), math.floor(p[1] / macro)))
        routes.append((res.get("seed"), cells))
        vit = defaultdict(list)
        for s in smp:
            for k, v in (s.get("vitals") or {}).items():
                if isinstance(v, (int, float)):
                    vit[k].append(v)
        deaths = [e.get("cause") or "?" for e in evs if e.get("kind") == "death"]
        a["sessions"].append({
            "persona": res.get("persona"), "seed": res.get("seed"), "tactic": res.get("tactic"), "progress": res.get("progress"),
            "seconds": res.get("seconds"), "steps": res.get("steps"), "end": res.get("end"),
            "pickups": sum(1 for e in evs if e.get("kind") == "pickup"),
            "damage": round(sum(e.get("dmg", 0) for e in evs if e.get("kind") == "hurt"), 1),
            "deaths": deaths, "regions": len(cells),
            "vitals_min": {k: min(v) for k, v in vit.items()},
        })
        a["unfair"] += [dict(u, session=res.get("session")) for u in res.get("unfair", [])]
        a["failures"] += [dict(f, session=res.get("session")) for f in res.get("failures", [])]
        content = (r["start"] or {}).get("content") or (r["start"] or {}).get("loot") or []
        near = {(math.floor(p[0] / 12), math.floor(p[1] / 12)) for s in smp if (p := plane(s.get("pos"), axes))}
        for c in content:
            p = plane(c, axes)
            if not p:
                continue
            content_total += 1
            k = (math.floor(p[0] / 12), math.floor(p[1] / 12))
            if any((k[0] + dx, k[1] + dz) in near for dx in (-1, 0, 1) for dz in (-1, 0, 1)):
                content_reached += 1
            else:
                cold[(math.floor(p[0] / 64), math.floor(p[1] / 64))] += 1
    if content_total:
        a["reach"] = [content_reached, content_total]
        big = {(math.floor(m[0] * macro / 64), math.floor(m[1] * macro / 64)) for m in visited_all}
        a["cold"] = [{"region": [x * 64 + 32, z * 64 + 32], "content": n} for (x, z), n in cold.most_common() if (x, z) not in big][:6]
    a["boring"] = [{"region": [m[0] * macro + macro // 2, m[1] * macro + macro // 2], "seconds": n}
                   for m, n in dwell.most_common() if m not in eventful and n >= 20][:8]
    sims = [len(r1 & r2) / len(r1 | r2) for i, (s1, r1) in enumerate(routes) for s2, r2 in routes[i + 1:] if s1 != s2 and r1 and r2]
    a["routes"] = round(sum(sims) / len(sims), 2) if sims else None
    return a


def build(cfg, dirs: list[Path] | None = None, last: int = 20) -> Path:
    runs_dir = cfg.pt / "runs"
    dirs = dirs or sorted(d for d in runs_dir.glob("*") if (d / "result.json").exists())[-last:]
    runs = [load_run(Path(d)) for d in dirs]
    stamp = time.strftime("%Y-%m-%d %H%M")
    rdir = reports_dir(cfg)
    img = rdir / "assets" / f"heatmap-{stamp.replace(' ', '-')}.png"
    has_img = heatmap(cfg, runs, img)
    a = analyse(cfg, runs)
    wl = cfg["store"].get("wikilinks")
    esc = lambda v: str(v).replace("|", "/")
    L = ["---", "tags: [playtest, report]", "---", f"# Playtest report {stamp}", "", f"{len(runs)} session(s) of {cfg['game']}.", ""]
    if has_img:
        L += [f"![[{img.name}]]" if wl else f"![heatmap](assets/{img.name})", ""]
    L += ["## Sessions", "", f"| Persona | Seed | Tactic | {cfg['progress']} | Time | Pickups | Damage | Regions | End |", "|---|---|---|---|---|---|---|---|---|"]
    for s in a["sessions"]:
        L.append(f"| {s['persona']} | {s['seed']} | {s['tactic']} | {s['progress']} | {s['seconds']}s | {s['pickups']} | {s['damage']} | {s['regions']} | {esc(s['end'])} |")
    L += ["", "## Failures", ""]
    L += [f"- **{f.get('severity')}** `{f['id']}`: {f.get('msg')} → {link(cfg, 'BUG-' + signature(f))} ({f['session']})" for f in a["failures"]] or ["- none"]
    L += ["", "## Unfair encounters", "Damage with no threat in view and no warning sound in the 3 s before.", ""]
    L += [f"- {u.get('what')} at {u.get('pos')} (-{u.get('lost')}) in {u['session']}" for u in a["unfair"]] or ["- none"]
    L += ["", "## Balance", ""]
    for s in a["sessions"]:
        vm = ", ".join(f"{k} {v}" for k, v in s["vitals_min"].items() if not k.endswith("Max"))
        L.append(f"- {s['persona']}: deaths {s['deaths'] or 'none'}; lowest vitals: {vm or 'n/a'}")
    L += ["", "## Boring areas", "Regions with long dwell where nothing happened.", ""]
    L += [f"- around {b['region']}: {b['seconds']} samples" for b in a["boring"]] or ["- none"]
    L += ["", "## Content reach", ""]
    if a["reach"]:
        L.append(f"- {a['reach'][0]} of {a['reach'][1]} content points came within reach ({round(100 * a['reach'][0] / a['reach'][1])}%).")
        L += [f"- never entered: region around {c['region']} with {c['content']} points" for c in a["cold"]]
    else:
        L.append("- the start oracle lists no `content`")
    L += ["", "## Repetitive routes", ""]
    L.append(f"- Average overlap of visited regions across different seeds: **{a['routes']}** (1.0 = identical)." if a["routes"] is not None else "- needs two sessions on different seeds")
    from . import feel as _feel
    L += _feel.section([r["dir"] for r in runs], cfg.pt / "knowledge")
    L += ["", "## Learning curve", "Return is the shaped per-step reward summed over a session (rl.py). Frozen runs play the "
          "scripted brain with no learned values on the same kind of seeds: the learned policy should beat them.", "",
          "| Persona | Learning sessions | Return first 5 -> last 5 | Progress first 5 -> last 5 | Frozen return (n) | States | Known walls |",
          "|---|---|---|---|---|---|---|"]
    from . import learn as _learn, rl as _rl
    for kf in sorted((cfg.pt / "knowledge").glob("*.json")):
        if kf.stem in ("game", "rules", "feel"):
            continue
        c = _rl.curve(json.loads(kf.read_text(encoding="utf-8")))
        if c["sessions"] or c["frozen_n"]:
            L.append(f"| {kf.stem} | {c['sessions']} | {c['first']} -> {c['last']} | {c['progress_first']} -> {c['progress_last']} | "
                     f"{c['frozen']} ({c['frozen_n']}) | {c['states']} | {c['walls']} |")
    rules = _rl.load_rules(cfg)
    if rules:
        L += ["", "Reflection rules: " + "; ".join(f"{r['id']} {r.get('status', 'active')} (effect {r.get('effect', '?')})" for r in rules)]
    L += ["", "## What the playtester learned", "(filled in by the agent after reading this report; see knowledge/game.md)", "",
          "## Proposed fixes awaiting approval", "(filled in by the agent; nothing is applied without the user's yes)", ""]
    rdir.mkdir(parents=True, exist_ok=True)
    note = rdir / f"Playtest {stamp}.md"
    note.write_text("\n".join(L), encoding="utf-8")
    (cfg.pt / "store").mkdir(parents=True, exist_ok=True)
    (cfg.pt / "store" / "latest_analysis.json").write_text(json.dumps({"note": str(note), "heatmap": str(img) if has_img else None, **a}, indent=2, default=str), encoding="utf-8")
    return note
