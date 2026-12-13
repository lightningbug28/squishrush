"""Personas and the generic brain.

The brain only reads the fair observation (references/interface.md) and the control profile
(playtest/controls.json). Subclass Brain for game-specific decisions: override `objective()`
for the game's goal (or `options()` to add whole new behaviours) and `quirk()` / `menu()` if the defaults do not fit. Every action carries a
`why`, so action logs read like a player's thoughts.

Each step the brain lists the options that apply (survive, threats, objective, prompt, item, ways,
explore, idle, roam) in its scripted priority order and the rl.Policy picks one: untrained it
plays the scripted order; with experience it learns which option pays in which situation."""
from __future__ import annotations

import math
import random
from dataclasses import dataclass, field

from . import rl
from .config import dig, dist2, plane, wrap


@dataclass
class Persona:
    name: str
    about: str
    knowledge: bool = True
    sprint: float = 0.3          # chance to sprint while moving
    fight_at: float = 25.0       # fights threats closer than this (0 = never fights)
    flee_at: float = 15.0        # runs from threats closer than this when not fighting
    reach: float = 60.0          # goes for visible items this far away
    vital_margin: float = 0.35   # acts on a vital below this share of its max
    roam: str = "coverage"       # coverage | near | wander | objective
    roam_radius: float = 400.0   # how far from home it will go (needs obs.home)
    home_margin: float = 40.0    # seconds of phase left at which it heads home
    idle: float = 0.1            # chance to stop and look around
    weird: float = 0.0           # chance of an adversarial/chaos action
    menus: float = 0.3           # chance to poke at an open menu's buttons
    needs_players: int = 1
    tactics: tuple = ("coverage", "wander", "ways")


PERSONAS = {p.name: p for p in [
    Persona("beginner", "Reads the objective, slow, hesitant, panics, short reach.", knowledge=False, sprint=0,
            fight_at=0, flee_at=25, reach=20, roam="near", roam_radius=120, home_margin=70, idle=0.25, menus=0.6),
    Persona("explorer", "Goes where it has been least; enters every way in; opens every menu once.",
            fight_at=14, roam="coverage", menus=0.5),
    Persona("survivor", "Stays near safety, keeps vitals topped up, defends.", fight_at=28, vital_margin=0.55,
            roam="near", roam_radius=150, home_margin=80),
    Persona("risk_taker", "Chases enemies, carries too much, cuts timers close.", sprint=0.6, fight_at=70, flee_at=0,
            vital_margin=0.15, home_margin=15),
    Persona("speedrunner", "Beelines for the objective, always sprinting, skips optional content.", sprint=1.0,
            fight_at=10, roam="objective", home_margin=20, menus=0.05),
    Persona("adversarial", "Odd input orders, spam, menus mid-action, dropping things, leaving the map.",
            sprint=0.5, fight_at=30, roam="wander", roam_radius=10_000, weird=0.45, menus=0.8),
    Persona("chaos", "Seeded random input of every kind.", knowledge=False, weird=1.0, roam="wander", roam_radius=10_000),
    # Round-2 skill test personas: identical shopping, different squeezing (see GameBrain.skill_step).
    Persona("skilled", "Perfect releases every time, then buys what it can afford.", knowledge=False),
    Persona("masher", "Hammers the toy with fast taps and never holds, then buys what it can afford.", knowledge=False),
    Persona("multiplayer", "Plays with a partner: regroups, helps, shares.", fight_at=30, roam="near",
            roam_radius=150, needs_players=2),
]}


