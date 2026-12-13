"""Reinforcement learning for the playtest brain (references/learning-plan.md).

Option-level Q-learning: the brain's behaviours (survive, threats, item, ways, ...) are options.
Each step the brain lists the options that apply, and the Policy picks one from
  scripted priority (prior) + learned advantage Q(s, o) - V(s) + a little exploration.
An untrained policy therefore plays exactly like the scripted brain; it only deviates when its
own experience says another option paid better in that kind of situation.

State is a coarse key built from the fair observation only. Rewards are shaped per step from the
fair observation and the session outcome, never from the oracle. Everything is tabular and stored
in the persona's knowledge file, so it learns in tens of sessions, not millions of steps.

Also here: the blocked-heading map and the stuck-recovery bandit (learned navigation), version
decay (old experience fades when the game's code changes), and reflection rules (agent-written
priors that are A/B tested and retired when they don't help).
"""
from __future__ import annotations

import glob
import hashlib
import json
import math
from pathlib import Path

try:
    from .config import dig, plane
except ImportError:  # copied into a game's own harness without the skill's config module
    def dig(obj, path: str):
        for part in path.split("."):
            if isinstance(obj, list):
                obj = obj[int(part)] if part.lstrip("-").isdigit() and len(obj) > int(part) else None
            elif isinstance(obj, dict):
                obj = obj.get(part)
            else:
                return None
        return obj

    def plane(pos, axes):
        return (pos[axes[0]], pos[axes[1]]) if isinstance(pos, (list, tuple)) and len(pos) > max(axes) else None

OPTIONS = ["survive", "threats", "objective", "prompt", "item", "ways", "explore", "idle", "roam"]

# reward weights; personas override some (PERSONA_REWARD), config can override any (rl.reward)
REWARD = {"progress": 10.0, "vital": 2.0, "low": -0.4, "item": 1.0, "novel": 0.3, "stuck": -0.3, "hurt": -0.05,
          "death": -10.0, "bug": 0.5, "step": 0.0}
# options that keep the tester alive: random exploration never replaces one of these when it is
# the scripted first choice (safe exploration); only learned evidence can
SAFE = {"survive", "threats", "eat", "fight", "flee", "home", "drop"}
PERSONA_REWARD = {
    "explorer": {"novel": 1.0, "item": 1.5},
    "survivor": {"vital": 4.0, "death": -20.0},
    "risk_taker": {"item": 2.0, "progress": 12.0},
    "speedrunner": {"progress": 20.0, "step": -0.02, "novel": 0.1},
    "adversarial": {"bug": 5.0, "novel": 0.5},
    "multiplayer": {"vital": 3.0},
}
GAMMA, HORIZON = 0.9, 15


def settings(cfg) -> dict:
    rl = {"enabled": True, "eps": 0.12, "prior": 1.0, "explore": 0.25, "shrink": 3.0, "hard_floor": 0.15,
          "features": [], "version_files": [], "env_key": None}
    rl.update(cfg.get("rl") or {})
    return rl


def reward_weights(cfg, persona: str) -> dict:
    w = dict(REWARD)
    w.update(PERSONA_REWARD.get(persona, {}))
    w.update((cfg.get("rl") or {}).get("reward", {}))
    w.update(((cfg.get("rl") or {}).get("persona_reward") or {}).get(persona, {}))
    return w


# ---- state ----------------------------------------------------------------------------------
def _bucket(ratio: float) -> str:
    return "low" if ratio < 0.3 else "mid" if ratio < 0.6 else "high"


