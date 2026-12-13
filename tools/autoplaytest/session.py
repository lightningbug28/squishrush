"""One autonomous session: launch, reset, seeded start, then observe -> decide -> act with real
input, draining checks after every step. The first time each check id fires, a failure bundle is
captured and the bug filed. Output: playtest/runs/<session-id>/."""
from __future__ import annotations

import json
import random
import time
from dataclasses import dataclass, field, replace
from pathlib import Path

from . import bugs, feel, knowledge, rl
from .adapter import AdapterError
from .config import dig, plane
from .personas import PERSONAS


def blank_frame(path: Path) -> bool:
    """A near-uniform capture (white while the viewport repaints, black while loading) shows
    nothing to review; judging the game's look from it is wrong."""
    try:
        from PIL import Image, ImageStat
        with Image.open(path) as im:
            return ImageStat.Stat(im.convert("L").resize((48, 27))).stddev[0] < 6
    except Exception:
        return False


@dataclass
class Result:
    session: str
    persona: str
    seed: int
    steps: int = 0
    seconds: float = 0
    progress: float = 0
    end: str = ""
    tactic: str = ""
    frozen: bool = False
    fun: float | None = None  # feel critic score (feel.py)
    failures: list = field(default_factory=list)
    unfair: list = field(default_factory=list)


