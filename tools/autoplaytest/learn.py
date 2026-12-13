"""Learning tools (references/learning-plan.md).

    python -m autoplaytest.learn status            learning curve, states, walls, rules per persona
    python -m autoplaytest.learn refit [persona]   rebuild Q from every stored run (experience replay),
                                                   e.g. after changing reward weights or features
    python -m autoplaytest.learn rules             reflection rules with their measured effect
All take --config (default playtest/config.json).
"""
from __future__ import annotations

import argparse
import json

from . import knowledge, rl
from .config import load


def transitions_for(cfg, persona: str) -> list[list[dict]]:
    runs = []
    for d in sorted((cfg.pt / "runs").glob(f"*-{persona}-*")):
        f = d / "transitions.jsonl"
        res = d / "result.json"
        if not f.exists():
            continue
        if res.exists() and json.loads(res.read_text(encoding="utf-8")).get("frozen"):
            continue
        rows = [json.loads(line) for line in f.read_text(encoding="utf-8").splitlines() if line.strip()]
        run, term = [], 0.0
        for row in rows:
            if "terminal" in row:
                term = row["terminal"]
            elif "s" in row:
                run.append(row)
        if run:
            run[-1] = {**run[-1], "r": run[-1]["r"] + term}
            runs.append(run)
    return runs


def refit(cfg, persona: str) -> str:
    k = knowledge.load(cfg, persona)
    runs = transitions_for(cfg, persona)
    k["q"] = {}
    k.setdefault("rl", {}).pop("ret_scale", None)
    for run in runs:
        rl.update(k, run)
    (cfg.pt / "knowledge" / f"{persona}.json").write_text(json.dumps(k, indent=1), encoding="utf-8")
    return f"{persona}: refit Q from {len(runs)} runs, {sum(len(r) for r in runs)} decisions, {len(k['q'])} states"


def status(cfg) -> str:
    out = []
    for f in sorted((cfg.pt / "knowledge").glob("*.json")):
        if f.stem in ("game", "rules"):
            continue
        k = json.loads(f.read_text(encoding="utf-8"))
        c = rl.curve(k)
        out.append(f"{f.stem}: {c['sessions']} learning sessions, return {c['first']} -> {c['last']} (first/last 5), "
                   f"progress {c['progress_first']} -> {c['progress_last']}; frozen baseline {c['frozen']} over {c['frozen_n']}; "
                   f"{c['states']} states, {c['walls']} known walls")
    return "\n".join(out) or "no knowledge yet"


def main() -> None:
    ap = argparse.ArgumentParser(prog="autoplaytest.learn")
    ap.add_argument("mode", choices=["status", "refit", "rules"])
    ap.add_argument("persona", nargs="?")
    ap.add_argument("--config")
    a = ap.parse_args()
    cfg = load(a.config)
    if a.mode == "status":
        print(status(cfg))
    elif a.mode == "refit":
        personas = [a.persona] if a.persona else [p for p in cfg["personas"] if p not in ("beginner", "chaos")]
        for p in personas:
            print(refit(cfg, p))
    else:
        for r in rl.load_rules(cfg):
            print(f"{r['id']} [{r.get('status', 'active')}] when {r.get('when')} prefer {r.get('prefer')} "
                  f"(+{r.get('bonus', 0.5)}): effect {r.get('effect', 'not enough data')}, stats {r.get('stats', {})}")


if __name__ == "__main__":
    main()
