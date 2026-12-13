"""Adapters connect the harness to one running game instance.

An adapter sends the JSON commands (references/interface.md) and turns the action vocabulary
into REAL input: OS/engine input injection, the editor's input API, Playwright, adb. It must not
call gameplay functions to act.

Subclass Adapter for your platform. Override `call`, and either the input primitives
(`hold`, `press`, `click`, `type_text`) or `act` as a whole."""
from __future__ import annotations

import json
import time
import urllib.request
from pathlib import Path


class AdapterError(RuntimeError):
    pass


class Adapter:
    shots_dir: Path | None = None
    players: int = 1

    def __init__(self, **kw):
        self.kw = kw

    # ---- commands -------------------------------------------------------------------------
    def call(self, cmd: str, args: dict | None = None, side: str = "server") -> dict:
        raise NotImplementedError

    def server(self, cmd: str, args: dict | None = None) -> dict:
        return self.call(cmd, args, "server")

    def client(self, cmd: str, args: dict | None = None) -> dict:
        return self.call(cmd, args, "client")

    # ---- lifecycle ------------------------------------------------------------------------
    def launch(self) -> None:
        """Enter play mode / start the dev build. Called once per session."""

    def stop(self) -> None:
        """Leave play mode / close the build."""

    def wait_ready(self, seconds: float = 30) -> dict:
        end = time.time() + seconds
        last = None
        while time.time() < end:
            try:
                r = self.server("hello")
                if r.get("ok"):
                    return r
            except AdapterError as e:
                last = e
            time.sleep(1)
        raise AdapterError(f"game did not answer hello: {last}")

    # ---- input primitives (real input) ----------------------------------------------------
    def hold(self, keys: list[str], ms: int) -> None:
        raise NotImplementedError

    def press(self, key: str) -> None:
        self.hold([key], 60)

    def click(self, x: float, y: float, button: str = "left") -> None:
        raise NotImplementedError

    def type_text(self, text: str) -> None:
        for ch in text:
            self.press(ch)

    def look(self, yaw: float, pitch: float) -> None:
        """Turn the camera like a mouse drag. Default: the hook's `look` command (see engines.md)."""
        self.client("look", {"yaw": yaw, "pitch": pitch})

    def act(self, a: dict, obs: dict) -> None:
        kind = a["do"]
        if kind == "move":
            self.hold(a["keys"], int(a.get("ms", 1000)))
        elif kind == "press":
            self.press(a["key"])
        elif kind == "hold":
            self.hold([a["key"]], int(a.get("ms", 1000)))
        elif kind == "look":
            self.look(a.get("yaw", 0), a.get("pitch", 0))
        elif kind == "fire":
            vp = obs.get("viewport") or [1600, 900]
            self.click(vp[0] / 2, vp[1] / 2, a.get("button", "left"))
        elif kind == "click":
            self.click(a["x"], a["y"], a.get("button", "left"))
        elif kind == "type":
            self.type_text(a["text"])
        elif kind == "wait":
            time.sleep(a.get("ms", 500) / 1000)

    # ---- evidence -------------------------------------------------------------------------
    def screenshot(self) -> Path | None:
        return None

    def console(self) -> str:
        return ""


class HttpAdapter(Adapter):
    """For games that serve the commands on localhost in dev builds:
    POST <url>  {"cmd": "...", "args": {...}, "side": "server|client"}  ->  JSON.

    Input goes through the `input` command, which the game must feed into its own input layer
    (e.g. Godot Input.parse_input_event, Unity InputSystem.QueueStateEvent), so it takes the same
    path as a player's keyboard. `screenshot` returns PNG bytes as base64 in {"png": ...}."""

    def __init__(self, url: str = "http://127.0.0.1:8790", timeout: float = 30, **kw):
        super().__init__(**kw)
        self.url = url
        self.timeout = timeout
        self.n = 0

    def call(self, cmd, args=None, side="server"):
        body = json.dumps({"cmd": cmd, "args": args or {}, "side": side}).encode()
        req = urllib.request.Request(self.url, body, {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except OSError as e:
            raise AdapterError(f"{cmd}: {e}") from e

    def _input(self, events: list[dict]) -> None:
        self.call("input", {"events": events}, "client")

    def hold(self, keys, ms):
        self._input([{"type": "down", "keys": keys}])
        time.sleep(ms / 1000)
        self._input([{"type": "up", "keys": keys}])

    def click(self, x, y, button="left"):
        self._input([{"type": "click", "x": x, "y": y, "button": button}])

    def screenshot(self):
        if not self.shots_dir:
            return None
        r = self.call("screenshot", {}, "client")
        if not r.get("png"):
            return None
        import base64
        self.n += 1
        p = self.shots_dir / f"_shot{self.n}.png"
        p.write_bytes(base64.b64decode(r["png"]))
        return p

    def console(self):
        try:
            return self.call("console", {}, "server").get("text", "")
        except AdapterError as e:
            return str(e)