@dataclass
class Brain:
    persona: Persona
    rng: random.Random
    knowledge: dict = field(default_factory=dict)
    controls: dict = field(default_factory=dict)
    cfg: dict = field(default_factory=dict)
    visited: dict = field(default_factory=dict)
    ways_done: list = field(default_factory=list)
    last_pos: tuple | None = None
    stuck_steps: int = 0
    tactic: str = ""
    frozen: bool = False

    def __post_init__(self):
        self.axes = self.cfg.get("axes", [0, 2])
        self.cell_size = self.cfg.get("cell", 8)
        self.tactic = self.choose_tactic()
        self.policy = rl.Policy(self.cfg, self.persona, self.knowledge if self.persona.knowledge else {}, self.rng, self.frozen)
        self.last_choice: tuple | None = None   # (state key, option) of the latest decision, for the reward
        self.last_cell: tuple | None = None
        self.last_heading: float | None = None  # absolute heading of the latest move, for the wall map
        self.pending_recovery: tuple | None = None
        self.on_pick: dict = {}

    @property
    def learns(self) -> bool:
        return self.policy.learning and not self.policy.frozen

    # ---- learning: pick a roaming tactic by its past reward (epsilon-greedy) --------------
    def choose_tactic(self) -> str:
        options = list(self.persona.tactics)
        stats = (self.knowledge or {}).get("tactics", {})
        if not self.persona.knowledge or not stats or self.rng.random() < 0.25:
            return self.rng.choice(options)
        return max(options, key=lambda t: (stats.get(t, [0, 0])[1] / max(1, stats.get(t, [0, 0])[0])) if t in stats else 1e9)

    # ---- controls -------------------------------------------------------------------------
    def key(self, name: str, default: str | None = None):
        v = self.controls.get(name, default)
        return v.get("key") if isinstance(v, dict) else v

    def mv(self, d: str = "forward") -> str:
        return (self.controls.get("move") or {}).get(d, {"forward": "W", "back": "S", "left": "A", "right": "D"}[d])

    def look(self, yaw, pitch=0, why="look") -> dict:
        return {"do": "look", "yaw": round(wrap(yaw)), "pitch": round(max(-75, min(70, pitch))), "why": why}

    def move(self, why: str, ms: int = 1500, extra: list | None = None) -> dict:
        keys = [self.mv()] + (extra or [])
        sprint = self.key("sprint")
        if sprint and self.rng.random() < self.persona.sprint:
            keys.append(sprint)
        return {"do": "move", "keys": keys, "ms": ms, "why": why}

    def toward(self, obs: dict, target: dict, why: str) -> list[dict]:
        """Turn to a seen thing (relative bearing/pitch) and walk to it. Click-only games use its screen point."""
        if self.controls.get("move") is None and self.controls.get("click_to_move") and target.get("screen"):
            x, y = target["screen"]
            return [{"do": "click", "x": x, "y": y, "why": why}]
        extra = []
        if target.get("pitch", 0) < -25 and self.key("crouch"):
            extra.append(self.key("crouch"))
        elif target.get("pitch", 0) > 25 and self.key("jump"):
            extra.append(self.key("jump"))
        ms = int(min(2600, max(400, target.get("distance", 10) / 11 * 1000)))
        yaw = self.steer(obs, target.get("bearing", 0)) if target.get("distance", 99) > 8 else target.get("bearing", 0)
        return [self.look(yaw, target.get("pitch", 0), f"face {why}"), self.move(why, ms, extra)]

    # ---- decision -------------------------------------------------------------------------
    def decide(self, obs: dict) -> list[dict]:
        p = self.persona
        here = plane(obs.get("pos"), self.axes)
        if here:
            c = (int(here[0] // self.cell_size), int(here[1] // self.cell_size))
            self.visited[c] = self.visited.get(c, 0) + 1
            moved = dist2(here, self.last_pos) if self.last_pos else 99
            self.stuck_steps = self.stuck_steps + 1 if moved < 1.0 else 0
            if self.learns:
                if self.pending_recovery:
                    ctx, action = self.pending_recovery
                    rl.score_recovery(self.knowledge, ctx, action, moved >= 1.0)
                if moved < 1.0 and self.last_heading is not None and self.last_cell:
                    rl.mark_blocked(self.knowledge, self.last_cell, self.last_heading)
            self.pending_recovery = None
            self.last_pos, self.last_cell = here, c
        self.last_heading = None
        self.last_choice = None
        if p.weird and self.rng.random() < p.weird:
            return self.quirk(obs)
        acts = self.menu(obs)
        if acts:
            return acts
        if self.stuck_steps >= 3:
            self.stuck_steps = 0
            return self.recover(obs)
        f = rl.features(obs, self.cfg, self)
        self.on_pick = {}
        cands = [(n, a) for n, a in self.options(obs) if a]
        if not cands:
            return self.roam(obs)
        names = [n for n, _ in cands]
        if "survive" in names and self.critical(obs):
            choice = "survive"  # the shield: learning never gets to starve or drown the tester
        else:
            choice = self.policy.choose(f, names)
        self.last_choice = (rl.key(f), choice)
        if choice in self.on_pick:
            self.on_pick[choice]()
        acts = dict(cands)[choice]
        self.note_heading(obs, acts)
        return acts

    def options(self, obs: dict):
        """Every behaviour that applies now, in the scripted priority order (the policy's prior).
        Subclasses can extend: yield their own (name, actions) pairs and add the names to rl.OPTIONS."""
        p = self.persona
        yield "survive", self.survive(obs)
        yield "threats", self.threats(obs)
        yield "objective", self.objective(obs)
        pr = self.pick_prompt(obs)
        if pr:
            hold = pr.get("hold") or 0
            yield "prompt", [{"do": "hold" if hold else "press", "key": pr.get("key") or self.key("interact", "E"),
                              "ms": int(hold * 1000) + 300, "why": "use " + (pr.get("action") or "prompt")}]
        it = self.pick_item(obs)
        if it:
            yield "item", self.toward(obs, it, f"{it.get('item')} {it.get('distance')} away")
        way = self.pick_way(obs) if (self.tactic == "ways" or p.roam == "coverage" or self.learns) else None
        if way:
            if way.get("distance", 99) <= 6:
                self.on_pick["ways"] = lambda w=way: self.ways_done.append(w.get("pos"))
                yield "ways", self.toward(obs, way, "go through the " + way.get("kind", "way")) + [self.look(self.rng.choice([-70, 70]), -10, "look around inside")]
            else:
                yield "ways", self.toward(obs, way, "a " + way.get("kind", "way") + " in")
        if self.learns or p.roam == "coverage":
            yield "explore", self.explore(obs)
        if p.idle and self.rng.random() < p.idle:
            yield "idle", [self.look(self.rng.randint(-120, 120), self.rng.randint(-25, 10), "look around"), {"do": "wait", "ms": 700, "why": "take it in"}]
        yield "roam", self.roam(obs)

    def critical(self, obs: dict) -> bool:
        vit = obs.get("vitals") or {}
        floor = self.policy.s["hard_floor"]
        return any(isinstance(v, (int, float)) and vit.get(k + "Max") and v / vit[k + "Max"] < floor
                   for k, v in vit.items() if not k.endswith("Max"))

    # ---- learned navigation ---------------------------------------------------------------
    def note_heading(self, obs: dict, acts: list[dict]) -> None:
        """Remember which way the latest move went, so a stall afterwards marks that wall."""
        yaw = 0.0
        for a in acts:
            if a.get("do") == "look":
                yaw = a.get("yaw", 0)
            if a.get("do") == "move" and self.mv() in a.get("keys", []):
                self.last_heading = (obs.get("heading") or 0) + yaw

    def steer(self, obs: dict, yaw: float) -> float:
        """Bend a relative heading away from walls this persona has run into here before."""
        if not self.learns or not self.last_cell:
            return yaw
        heading = obs.get("heading") or 0
        if rl.blocked(self.knowledge, self.last_cell, heading + yaw) < 2:
            return yaw
        for off in (45, -45, 90, -90, 135, -135):
            if rl.blocked(self.knowledge, self.last_cell, heading + yaw + off) < 2:
                return yaw + off
        return yaw

    def recover(self, obs: dict) -> list[dict]:
        jump = self.key("jump")
        opts = [o for o in rl.RECOVERIES if o != "jump" or jump]
        env = self.policy.s.get("env_key")
        ctx = str(dig(obs, env)) if env else "any"
        action = rl.pick_recovery(self.knowledge, ctx, self.rng, opts) if self.learns else self.rng.choice(opts)
        self.pending_recovery = (ctx, action)
        if action == "jump":
            return [{"do": "move", "keys": [self.mv(), jump], "ms": 900, "why": "stuck: jump"}]
        if action == "back":
            return [{"do": "move", "keys": [self.mv("back")], "ms": 800, "why": "stuck: back off"},
                    self.look(self.rng.choice([-60, 60]), 0, "stuck: angle off"), self.move("stuck: try another way", 1000)]
        if action == "strafe":
            return [{"do": "move", "keys": [self.mv(self.rng.choice(["left", "right"])), self.mv()], "ms": 1000, "why": "stuck: sidestep"}]
        return [self.look(self.rng.choice([-120, -90, 90, 120]), 0, "stuck: turn"), self.move("stuck: try another way", 1200)]

    def explore(self, obs: dict) -> list[dict]:
        """Head for the least-visited neighbouring cells (and away from known walls)."""
        here = plane(obs.get("pos"), self.axes)
        if not here:
            return self.roam(obs)
        heading = obs.get("heading", 0)
        best, score = 0, None
        stuck = (self.knowledge or {}).get("stuck_spots", [])
        for deg in range(0, 360, 45):
            r = math.radians(deg)
            tx, tz = here[0] + math.sin(r) * self.cell_size * 3, here[1] - math.cos(r) * self.cell_size * 3
            s = self.visited.get((int(tx // self.cell_size), int(tz // self.cell_size)), 0) + self.rng.random() * 0.5
            s += sum(3 for sp in stuck if abs(sp[0] - tx) < 12 and abs(sp[1] - tz) < 12)
            if self.learns and self.last_cell:
                s += 2 * rl.blocked(self.knowledge, self.last_cell, deg)
            if score is None or s < score:
                best, score = deg, s
        return [self.look(best - heading, self.rng.choice([0, -15]), "explore least-seen way"), self.move("explore", 1600)]

    def survive(self, obs: dict) -> list[dict] | None:
        """Low vital → recover (eat/heal key from controls) or go home."""
        vitals = obs.get("vitals") or {}
        for name, v in vitals.items():
            mx = vitals.get(name + "Max")
            if name.endswith("Max") or not isinstance(v, (int, float)) or not mx:
                continue
            if v / mx < self.persona.vital_margin:
                fix = (self.controls.get("recover") or {}).get(name)
                if fix:
                    return [{"do": "press", "key": fix, "why": f"low {name}: recover"}]
                home = obs.get("home")
                if home:
                    return [self.look(home["bearing"], 0, f"low {name}: face home"), self.move(f"low {name}: go home", 1800)]
        left = obs.get("phaseLeft")
        home = obs.get("home")
        if home and left is not None and left < self.persona.home_margin and home.get("distance", 0) > 8:
            return [self.look(home["bearing"], 0, "time short: face home"), self.move("time short: go home", 1800)]
        return None

    def threats(self, obs: dict) -> list[dict] | None:
        seen = sorted(obs.get("threats") or [], key=lambda t: t.get("distance", 99))
        if not seen:
            return None
        t = seen[0]
        p = self.persona
        attack = self.controls.get("attack")
        if attack and p.fight_at and t["distance"] <= p.fight_at:
            act = {"do": "fire", "why": f"attack {t.get('kind')} {t['distance']} away"} if isinstance(attack, dict) and attack.get("mouse") \
                else {"do": "press", "key": attack.get("key") if isinstance(attack, dict) else attack, "why": f"attack {t.get('kind')}"}
            return [self.look(t.get("bearing", 0), t.get("pitch", 0), f"aim at {t.get('kind')}"), act]
        if p.flee_at and t["distance"] <= p.flee_at:
            return [self.look(t.get("bearing", 0) + 180, 0, f"turn from {t.get('kind')}"), self.move(f"flee {t.get('kind')}", 1500, [self.key("sprint")] if self.key("sprint") else [])]
        return None

    def objective(self, obs: dict) -> list[dict] | None:
        """Game-specific goal behaviour. The speedrunner leans on this; override per game."""
        return None

    def pick_prompt(self, obs: dict) -> dict | None:
        prompts = obs.get("prompts") or []
        return self.rng.choice(prompts) if prompts else None

    def pick_item(self, obs: dict) -> dict | None:
        best = None
        for it in obs.get("items") or []:
            d = it.get("distance", 99)
            if d > self.persona.reach:
                continue
            score = d - (15 if it.get("wanted") else 0)
            if best is None or score < best[0]:
                best = (score, it)
        return best[1] if best else None

    def pick_way(self, obs: dict) -> dict | None:
        home = obs.get("home")
        if home and home.get("distance", 0) > self.persona.roam_radius:
            return None
        for w in obs.get("ways") or []:
            pos = w.get("pos")
            if pos is None or not any(q and math.dist(pos, q) < 6 for q in self.ways_done):
                return w
        return None

    def roam(self, obs: dict) -> list[dict]:
        p = self.persona
        home = obs.get("home")
        if home and home.get("distance", 0) > p.roam_radius:
            return [self.look(home["bearing"], 0, "too far: face home"), self.move("too far: head back", 1800)]
        here = plane(obs.get("pos"), self.axes)
        if (p.roam == "coverage" or self.tactic == "coverage") and here:
            return self.explore(obs)
        if p.roam == "near" and home and home.get("distance", 0) > p.roam_radius * 0.6:
            return [self.look(home["bearing"] + self.rng.randint(-60, 60), 0, "stay near home"), self.move("drift home", 1300)]
        return [self.look(self.rng.randint(-100, 100), self.rng.choice([0, -10, -25]), "wander"), self.move("wander", self.rng.randint(800, 2200))]

    def menu(self, obs: dict) -> list[dict] | None:
        ui = obs.get("ui") or {}
        buttons = ui.get("buttons") or []
        if not ui.get("mouseFree") or not buttons:
            self.menu_steps = 0
            return None
        # a menu that survives several close attempts is a trap (or the click coordinates are off,
        # which once cost Drowned Pod's testers whole sessions): back out and let the shield move on
        self.menu_steps = getattr(self, "menu_steps", 0) + 1
        if self.menu_steps > 4:
            self.menu_steps = 0
            back = self.key("menu_back")
            return [{"do": "press", "key": back, "why": "menu trap: close failed 4 times"}] if back else None
        acts = []
        if self.rng.random() < self.persona.menus:
            b = self.rng.choice(buttons)
            acts.append({"do": "click", "x": b["x"], "y": b["y"], "why": "try " + (b.get("text") or b.get("name", "button"))})
        close = [b for b in buttons if any(w in (b.get("name", "") + b.get("text", "")).lower() for w in ("close", "back", "done", "resume"))]
        if close:
            acts.append({"do": "click", "x": close[0]["x"], "y": close[0]["y"], "why": "close the menu"})
        elif self.key("menu_back") and self.key("menu_back") not in (self.controls.get("never") or []):
            acts.append({"do": "press", "key": self.key("menu_back"), "why": "close the menu"})
        return acts or None

    def quirk(self, obs: dict) -> list[dict]:
        """Adversarial/chaos input: spam, odd orders, random keys from the profile (never the `never` list)."""
        never = set(self.controls.get("never") or ["Escape"])
        keys = [k for k in self.all_keys() if k not in never] or ["W", "A", "S", "D", "Space", "E"]
        r = self.rng.random()
        if r < 0.3:
            k = self.rng.choice(keys)
            return [{"do": "press", "key": k, "why": "spam " + k}] * self.rng.randint(3, 8)
        if r < 0.5:
            return [{"do": "move", "keys": self.rng.sample(keys, min(len(keys), self.rng.randint(2, 4))), "ms": self.rng.randint(100, 2500), "why": "mash keys"}]
        if r < 0.65:
            vp = obs.get("viewport") or [1600, 900]
            return [{"do": "click", "x": self.rng.randint(0, vp[0] - 1), "y": self.rng.randint(0, vp[1] - 1), "why": "random click"}]
        if r < 0.8:
            return [self.look(self.rng.randint(-180, 180), self.rng.randint(-75, 70), "whip the camera")]
        return [self.move("run off somewhere", self.rng.randint(1500, 4000))]

    def all_keys(self) -> list[str]:
        out = []
        for v in self.controls.values():
            if isinstance(v, str):
                out.append(v)
            elif isinstance(v, dict):
                out += [x for x in v.values() if isinstance(x, str) and len(x) < 16]
            elif isinstance(v, list):
                out += [x for x in v if isinstance(x, str)]
        return sorted(set(out))