def features(obs: dict, cfg, brain=None) -> dict:
    """Coarse, fair features. Games add their own with rl.features:
    [{"name": "wet", "path": "move", "map": {"Underwater": "under", "Surface": "wet"}, "default": "dry"},
     {"name": "carry", "path": "carried", "bins": [0.5]}]"""
    f = {}
    vit = obs.get("vitals") or {}
    for k, v in sorted(vit.items()):
        mx = vit.get(k + "Max")
        if not k.endswith("Max") and isinstance(v, (int, float)) and mx:
            f[k] = _bucket(v / mx)
    th = obs.get("threats") or []
    d = min([t.get("distance", 999) for t in th] or [999])
    f["threat"] = "none" if d >= 999 else "near" if d < 25 else "far"
    inv = obs.get("inv") or {}
    f["carry"] = "yes" if sum(v for v in inv.values() if isinstance(v, (int, float))) > 0 else "no"
    if obs.get("phase") is not None:
        f["phase"] = str(obs.get("phase"))
    home = obs.get("home")
    if home:
        f["home"] = "at" if home.get("distance", 99) < 12 else "near" if home.get("distance", 99) < 60 else "far"
    if brain is not None:
        here = plane(obs.get("pos"), brain.axes)
        if here:
            c = (int(here[0] // brain.cell_size), int(here[1] // brain.cell_size))
            n = brain.visited.get(c, 0)
            f["cell"] = "new" if n <= 1 else "seen" if n < 6 else "stale"
    for spec in settings(cfg)["features"]:
        v = dig(obs, spec["path"])
        if "map" in spec:
            f[spec["name"]] = spec["map"].get(str(v), spec.get("default", "other"))
        elif "bins" in spec and isinstance(v, (int, float)):
            f[spec["name"]] = str(sum(v > b for b in spec["bins"]))
        else:
            f[spec["name"]] = str(v if v is not None else spec.get("default", "-"))[:16]
    return f


def key(f: dict) -> str:
    return "|".join(f"{k}={v}" for k, v in sorted(f.items()))


# ---- policy ---------------------------------------------------------------------------------
class Policy:
    def __init__(self, cfg, persona, knowledge: dict, rng, frozen: bool = False):
        self.cfg, self.p, self.k, self.rng = cfg, persona, knowledge, rng
        self.s = settings(cfg)
        self.learning = bool(persona.knowledge and self.s["enabled"])
        self.frozen = frozen or not self.learning
        self.q = knowledge.setdefault("q", {}) if self.learning else {}
        self.rules = [r for r in load_rules(cfg) if r.get("status", "active") == "active"] if self.learning else []
        # rule holdout: each rule is switched off in ~30% of sessions so its effect can be measured
        self.rules_on = [r["id"] for r in self.rules if rng.random() >= 0.3] if not frozen else []
        self.trace: list[dict] = []

    def choose(self, f: dict, cands: list[str]) -> str:
        if len(cands) == 1:
            return cands[0]
        if self.frozen:
            return cands[0]
        s = key(f)
        row = self.q.get(s, {})
        n_s = sum(v[0] for v in row.values())
        eps = self.s["eps"] / (1 + n_s / 30)
        if cands[0] not in SAFE and self.rng.random() < eps:
            return self.rng.choice(cands)
        vals = [v[1] for v in row.values() if v[0] > 0]
        base = sum(vals) / len(vals) if vals else 0.0
        scale = max(1.0, self.k.get("rl", {}).get("ret_scale", 1.0))
        best, best_score = cands[0], -1e9
        for rank, o in enumerate(cands):
            n, mean = row.get(o, [0, 0.0])
            prior = self.s["prior"] * (len(cands) - rank) / len(cands)
            shrunk = (n * mean + self.s["shrink"] * base) / (n + self.s["shrink"])
            adv = (shrunk - base) / scale
            bonus = self.s["explore"] * math.sqrt(math.log(n_s + 2) / (n + 1)) if n_s else 0.0
            score = prior + adv + bonus + self.rule_bonus(f, o)
            if score > best_score:
                best, best_score = o, score
        return best

    def rule_bonus(self, f: dict, option: str) -> float:
        b = 0.0
        for r in self.rules:
            if r["id"] in self.rules_on and r.get("prefer") == option and all(f.get(k) == v for k, v in (r.get("when") or {}).items()):
                b += float(r.get("bonus", 0.5))
        return b


# ---- reward ---------------------------------------------------------------------------------
def step_reward(cfg, w: dict, prev: dict, obs: dict, brain, new_checks: int, progress_key: str) -> tuple[float, dict]:
    parts = {}
    dp = (obs.get(progress_key) or 0) - (prev.get(progress_key) or 0)
    if dp:
        parts["progress"] = w["progress"] * dp
    vit, pv = obs.get("vitals") or {}, prev.get("vitals") or {}
    dv = 0.0
    for k, v in vit.items():
        mx = vit.get(k + "Max")
        if k.endswith("Max") or not mx or not isinstance(v, (int, float)) or not isinstance(pv.get(k), (int, float)):
            continue
        if k == "hp":
            if v < pv[k]:
                parts["hurt"] = w["hurt"] * (pv[k] - v)
            continue
        delta = (v - pv[k]) / mx
        if delta > 0.02:  # recovering a vital (eating, breathing); slow drain is not punished per step
            dv += delta
        if v / mx < 0.3:  # but living in the red is: it makes acting early (eating at 60%) pay
            parts["low"] = parts.get("low", 0.0) + w["low"]
    if dv:
        parts["vital"] = w["vital"] * dv
    gained = sum(v for v in (obs.get("inv") or {}).values() if isinstance(v, (int, float))) - \
        sum(v for v in (prev.get("inv") or {}).values() if isinstance(v, (int, float)))
    if gained > 0:
        parts["item"] = w["item"] * gained
    here = plane(obs.get("pos"), brain.axes)
    if here:
        c = (int(here[0] // brain.cell_size), int(here[1] // brain.cell_size))
        if brain.visited.get(c, 0) <= 1:
            parts["novel"] = w["novel"]
    if brain.stuck_steps:
        parts["stuck"] = w["stuck"]
    if new_checks:
        parts["bug"] = w["bug"] * new_checks
    if w["step"]:
        parts["step"] = w["step"]
    return sum(parts.values()), parts


# ---- learning -------------------------------------------------------------------------------
def returns(rewards: list[float]) -> list[float]:
    out = []
    for t in range(len(rewards)):
        g, disc = 0.0, 1.0
        for r in rewards[t:t + HORIZON]:
            g += disc * r
            disc *= GAMMA
        out.append(g)
    return out


def update(k: dict, transitions: list[dict]) -> None:
    """Every-visit update of Q(s, o) toward the n-step discounted return; learning rate 1/n with a
    floor so late changes in the game still move the values."""
    if not transitions:
        return
    q = k.setdefault("q", {})
    gs = returns([t["r"] for t in transitions])
    for t, g in zip(transitions, gs):
        row = q.setdefault(t["s"], {})
        n, mean = row.get(t["o"], [0, 0.0])
        n += 1
        mean += (g - mean) * max(1.0 / n, 0.05)
        row[t["o"]] = [n, round(mean, 4)]
    meta = k.setdefault("rl", {})
    sd = math.sqrt(sum(g * g for g in gs) / len(gs)) if gs else 1.0
    meta["ret_scale"] = round(0.8 * meta.get("ret_scale", sd) + 0.2 * sd, 4)


def version_hash(cfg) -> str | None:
    pats = settings(cfg)["version_files"]
    if not pats:
        return None
    h = hashlib.sha1()
    for pat in pats:
        root = getattr(cfg, "root", None) or Path(cfg.get("root", "."))
        for f in sorted(glob.glob(str(Path(root) / pat), recursive=True)):
            try:
                h.update(Path(f).read_bytes())
            except OSError:
                pass
    return h.hexdigest()[:12]


def decay_if_changed(cfg, k: dict) -> bool:
    """When the game's code changed since this knowledge was learned, halve every visit count:
    values stay as a prior, but fresh experience now outweighs them quickly."""
    v = version_hash(cfg)
    meta = k.setdefault("rl", {})
    if v is None or meta.get("version") == v:
        return False
    if meta.get("version"):
        for row in k.get("q", {}).values():
            for o in row:
                row[o][0] = row[o][0] // 2
        for ctx in k.get("recover", {}).values():
            for a in ctx:
                ctx[a] = [x / 2 for x in ctx[a]]
        meta.setdefault("decays", []).append(v)
    meta["version"] = v
    return True


# ---- learned navigation ---------------------------------------------------------------------
RECOVERIES = ["jump", "turn", "back", "strafe"]


def octant(deg: float) -> int:
    return int(((deg % 360) + 22.5) // 45) % 8


def blocked(k: dict, cell: tuple, heading: float) -> int:
    return (k.get("blocked") or {}).get(f"{cell[0]},{cell[1]},{octant(heading)}", 0)


def mark_blocked(k: dict, cell: tuple, heading: float) -> None:
    b = k.setdefault("blocked", {})
    s = f"{cell[0]},{cell[1]},{octant(heading)}"
    b[s] = b.get(s, 0) + 1
    if len(b) > 4000:  # keep the most-hit walls
        for s2, _ in sorted(b.items(), key=lambda kv: kv[1])[:1000]:
            del b[s2]


def pick_recovery(k: dict, ctx: str, rng, options: list[str]) -> str:
    """Thompson sampling over recovery moves: Beta(successes + 1, failures + 1) per context."""
    stats = (k.get("recover") or {}).get(ctx, {})
    best, best_draw = options[0], -1.0
    for a in options:
        s, n = stats.get(a, [0, 0])
        draw = rng.betavariate(s + 1, max(0.0, n - s) + 1)
        if draw > best_draw:
            best, best_draw = a, draw
    return best


def score_recovery(k: dict, ctx: str, action: str, ok: bool) -> None:
    row = k.setdefault("recover", {}).setdefault(ctx, {})
    s, n = row.get(action, [0, 0])
    row[action] = [s + (1 if ok else 0), n + 1]


# ---- reflection rules -----------------------------------------------------------------------
def rules_path(cfg) -> Path:
    pt = getattr(cfg, "pt", None) or Path(cfg.get("root", ".")) / "playtest"
    return Path(pt) / "knowledge" / "rules.json"


def load_rules(cfg) -> list[dict]:
    p = rules_path(cfg)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else []


def score_rules(cfg, persona: str, rules_on: list[str], session_return: float) -> list[str]:
    """Record this session's return with / without each rule; retire rules that clearly lose."""
    rules = load_rules(cfg)
    if not rules:
        return []
    retired = []
    for r in rules:
        if r.get("status", "active") != "active" or (r.get("personas") and persona not in r["personas"]):
            continue
        side = "with" if r["id"] in rules_on else "without"
        st = r.setdefault("stats", {}).setdefault(side, [0, 0.0, 0.0])  # n, sum, sum of squares
        st[0] += 1
        st[1] += session_return
        st[2] += session_return ** 2
        a, b = r["stats"].get("with", [0, 0, 0]), r["stats"].get("without", [0, 0, 0])
        if a[0] >= 5 and b[0] >= 5:
            ma, mb = a[1] / a[0], b[1] / b[0]
            var = max(1e-6, (a[2] / a[0] - ma * ma) / a[0] + (b[2] / b[0] - mb * mb) / b[0])
            r["effect"] = round(ma - mb, 3)
            if ma - mb < -1.0 * math.sqrt(var):
                r["status"] = "retired"
                retired.append(r["id"])
    rules_path(cfg).parent.mkdir(parents=True, exist_ok=True)
    rules_path(cfg).write_text(json.dumps(rules, indent=2), encoding="utf-8")
    return retired


# ---- curve ----------------------------------------------------------------------------------
def curve(k: dict, window: int = 5) -> dict:
    h = [x for x in k.get("history", []) if not x.get("frozen")]
    fz = [x for x in k.get("history", []) if x.get("frozen")]
    mean = lambda xs, f: round(sum(f(x) for x in xs) / len(xs), 2) if xs else None
    return {"sessions": len(h), "first": mean(h[:window], lambda x: x["return"]), "last": mean(h[-window:], lambda x: x["return"]),
            "progress_first": mean(h[:window], lambda x: x["progress"]), "progress_last": mean(h[-window:], lambda x: x["progress"]),
            "frozen": mean(fz, lambda x: x["return"]), "frozen_progress": mean(fz, lambda x: x["progress"]), "frozen_n": len(fz),
            "states": len(k.get("q", {})), "walls": len(k.get("blocked", {}))}
