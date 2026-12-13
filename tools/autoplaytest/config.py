"""Project config (playtest/config.json) and small shared helpers."""
from __future__ import annotations

import importlib
import json
import math
import os
from pathlib import Path

DEFAULTS = {
    "game": "Game",
    "adapter": "autoplaytest.adapter:HttpAdapter",
    "adapter_args": {"url": "http://127.0.0.1:8790"},
    "brain": "autoplaytest.personas:Brain",
    "axes": [0, 2],            # which position components to plot (x, z for 3D; use [0, 1] for 2D)
    "extent": 300,             # half-size of the playable area, for heatmaps
    "cell": 8,                 # grid cell size for coverage and heatmaps
    "end_when": {"inRun": False},
    "progress": "day",         # observation key that measures how far a run got (reward for learning)
    "death_cause": None,       # oracle path to how the run ended, e.g. "players.0.cause" (critic only)
    "store": {"kind": "local"},
    "artifact_slug": None,
    "personas": ["beginner", "explorer", "survivor", "risk_taker", "speedrunner", "adversarial", "chaos"],
    "controls": "playtest/controls.json",
    "shots_every": 45,
    "settle": 0.15,
    "landmarks": {},
}


class Config(dict):
    root: Path

    @property
    def pt(self) -> Path:
        return self.root / "playtest"

    def obj(self, key: str, **kw):
        mod, _, name = self[key].partition(":")
        return getattr(importlib.import_module(mod), name)

    def controls(self) -> dict:
        p = self.root / self["controls"]
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def load(path: str | None = None) -> Config:
    p = Path(path or os.environ.get("AUTOPLAYTEST_CONFIG") or "playtest/config.json").resolve()
    data = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    cfg = Config({**DEFAULTS, **data})
    cfg.root = p.parent.parent if p.parent.name == "playtest" else p.parent
    cfg.path = p
    return cfg


def save_key(cfg: Config, key: str, value) -> None:
    data = json.loads(cfg.path.read_text(encoding="utf-8")) if cfg.path.exists() else {}
    data[key] = value
    cfg.path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    cfg[key] = value


def dig(obj, path: str):
    for part in path.split("."):
        if isinstance(obj, list):
            obj = obj[int(part)] if part.lstrip("-").isdigit() and len(obj) > int(part) else None
        elif isinstance(obj, dict):
            obj = obj.get(part)
        else:
            return None
    return obj


def wrap(deg: float) -> float:
    return (deg + 180) % 360 - 180


def plane(pos, axes) -> tuple[float, float] | None:
    if not pos or len(pos) <= max(axes):
        return None
    return float(pos[axes[0]]), float(pos[axes[1]])


def dist2(a, b) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])
