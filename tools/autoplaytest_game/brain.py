"""Squishy Rush brain. Reads only the fair observation (what is on screen: HUD numbers, visible
buttons with their labels and positions, the open dialog's text, toasts, the hint, the toy's position)
and acts with clicks, holds, drags and keys. Personas keep their styles:
  beginner    reads the hint and does what it says, presses the big obvious button, gives up on menus fast
  explorer    opens every button and tab once, reads dialogs, tries every challenge it can find
  survivor    "optimiser": spends coins on the best visible deal, unlocks squishies as soon as it can
  risk_taker  tries the fancy moves (perfect release, stretch) and takes every challenge and ad offer
  speedrunner taps as fast as it can and buys whatever is affordable, never reads
  adversarial resizes, hides the tab, reloads, spams, clicks during animations and dialogs
  chaos       random input everywhere"""
from __future__ import annotations

from autoplaytest.personas import Brain

CLOSE_WORDS = ("close", "✕", "not yet", "later", "back", "keep", "no thanks", "done", "just squish", "return")
AD_WORDS = ("ad", "▶")


class GameBrain(Brain):
    def __post_init__(self):
        super().__post_init__()
        self.clicked: dict[str, int] = {}
        self.dialog_steps = 0
        self.steps = 0

    # ---- helpers -------------------------------------------------------------------------------
    def btns(self, obs, kind=None, enabled=True):
        out = [b for b in (obs.get("ui") or {}).get("buttons") or [] if (kind is None or b.get("kind") == kind) and not (enabled and b.get("disabled"))]
        return out

    def click(self, b, why):
        key = b.get("id") or b.get("text") or b.get("name")
        self.clicked[key] = self.clicked.get(key, 0) + 1
        return {"do": "click", "x": b["x"], "y": b["y"], "why": f"{why}: {b.get('text') or b.get('name')}"[:120]}

    def toy(self, obs):
        t = obs.get("toy") or {}
        return t.get("screen")

    def is_ad(self, b):
        t = (b.get("text") or "").lower()
        return "▶" in t or "optional ad" in t or b.get("kind") == "ad"

    # ---- decision ------------------------------------------------------------------------------
    def decide(self, obs: dict) -> list[dict]:
        self.steps += 1
        self.last_choice = None
        p = self.persona
        if p.weird and self.rng.random() < p.weird:
            return self.quirk(obs)
        if p.name in ("skilled", "masher"):
            return self.skill_step(obs)
        if obs.get("dialog"):
            return self.dialog(obs)
        self.dialog_steps = 0
        if obs.get("phase") == "asmr":  # a real player finds the "Done" button after a few seconds
            self.asmr_steps = getattr(self, "asmr_steps", 0) + 1
            done = next((b for b in self.btns(obs) if b.get("id") == "exitInspect"), None)
            if done and self.asmr_steps > 6:
                self.asmr_steps = 0
                return [self.click(done, "leave ASMR mode (Done)")]
        if obs.get("phase") == "challenge":
            return self.challenge(obs)
        cands = [(n, a) for n, a in self.options(obs) if a]
        if not cands:
            return [{"do": "wait", "ms": 600, "why": "nothing to do"}]
        names = [n for n, _ in cands]
        f = {"coins": "lots" if (obs.get("coins") or 0) > 1000 else "few", "dlg": "no"}
        choice = self.policy.choose(f, names)
        from autoplaytest import rl
        self.last_choice = (rl.key(f), choice)
        if choice == "machines":
            self.seen_machines = True
        return dict(cands)[choice]

    def skill_step(self, obs):
        """Round-2 skill test: same shopping and menu handling for both, only the squeeze differs."""
        if obs.get("dialog"):
            return self.dialog(obs)
        if obs.get("phase") == "asmr":
            done = next((b for b in self.btns(obs) if b.get("id") == "exitInspect"), None)
            if done:
                return [self.click(done, "leave ASMR mode (Done)")]
        if obs.get("phase") == "challenge":
            return self.challenge(obs)
        self.steps += 1
        allshop = [b for b in self.btns(obs, "shop") if b.get("text")]
        tabs = [b for b in allshop if (b.get("text") or "").strip() in ("Upgrades", "Machines")]
        shop = [b for b in allshop if b not in tabs]
        goal = next((b for b in self.btns(obs) if b.get("id") == "goal"), None)
        if goal and "unlock" in (goal.get("text") or "").lower():
            return [self.click(goal, "unlock the new squishy")]
        mach = next((b for b in tabs if b["text"].strip() == "Machines"), None)
        if mach and (obs.get("coins") or 0) > 150 and not getattr(self, "seen_machines", False):
            self.seen_machines = True
            return [self.click(mach, "look at the Machines tab")]
        if shop and self.steps % 3 == 0:
            return [self.click(shop[0], "buy")]
        golden = next((b for b in self.btns(obs) if b.get("id") == "golden"), None)
        if golden:
            return [self.click(golden, "grab the golden coin")]
        toy = self.toy(obs)
        if not toy:
            return [{"do": "wait", "ms": 400, "why": "no toy visible"}]
        if self.persona.name == "skilled":
            return [{"do": "hold_at", "x": toy[0], "y": toy[1], "ms": 1250, "why": "hold until it shakes, let go (perfect)"}]
        return [{"do": "taps", "x": toy[0], "y": toy[1], "n": 12, "gap": 0.07, "jitter": 20, "why": "mash"}]

    def options(self, obs):
        p = self.persona.name
        toy = self.toy(obs)
        hint = " ".join((obs.get("ui") or {}).get("texts") or []).lower()
        allshop = [b for b in self.btns(obs, "shop") if b.get("text")]
        tabs = [b for b in allshop if (b.get("text") or "").strip() in ("Upgrades", "Machines")]
        shop = [b for b in allshop if b not in tabs]  # the two tabs are not purchases
        # A player who has coins and no passive income eventually looks at the Machines tab.
        mach = next((b for b in tabs if b["text"].strip() == "Machines"), None)
        if mach and (obs.get("coins") or 0) > 150 and not getattr(self, "seen_machines", False) and self.steps > 15 and p != "chaos":
            yield "machines", [self.click(mach, "look at the Machines tab")]
        goal = next((b for b in self.btns(obs) if b.get("id") == "goal"), None)
        # The obvious call to action first: an affordable new squishy shown on the goal card.
        if goal and "unlock" in (goal.get("text") or "").lower():
            yield "goal", [self.click(goal, "the goal card says I can unlock it")]
        if p == "speedrunner" and toy:
            yield "tap", [{"do": "taps", "x": toy[0], "y": toy[1], "n": 12, "gap": 0.07, "jitter": 20, "why": "tap tap tap"}]
        # A real beginner also buys the affordable (highlighted) upgrade row once they notice it.
        if p == "beginner" and self.steps > 4:
            aff = [b for b in shop if b.get("kind") == "shop" and (b.get("w") or 0) > 150]
            if aff and self.rng.random() < 0.5:
                yield "buy", [self.click(aff[0], "buy the first upgrade I can afford")]
        if p in ("survivor", "speedrunner", "explorer", "risk_taker") and shop and self.rng.random() < 0.5:
            best = [b for b in shop if "best value" in (b.get("text") or "").lower()] or shop
            yield "buy", [self.click(self.rng.choice(best) if p != "survivor" else best[0], "buy")]
        if toy and ("hold" in hint or p in ("risk_taker", "survivor")) and self.rng.random() < 0.5:
            yield "perfect", [{"do": "hold_at", "x": toy[0], "y": toy[1], "ms": self.rng.choice([1150, 1300, 1450]), "why": "hold until it shakes, then let go"}]
        if toy and ("drag" in hint or "stretch" in hint or p == "risk_taker") and self.rng.random() < 0.4:
            yield "stretch", [{"do": "drag", "x": toy[0], "y": toy[1], "dx": self.rng.choice([-1, 1]) * 140, "dy": -60, "ms": 500, "why": "stretch it"}]
        if p in ("explorer", "risk_taker") or (p == "beginner" and self.steps > 30):
            hud = [b for b in self.btns(obs, "hud") if b.get("id") not in ("stage", "bumpBtn", "golden")]
            fresh = [b for b in hud if self.clicked.get(b.get("id") or b.get("text") or b.get("name"), 0) == 0]
            if fresh and self.rng.random() < (0.5 if p == "explorer" else 0.15):
                yield "explore", [self.click(self.rng.choice(fresh), "what does this do")]
        golden = next((b for b in self.btns(obs) if b.get("id") == "golden"), None)
        if golden:
            yield "golden", [self.click(golden, "grab the golden coin")]
        if toy:
            n = {"beginner": 4, "chaos": 3}.get(p, 7)
            yield "tap", [{"do": "taps", "x": toy[0], "y": toy[1], "n": n, "gap": 0.16 if p == "beginner" else 0.1, "jitter": 25, "why": "squeeze the toy"}]
        bump = next((b for b in self.btns(obs) if b.get("id") == "bumpBtn"), None)
        if bump:
            yield "bump", [self.click(bump, "the big Bump button")]
        if obs.get("viewport", [0])[0] > 700 and self.rng.random() < 0.2:
            yield "keys", [{"do": "press", "key": "Space", "why": "the hint says Space works"}] * 4

    def dialog(self, obs):
        self.dialog_steps += 1
        # The observation lists the first open <dialog> in the DOM, but a second one (for example "You earned
        # Toastie!") can sit on top of it. A real player sees the top one and presses its button or Escape.
        sig = (obs.get("dialog") or {}).get("id")
        self.same_dlg = getattr(self, "same_dlg", 0) + 1 if sig == getattr(self, "last_dlg", None) else 1
        self.last_dlg = sig
        if self.same_dlg > 4:
            return [{"do": "press", "key": "Escape", "why": "this dialog will not go away, try Escape (a second dialog may be on top)"},
                    {"do": "wait", "ms": 400, "why": "see what happened"}]
        p = self.persona.name
        bs = [b for b in self.btns(obs, "dialog") if b.get("text") or b.get("name")]
        if not bs:
            return [{"do": "press", "key": "Escape", "why": "dialog with no buttons I can see"}]
        close = [b for b in bs if any(w in (b.get("text") or b.get("name") or "").lower() for w in CLOSE_WORDS)]
        if self.dialog_steps > (3 if p in ("beginner", "speedrunner") else 8):
            self.dialog_steps = 0
            return [self.click(close[0], "had enough of this screen")] if close else [{"do": "press", "key": "Escape", "why": "get out"}]
        back = next((b for b in bs if b.get("id") == "resultBack"), None)
        if back and self.clicked.get("resultAgain", 0) >= 2 and self.rng.random() < 0.8:
            self.clicked["resultAgain"] = 0  # a real player stops retrying a challenge after a couple of tries
            return [self.click(back, "enough retries, back to the toy")]
        ads = [b for b in bs if self.is_ad(b)]
        if ads and p == "risk_taker" and self.rng.random() < 0.6:
            return [self.click(ads[0], "sure, watch the ad")]
        actions = [b for b in bs if b not in close and not self.is_ad(b) and b.get("kind") == "dialog"]
        if p == "explorer" and actions:
            fresh = [b for b in actions if self.clicked.get(b.get("id") or b.get("text") or b.get("name"), 0) == 0] or actions
            return [self.click(self.rng.choice(fresh), "try this"), {"do": "wait", "ms": 500, "why": "read it"}]
        if p == "beginner":
            primary = [b for b in bs if not self.is_ad(b) and b.get("name", "").startswith("btn")] or bs
            return [{"do": "wait", "ms": 1500, "why": "reading"}, self.click(primary[-1], "the big button")]
        pick = self.rng.choice(actions) if actions and self.rng.random() < 0.5 else (close[0] if close else bs[-1])
        return [self.click(pick, "choose")]

    def challenge(self, obs):
        toy = self.toy(obs)
        texts = " ".join((obs.get("ui") or {}).get("texts") or []).lower()
        if not toy:
            return [{"do": "wait", "ms": 500, "why": "waiting for the challenge"}]
        if "stretch" in texts or "drag" in texts or "pull" in texts:
            return [{"do": "drag", "x": toy[0], "y": toy[1], "dx": 160, "dy": -40, "ms": 500, "hold": 600, "why": "challenge says stretch"}]
        if "perfect" in texts or "hold" in texts or "rise" in texts or "let go" in texts or "steam" in texts:
            return [{"do": "hold_at", "x": toy[0], "y": toy[1], "ms": 1300, "why": "challenge wants perfect releases"}]
        return [{"do": "taps", "x": toy[0], "y": toy[1], "n": 8, "gap": 0.09, "jitter": 30, "why": "challenge: tap"}]

    def quirk(self, obs):
        vp = obs.get("viewport") or [1216, 684]
        r = self.rng.random()
        from .adapter import VIEWS
        if self.persona.name == "adversarial":
            if r < 0.08:
                return [{"do": "resize", **self.rng.choice(VIEWS), "why": "change the window size"}]
            if r < 0.12:
                return [{"do": "hide", "ms": self.rng.choice([1500, 6000]), "why": "switch to another tab"}]
            if r < 0.14:
                return [{"do": "reload", "why": "refresh the page"}]
            if r < 0.3:
                bs = self.btns(obs)
                if bs:
                    b = self.rng.choice(bs)
                    return [self.click(b, "spam")] * self.rng.randint(2, 6)
            if r < 0.4:
                return [{"do": "press", "key": self.rng.choice(["Escape", "Tab", "Enter", "Space", "ArrowDown"]), "why": "random key"}] * self.rng.randint(1, 5)
        if r < 0.6:
            return [{"do": "click", "x": self.rng.randint(0, vp[0] - 1), "y": self.rng.randint(0, vp[1] - 1), "why": "random click"}]
        toy = self.toy(obs) or [vp[0] // 2, vp[1] // 2]
        if r < 0.8:
            return [{"do": "drag", "x": toy[0], "y": toy[1], "dx": self.rng.randint(-400, 400), "dy": self.rng.randint(-300, 300), "ms": self.rng.randint(80, 900), "why": "fling"}]
        return [{"do": "hold_at", "x": toy[0], "y": toy[1], "ms": self.rng.randint(100, 4000), "why": "random hold"}]
