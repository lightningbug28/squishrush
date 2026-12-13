"""Round-3 probe helpers: scripted checks straight against tools/autoplaytest_game/bridge.mjs (one client at a time).
Usage from a script:  from autoplaytest_game.r3_probe import B;  b = B(); b.start(seed=1, view={...}); b.shot(path)"""
from __future__ import annotations

import base64
import json
import subprocess
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
URL = "http://127.0.0.1:8790"


class B:
    def __init__(self, game="http://localhost:5176/", port=8790):
        global URL
        URL = f"http://127.0.0.1:{port}"
        self.proc = None
        if not self.up():
            self.proc = subprocess.Popen(["node", str(ROOT / "tools/autoplaytest_game/bridge.mjs"), "--port", str(port), "--game", game],
                                         cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            for _ in range(60):
                if self.up():
                    break
                time.sleep(0.5)

    def up(self):
        try:
            self.call("console")
            return True
        except Exception:
            return False

    def call(self, cmd, args=None, timeout=120):
        req = urllib.request.Request(URL, json.dumps({"cmd": cmd, "args": args or {}}).encode())
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read())

    def start(self, seed=1, view=None, **kw):
        a = {"seed": seed, **kw}
        if view:
            a["view"] = view
        return self.call("start", a)

    def ev(self, expr):
        r = self.call("eval", {"expr": expr})
        if not r.get("ok"):
            raise RuntimeError(r)
        return r.get("value")

    def shot(self, path):
        r = self.call("screenshot")
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_bytes(base64.b64decode(r["png"]))
        return str(path)

    def inp(self, *events):
        return self.call("input", {"events": list(events)})

    def click(self, x, y, ms=60):
        return self.inp({"type": "click", "x": x, "y": y, "ms": ms})

    def obs(self):
        return self.call("observe")["obs"]

    def checks(self):
        return self.call("checks")["checks"]

    def toy(self):
        return self.obs()["toy"]["screen"]

    def stop(self):
        if self.proc:
            self.proc.terminate()
