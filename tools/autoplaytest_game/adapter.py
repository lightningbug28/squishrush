"""Squishy Rush adapter: talks to tools/autoplaytest_game/bridge.mjs (headless Chrome over CDP).

Every action is real input sent by the bridge as DevTools mouse/touch/key events. Nothing here calls
game functions. `launch` starts the bridge if it is not already listening."""
from __future__ import annotations

import atexit
import random
import subprocess
import time
import urllib.request
from pathlib import Path

from autoplaytest.adapter import AdapterError, HttpAdapter

# CrazyGames' most-played iframe sizes (docs.crazygames.com/requirements/gameplay), plus phones.
VIEWS = [
    {"w": 907, "h": 510}, {"w": 1216, "h": 684}, {"w": 1077, "h": 606}, {"w": 821, "h": 462}, {"w": 1366, "h": 768},
    {"w": 1920, "h": 1080}, {"w": 1536, "h": 864}, {"w": 1280, "h": 720}, {"w": 800, "h": 450}, {"w": 1080, "h": 607},
    {"w": 390, "h": 844, "mobile": True}, {"w": 844, "h": 390, "mobile": True}, {"w": 768, "h": 1024, "mobile": True},
]
ROOT = Path(__file__).resolve().parents[2]


class GameAdapter(HttpAdapter):
    def __init__(self, url: str = "http://127.0.0.1:8790", game: str = "http://localhost:5176/", **kw):
        super().__init__(url, **kw)
        self.game = game
        self.proc = None

    def _up(self) -> bool:
        try:
            with urllib.request.urlopen(urllib.request.Request(self.url, b'{"cmd":"console"}'), timeout=3):
                return True
        except OSError:
            return False

    def launch(self) -> None:
        if self._up():
            return
        port = self.url.rsplit(":", 1)[-1]
        self.proc = subprocess.Popen(["node", str(ROOT / "tools/autoplaytest_game/bridge.mjs"), "--port", port, "--game", self.game],
                                     cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        atexit.register(self.proc.terminate)
        for _ in range(60):
            if self._up():
                return
            time.sleep(0.5)
        raise AdapterError("bridge did not start")

    def call(self, cmd, args=None, side="server"):
        args = dict(args or {})
        if cmd == "start" and "view" not in args:
            args["view"] = random.Random(args.get("seed", 1)).choice(VIEWS)  # the seed picks the screen size
        if cmd == "hello":
            r = super().call(cmd, args, side)
            return r if r.get("ok") else {"ok": True, "game": "Squishy Rush", "players": 1, "booting": True}
        r = super().call(cmd, args, side)
        if cmd == "observe" and r.get("ok") and r.get("obs"):
            # Round 3: the text hint pills are gone, the onboarding is the finger guide (#guide). A player reads it,
            # so put its label into the fair observation's texts (the brain keys its hold/drag behaviour on them).
            try:
                g = super().call("eval", {"expr": "(()=>{const g=document.getElementById('guide');if(!g||g.hidden)return null;return {cls:g.className,label:g.textContent.trim()}})()"}, side).get("value")
            except Exception:
                g = None
            r["obs"]["guide"] = g
            if g:
                r["obs"].setdefault("ui", {}).setdefault("texts", []).append(g["label"])
        return r

    def act(self, a: dict, obs: dict) -> None:
        kind = a["do"]
        ev = []
        if kind == "click":
            ev = [{"type": "click", "x": a["x"], "y": a["y"], "ms": a.get("ms", 60)}]
        elif kind == "taps":  # quick taps on one spot, like a player hammering the toy
            for i in range(a.get("n", 5)):
                j = a.get("jitter", 0)
                ev.append({"type": "click", "x": a["x"] + random.uniform(-j, j), "y": a["y"] + random.uniform(-j, j), "ms": 50})
            self._input(ev)
            time.sleep(a.get("gap", 0.12) * a.get("n", 5))
            return
        elif kind == "hold_at":  # press, keep holding, let go
            self._input([{"type": "press", "x": a["x"], "y": a["y"]}])
            time.sleep(a.get("ms", 1300) / 1000)
            ev = [{"type": "release"}]
        elif kind == "drag":
            ev = [{"type": "drag", "x": a["x"], "y": a["y"], "dx": a["dx"], "dy": a["dy"], "ms": a.get("ms", 400), "hold": a.get("hold", 150)}]
        elif kind in ("resize", "hide", "reload"):
            ev = [{"type": kind, **{k: v for k, v in a.items() if k not in ("do", "why")}}]
        else:
            return super().act(a, obs)
        self._input(ev)
