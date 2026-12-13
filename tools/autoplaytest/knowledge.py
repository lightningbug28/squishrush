"""What the playtester remembers between sessions (references/memory.md § Learning).

Per persona (playtest/knowledge/<persona>.json): runs, best progress, stuck/hurt/item spots,
tuned habits and tactic stats. Shared (playtest/knowledge/game.json): end reasons and measured
facts. Personas with knowledge=False never read or write any of it."""
from __future__ import annotations

import json
from pathlib import Path

from . import rl
from .config import plane


def _dir(cfg) -> Path:
    return cfg.pt / "knowledge"


def load(cfg, persona: str) -> dict:
    p = _dir(cfg) / f"{persona}.json"
    if p.exists():
        return json.loads(p.read_text(encoding="utf-8"))
    return {"runs": 0, "best": 0, "stuck_spots": [], "hurt_spots": [], "item_spots": [], "habits": {}, "tactics": {},
            "q": {}, "blocked": {}, "recover": {}, "history": [], "rl": {}}


def load_game(cfg) -> dict:
    p = _dir(cfg) / "game.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"sessions": 0, "ends": {}, "facts": {}}


def merge_spot(spots: list, x: float, z: float, cap: int = 80) -> None:
    for s in spots:
        if abs(s[0] - x) < 10 and abs(s[1] - z) < 10:
            s[2] += 1
            return
    spots.append([round(x), round(z), 1])
    spots.sort(key=lambda s: -s[2])
    del spots[cap:]


def apply(persona, k: dict) -> None:
    for key, v in (k.get("habits") or {}).items():
        if hasattr(persona, key):
            setattr(persona, key, v)


def learn(cfg, session) -> None:
    """Called at the end of every session."""
    r = session.result
    d = _dir(cfg)
    d.mkdir(parents=True, exist_ok=True)
    g = load_game(cfg)
    g["sessions"] += 1
    reason = (r.end.split(":")[0] if r.end else "unknown")[:60]
    g["ends"][reason] = g["ends"].get(reason, 0) + 1
    for k, v in session.facts.items():
        g["facts"][k] = v
    (d / "game.json").write_text(json.dumps(g, indent=2), encoding="utf-8")
    p = session.p
    if not p.knowledge:
        return
    # the brain's own copy: it already holds this session's wall map and recovery stats
    k = session.brain.knowledge or load(cfg, p.name)
    for key, v in load(cfg, "\0").items():
        k.setdefault(key, v)
    k["runs"] += 1
    k["best"] = max(k["best"], r.progress)
    axes = cfg["axes"]
    for f in r.failures:
        pos = plane((f.get("ctx") or {}).get("pos"), axes)
        if pos and "stuck" in f["id"]:
            merge_spot(k["stuck_spots"], *pos)
    for u in r.unfair:
        pos = plane(u.get("pos"), axes)
        if pos:
            merge_spot(k["hurt_spots"], *pos)
    for pos in session.pickup_spots:
        merge_spot(k["item_spots"], *pos)
    # reinforcement learning (rl.py): Q from this session's transitions, the learning curve, rules
    ret = round(sum(t["r"] for t in session.transitions), 3)
    frozen = getattr(session, "frozen", False)
    if not frozen:
        rl.update(k, session.transitions)
    k.setdefault("history", []).append({"session": session.id, "return": ret, "progress": r.progress,
                                        "seconds": r.seconds, "steps": r.steps, "frozen": frozen})
    del k["history"][:-300]
    retired = rl.score_rules(cfg, p.name, session.brain.policy.rules_on, ret)
    if retired:
        session.log("  rules retired (they lowered the return): " + ", ".join(retired))
    if frozen:  # the baseline run leaves the learned state alone
        (d / f"{p.name}.json").write_text(json.dumps(k, indent=1), encoding="utf-8")
        return
    t = k["tactics"].setdefault(session.brain.tactic, [0, 0.0])
    t[0] += 1
    t[1] += float(r.progress) + 0.001 * r.seconds  # progress first, then how long it lasted
    # habit tuning, bounded: died with a vital low -> act on it earlier next time; unfair hits -> flee earlier
    h = k["habits"]
    if session.died_low:
        h["vital_margin"] = min(0.7, h.get("vital_margin", p.vital_margin) + 0.05)
    if r.unfair:
        h["flee_at"] = min(40, h.get("flee_at", p.flee_at) + 2)
    (d / f"{p.name}.json").write_text(json.dumps(k, indent=1), encoding="utf-8")