class Session:
    def __init__(self, cfg, adapter, persona: str, seed: int, minutes: float, start_args: dict | None = None,
                 max_progress: float | None = None, log=print, frozen: bool = False):
        self.cfg, self.a, self.seed, self.log = cfg, adapter, seed, log
        self.p = replace(PERSONAS[persona])
        self.budget = minutes * 60
        self.start_args = start_args or {}
        self.max_progress = max_progress
        self.id = time.strftime("%Y%m%d-%H%M%S") + f"-{persona}-{seed}"
        self.dir = cfg.pt / "runs" / self.id
        (self.dir / "shots").mkdir(parents=True, exist_ok=True)
        self.a.shots_dir = self.dir / "shots"
        self.actions: list[dict] = []
        self.recent: list[dict] = []
        self.seen_ids: set[str] = set()
        self.pickup_spots: list[tuple] = []
        self.facts: dict = {}
        self.died_low = False
        self.result = Result(self.id, persona, seed)
        mem = knowledge.load(cfg, persona) if self.p.knowledge else {}
        if mem and rl.decay_if_changed(cfg, mem):
            log("  game code changed since this persona last learned: old experience halved")
        if not frozen:
            knowledge.apply(self.p, mem)
        self.frozen = frozen
        self.result.frozen = frozen
        Brain = cfg.obj("brain")
        self.brain = Brain(self.p, random.Random(seed * 7919 + len(persona)), mem, cfg.controls(), cfg, frozen=frozen)
        self.weights = rl.reward_weights(cfg, persona)
        self.transitions: list[dict] = []
        self.feel_rows: list[dict] = []  # every step, including shield steps
        self.blank_shots = 0  # white/black captures dropped from the visual review
        self.new_check_count = 0
        self.result.tactic = self.brain.tactic
        self.t0 = time.time()
        self.last_obs: dict = {}

    # ---- io -------------------------------------------------------------------------------
    def observe(self) -> dict:
        obs = dict(self.a.server("observe").get("obs") or {})
        try:
            obs.update(self.a.client("observe").get("obs") or {})
        except AdapterError:
            pass
        obs["t"] = round(time.time() - self.t0, 1)
        return obs

    def act(self, a: dict) -> None:
        self.a.act(a, self.last_obs)
        self.actions.append({"t": round(time.time() - self.t0, 1), **a})

    def drain_checks(self) -> list[dict]:
        out = []
        for side in ("server", "client"):
            try:
                out += self.a.call("checks", {}, side).get("checks") or []
            except AdapterError as e:
                if side == "server":
                    out.append({"id": "harness.server", "severity": "error", "msg": str(e)[:400], "side": side, "count": 1})
        return out

    # ---- failures -------------------------------------------------------------------------
    def capture(self, check: dict, obs: dict) -> Path:
        safe = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in check["id"]).strip("_")[:32] or "check"
        d = self.dir / "failures" / f"{len(self.result.failures) + 1:02d}-{safe}"
        d.mkdir(parents=True, exist_ok=True)
        try:
            oracle = self.a.server("oracle").get("oracle")
        except AdapterError as e:
            oracle = {"err": str(e)}
        shot = None
        try:
            shot = self.a.screenshot()
        except AdapterError:
            pass
        repro = {"persona": self.p.name, "seed": self.seed, "start": self.start_args, "check": check["id"], "actions": self.actions}
        for name, data in (("failure.json", check), ("oracle.json", oracle), ("observation.json", obs),
                           ("recent_actions.json", self.actions[-40:]), ("repro.json", repro)):
            (d / name).write_text(json.dumps(data, indent=2, default=str), encoding="utf-8")
        (d / "console.txt").write_text(self.a.console()[-20000:], encoding="utf-8")
        if shot:
            shot.replace(d / "screenshot.png")
        return d

    def handle_checks(self, checks: list[dict], obs: dict) -> None:
        for c in checks:
            if c["id"] in self.seen_ids:
                continue
            self.seen_ids.add(c["id"])
            bundle = self.capture(c, obs)
            c["bundle"] = str(bundle)
            self.result.failures.append(c)
            self.new_check_count += 1
            self.log(f"  ! {c.get('severity')} {c['id']}: {c.get('msg')}")
            bugs.file(self.cfg, c, self, bundle)

    def note(self, prev: dict | None, obs: dict) -> None:
        """Unfair hits (damage with no threat seen or heard in 3 s) and pickup spots, from the fair view."""
        self.recent.append({"t": obs["t"], "seen": len(obs.get("threats") or []),
                            "danger": max([d.get("strength", 0) for d in obs.get("danger") or []] or [0])})
        self.recent = [r for r in self.recent if obs["t"] - r["t"] <= 3.0]
        if not prev:
            return
        hp, php = dig(obs, "vitals.hp"), dig(prev, "vitals.hp")
        if isinstance(hp, (int, float)) and isinstance(php, (int, float)) and hp < php - 0.5:
            if not any(r["seen"] or r["danger"] >= 0.4 for r in self.recent):
                self.result.unfair.append({"t": obs["t"], "pos": obs.get("pos"), "what": "hurt", "lost": round(php - hp, 1)})
                self.log(f"  ? unfair hit at {obs.get('pos')} (nothing seen or heard in 3 s)")
        gained = sum((obs.get("inv") or {}).values()) > sum((prev.get("inv") or {}).values())
        here = plane(obs.get("pos"), self.cfg["axes"])
        if gained and here:
            self.pickup_spots.append(here)
        vit = obs.get("vitals") or {}
        self.died_low = any(isinstance(v, (int, float)) and vit.get(k + "Max") and v / vit[k + "Max"] < 0.15
                            for k, v in vit.items() if not k.endswith("Max"))

    def ended(self, obs: dict) -> str | None:
        for path, val in self.cfg["end_when"].items():
            if dig(obs, path) == val:
                return "run over: " + " | ".join((obs.get("ui") or {}).get("texts", [])[:3])
        if self.max_progress is not None and (obs.get(self.cfg["progress"]) or 0) > self.max_progress:
            return f"reached {self.cfg['progress']} {obs.get(self.cfg['progress'])}"
        return None

    # ---- run ------------------------------------------------------------------------------
    def run(self) -> Result:
        a, p = self.a, self.p
        self.log(f"session {self.id}: {p.name} seed={self.seed} tactic={self.brain.tactic} budget={self.budget / 60:.1f} min")
        a.launch()
        hello = a.wait_ready()
        if (hello.get("players") or 1) < p.needs_players:
            self.result.end = f"skipped: needs {p.needs_players} players, have {hello.get('players')}"
            self.log("  " + self.result.end)
            return self.result
        a.server("reset")
        try:
            a.client("reset")
        except AdapterError:
            pass
        r = a.server("start", {"seed": self.seed, **self.start_args})
        if not r.get("ok"):
            raise AdapterError(f"start failed: {r}")
        self.t0 = time.time()
        time.sleep(2)
        try:
            (self.dir / "oracle_start.json").write_text(json.dumps(a.server("oracle").get("oracle"), indent=1), encoding="utf-8")
        except AdapterError:
            pass
        prev, last_shot, last_tel = None, 0.0, time.time()
        tel = (self.dir / "telemetry.jsonl").open("a", encoding="utf-8")
        trans = (self.dir / "transitions.jsonl").open("a", encoding="utf-8")
        pending = None  # the latest decision, waiting for the next observation to score it
        try:
            while time.time() - self.t0 < self.budget:
                obs = self.observe()
                self.last_obs = obs
                self.note(prev, obs)
                self.result.progress = max(self.result.progress, obs.get(self.cfg["progress"]) or 0)
                if pending and prev:
                    r, parts = rl.step_reward(self.cfg, self.weights, prev, obs, self.brain, self.new_check_count, self.cfg["progress"])
                    self.new_check_count = 0
                    self.record(trans, pending, r, parts, obs["t"], feel.default_row(prev, obs))
                    pending = None
                elif prev:  # shield steps too: the feel critic judges the whole session
                    _, parts = rl.step_reward(self.cfg, self.weights, prev, obs, self.brain, 0, self.cfg["progress"])
                    self.feel_rows.append({"t": obs["t"], "parts": parts, "f": feel.default_row(prev, obs)})
                (self.dir / "last_observation.json").write_text(json.dumps(obs, indent=2), encoding="utf-8")
                end = self.ended(obs)
                if end:
                    self.result.end = end
                    if self.cfg.get("death_cause") and end.startswith("run over"):
                        try:  # the critic (not the agent) hears how it ended: starving is not a scare
                            cause = dig(a.call("oracle").get("oracle") or {}, self.cfg["death_cause"])
                            if cause:
                                self.result.end += f" cause={cause}"
                        except AdapterError:
                            pass
                    if self.transitions and not end.startswith("reached"):
                        self.transitions[-1]["r"] += self.weights["death"]  # the run ended on us
                        trans.write(json.dumps({"terminal": self.weights["death"]}) + "\n")
                    break
                phase_changed = prev and prev.get("phase") != obs.get("phase")
                if time.time() - last_shot > self.cfg["shots_every"] or phase_changed:
                    last_shot = time.time()
                    try:
                        shot = a.screenshot()
                        if shot and blank_frame(shot):
                            shot.unlink(missing_ok=True)
                            self.blank_shots += 1
                        elif shot:
                            shot.replace(self.dir / "shots" / f"{obs['t']:07.1f}-{obs.get('phase', 'play')}.png")
                    except AdapterError:
                        pass
                for act in self.brain.decide(obs):
                    self.act(act)
                pending = self.brain.last_choice
                time.sleep(self.cfg["settle"])
                self.result.steps += 1
                self.handle_checks(self.drain_checks(), obs)
                if time.time() - last_tel > 20:
                    last_tel = time.time()
                    self.pull_telemetry(tel)
                prev = obs
            else:
                self.result.end = "time budget used"
        finally:
            try:
                self.handle_checks(self.drain_checks(), self.last_obs)
                self.pull_telemetry(tel)
            finally:
                tel.close()
                trans.close()
                self.result.seconds = round(time.time() - self.t0)
                (self.dir / "actions.json").write_text(json.dumps(self.actions, indent=1), encoding="utf-8")
                self.judge_feel()
                (self.dir / "result.json").write_text(json.dumps(self.result.__dict__, indent=2, default=str), encoding="utf-8")
                knowledge.learn(self.cfg, self)
        self.log(f"  done: {self.result.end}; {self.result.steps} steps, {self.cfg['progress']} {self.result.progress}, "
                 f"{len(self.result.failures)} new failures, {len(self.result.unfair)} unfair hits")
        return self.result

    def record(self, fh, choice: tuple, r: float, parts: dict, t: float, f: dict | None = None) -> None:
        s, o = choice
        row = {"t": t, "s": s, "o": o, "r": round(r, 3), "parts": {k: round(v, 3) for k, v in parts.items()}, "f": f or {}}
        self.transitions.append(row)
        self.feel_rows.append(row)
        fh.write(json.dumps(row) + "\n")

    def judge_feel(self) -> None:
        """Subjective game-feel judgment of this session (feel.py); never costs the session."""
        try:
            res = feel.analyze(self.feel_rows, self.p.name, len(self.result.unfair), self.result.end or "")
            res = feel.compare(self.cfg.pt / "knowledge", res, rl.version_hash(self.cfg))
        except Exception as e:
            self.log(f"  feel critic failed: {e}")
            return
        res["blank_shots"] = self.blank_shots
        (self.dir / "feel.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
        if "fun" in res:
            self.result.fun = res["fun"]
            self.log(f"  feel: fun {res['fun']}/10 {res['scores']}")
            for n in res["notes"] + res.get("relative", []):
                self.log(f"    - {n}")

    def pull_telemetry(self, fh) -> None:
        try:
            t = self.a.server("telemetry")
        except AdapterError:
            return
        for s in t.get("samples") or []:
            fh.write(json.dumps({"type": "sample", **s}) + "\n")
        for e in t.get("events") or []:
            fh.write(json.dumps({"type": "event", **e}) + "\n")
        fh.flush()
