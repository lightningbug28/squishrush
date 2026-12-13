"""CLI.

    python -m autoplaytest.run quick [--persona explorer] [--seed N] [--minutes 4] [--max-progress 1]
    python -m autoplaytest.run thorough [--seed N] [--minutes 6]     every configured persona, one seed
    python -m autoplaytest.run overnight --hours 8                   random personas and seeds
    python -m autoplaytest.run regression                            playtest/regressions/*.json
    python -m autoplaytest.run replay <bundle>/repro.json
    python -m autoplaytest.run report [--last 20]
    python -m autoplaytest.run quick --frozen ...                     baseline: the scripted brain, no learning
    python -m autoplaytest.run abtest --persona explorer --sessions 6 learned vs frozen on the same seeds
All take --config (default playtest/config.json) and --start '{"class": "Diver"}' for extra start args.
Parallel: run several processes, each with its own --config whose adapter points at its own game instance.
"""
from __future__ import annotations

import argparse
import json
import random
import time

from . import regress, report
from .config import load
from .session import Session


def main() -> None:
    ap = argparse.ArgumentParser(prog="autoplaytest")
    ap.add_argument("mode", choices=["quick", "thorough", "overnight", "regression", "replay", "report", "abtest"])
    ap.add_argument("target", nargs="?")
    ap.add_argument("--config")
    ap.add_argument("--persona", default="explorer")
    ap.add_argument("--seed", type=int)
    ap.add_argument("--minutes", type=float, default=4)
    ap.add_argument("--hours", type=float, default=8)
    ap.add_argument("--max-progress", type=float)
    ap.add_argument("--start", default="{}")
    ap.add_argument("--last", type=int, default=20)
    ap.add_argument("--no-stop", action="store_true")
    ap.add_argument("--frozen", action="store_true", help="play the scripted brain without learned values (baseline)")
    ap.add_argument("--sessions", type=int, default=6, help="abtest: seeds to play (each twice)")
    args = ap.parse_args()
    cfg = load(args.config)
    if args.mode == "report":
        print(report.build(cfg, last=args.last))
        return
    adapter = cfg.obj("adapter")(**cfg.get("adapter_args", {}))
    start = json.loads(args.start)
    stamp = lambda *m: print(time.strftime("%H:%M:%S"), *m, flush=True)
    dirs = []
    try:
        if args.mode == "regression":
            ok = regress.run_all(cfg, adapter, stamp)
            raise SystemExit(0 if ok else 1)
        if args.mode == "replay":
            regress.replay(adapter, args.target, stamp)
            return
        seed = args.seed if args.seed is not None else random.randrange(1, 1_000_000)
        if args.mode == "quick":
            plan = [(args.persona, seed)]
        elif args.mode == "thorough":
            plan = [(p, seed) for p in cfg["personas"]]
        elif args.mode == "abtest":
            rng0 = random.Random(seed)
            plan = []
            for _ in range(args.sessions):
                s0 = rng0.randrange(1, 1_000_000)
                plan += [(args.persona, s0, False), (args.persona, s0, True)]
        else:
            plan = None
        end = time.time() + args.hours * 3600
        rng = random.Random(seed)
        while True:
            if plan is not None:
                if not plan:
                    break
                persona, s, *fz = plan.pop(0)
            else:
                if time.time() > end:
                    break
                persona, s, fz = rng.choice(cfg["personas"]), rng.randrange(1, 1_000_000), []
            frozen = fz[0] if fz else args.frozen
            res = Session(cfg, adapter, persona, s, args.minutes, start, args.max_progress, stamp, frozen=frozen).run()
            dirs.append(cfg.pt / "runs" / res.session)
            adapter.stop()
    finally:
        if not args.no_stop:
            adapter.stop()
        if dirs:
            stamp("report:", report.build(cfg, dirs))


if __name__ == "__main__":
    main()
