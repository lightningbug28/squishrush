"""Regression scenarios (playtest/regressions/*.json) and replay of captured failures.
Setup commands are allowed here only: a regression checks one known, fixed bug."""
from __future__ import annotations

import json
import operator
import time
from pathlib import Path

from .adapter import AdapterError
from .config import dig

OPS = {"in": lambda a, b: a in b, "<": operator.lt, "<=": operator.le, ">": operator.gt, ">=": operator.ge, "==": operator.eq, "!=": operator.ne}


def _obs(a) -> dict:
    o = dict(a.server("observe").get("obs") or {})
    try:
        o.update(a.client("observe").get("obs") or {})
    except AdapterError:
        pass
    return o


def run_scenario(a, sc: dict) -> tuple[bool, list[str]]:
    a.launch()
    a.wait_ready()
    a.server("reset")
    try:
        a.client("reset")
    except AdapterError:
        pass
    r = a.server("start", {"seed": sc.get("seed", 4242), **sc.get("start", {})})
    if not r.get("ok"):
        return False, [f"start failed: {r}"]
    time.sleep(sc.get("settle", 2))
    for step in sc.get("setup", []):
        res = a.server(step["cmd"], {k: v for k, v in step.items() if k not in ("cmd", "wait")})
        if not res.get("ok"):
            return False, [f"setup {step} failed: {res}"]
        time.sleep(step.get("wait", 0.3))
    for side in ("server", "client"):  # setup noise is not the bug under test
        try:
            a.call("checks", {}, side)
        except AdapterError:
            pass
    for st in sc.get("steps", []):
        if st["do"] == "aim":  # turn to the nearest seen threat, as a player lines up a shot
            seen = _obs(a).get("threats") or []
            if seen:
                a.look(seen[0].get("bearing", 0), seen[0].get("pitch", 0))
        else:
            a.act(st, _obs(a) if st["do"] == "fire" else {})
        time.sleep(0.1)
    time.sleep(sc.get("after", 1.0))
    checks = []
    for side in ("server", "client"):
        try:
            checks += a.call("checks", {}, side).get("checks") or []
        except AdapterError:
            pass
    problems = []
    for e in sc.get("expect", []):
        k = e["kind"]
        if k == "no_checks":
            bad = [c for c in checks if not e.get("ids") or c["id"] in e["ids"]]
            if bad:
                problems.append("checks fired: " + ", ".join(f"{c['id']} ({c.get('msg')})" for c in bad))
        elif k == "no_errors":
            bad = [c for c in checks if c.get("severity") == "error"]
            if bad:
                problems.append("errors: " + ", ".join(str(c.get("msg"))[:120] for c in bad))
        else:
            src = a.server("oracle").get("oracle") if k == "oracle" else _obs(a)
            got = dig(src, e["path"])
            try:
                ok = got is not None and OPS[e["op"]](got, e["value"])
            except TypeError:
                ok = False
            if not ok:
                problems.append(f"{k}.{e['path']} = {got!r}, expected {e['op']} {e['value']!r}")
    return not problems, problems


def run_all(cfg, a, log=print) -> bool:
    files = sorted((cfg.pt / "regressions").glob("*.json"))
    if not files:
        log("no scenarios in playtest/regressions/")
        return True
    results = []
    for f in files:
        sc = json.loads(f.read_text(encoding="utf-8"))
        try:
            ok, probs = run_scenario(a, sc)
        except AdapterError as e:
            ok, probs = False, [f"harness: {e}"]
        results.append({"id": sc["id"], "bug": sc.get("bug"), "ok": ok, "problems": probs})
        log(f"  {'PASS' if ok else 'FAIL'} {sc['id']}" + ("" if ok else ": " + "; ".join(probs)))
        a.stop()
    (cfg.pt / "regression-latest.json").write_text(json.dumps({"when": time.strftime("%Y-%m-%d %H:%M"), "results": results}, indent=2), encoding="utf-8")
    passed = sum(r["ok"] for r in results)
    log(f"regression: {passed}/{len(results)} passed")
    return passed == len(results)


def replay(a, repro_path: str, log=print) -> bool:
    repro = json.loads(Path(repro_path).read_text(encoding="utf-8"))
    sc = {"id": "replay " + repro["check"], "seed": repro["seed"], "start": repro.get("start", {}),
          "steps": [{k: v for k, v in x.items() if k not in ("t", "why")} for x in repro["actions"]],
          "expect": [{"kind": "no_checks", "ids": [repro["check"]]}]}
    ok, probs = run_scenario(a, sc)
    log(("not reproduced" if ok else "REPRODUCED: " + "; ".join(probs)))
    return not ok
