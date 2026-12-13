"""Game-feel and fun critic (references/feel.md).

Turns one session into an intensity timeline and judges it the way a player would talk about it:
pacing, tension, frustration, agency, discovery, reward cadence and fairness, each 0-10 with
the evidence (times, phases, numbers) behind it, plus a fun score weighted by what this persona
enjoys. The judgments are subjective by design, but every one points at a moment you can replay.

It learns per game: rolling norms of every metric (so "boring" means boring *for this game*) and
the mean fun score per game version (so a code change that made the game duller shows up).
It never feeds the agents' reward: the agents learn to play well, this judges the game.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

# beats: things a player notices as "something happened"
BEATS = {"item", "store", "vital", "progress", "escape", "grab", "hurt", "phase", "threat"}
GAINS = {"item", "store", "vital", "progress", "escape"}
DIMS = ["pacing", "tension", "frustration", "agency", "discovery", "rewards", "fairness"]
# what each persona enjoys (weights over DIMS; frustration and fairness are "less is better" already)
TASTE = {
    "beginner":    {"pacing": 1, "tension": 0.5, "frustration": 2, "agency": 1, "discovery": 1, "rewards": 1.5, "fairness": 2},
    "explorer":    {"pacing": 1, "tension": 0.5, "frustration": 1, "agency": 1, "discovery": 2.5, "rewards": 1, "fairness": 1},
    "survivor":    {"pacing": 1.5, "tension": 1, "frustration": 1, "agency": 1.5, "discovery": 0.5, "rewards": 1.5, "fairness": 1.5},
    "risk_taker":  {"pacing": 1.5, "tension": 2.5, "frustration": 0.5, "agency": 1.5, "discovery": 0.5, "rewards": 1, "fairness": 1},
    "speedrunner": {"pacing": 2, "tension": 1, "frustration": 1.5, "agency": 1, "discovery": 0.5, "rewards": 2, "fairness": 1},
}
DEFAULT_TASTE = {d: 1.0 for d in DIMS}


def default_row(prev: dict, obs: dict) -> dict:
    """Feel inputs from the generic observation schema (threats with distance, vitals with *Max)."""
    threat = 0.0
    for t in obs.get("threats") or []:
        threat = max(threat, 1 - min(1.0, (t.get("distance") or 40) / 40))
    low = 0.0
    vit = obs.get("vitals") or {}
    for k, v in vit.items():
        mx = vit.get(k + "Max")
        if mx and not k.endswith("Max") and v is not None:
            low = max(low, 1 - min(1.0, (v / mx) / 0.3))
    return {"threat": round(threat, 2), "low": round(low, 2), "mv": _dist(prev.get("pos"), obs.get("pos")),
            "ph": obs.get("phase")}


def _dist(a, b) -> float:
    if not a or not b:
        return 0.0
    return round(math.dist(a, b), 1)


def _clamp(x: float, lo: float = 0.0, hi: float = 10.0) -> float:
    return max(lo, min(hi, x))


def _band(x: float, lo: float, hi: float, width: float) -> float:
    """10 inside [lo, hi], falling off linearly over `width` outside it."""
    if lo <= x <= hi:
        return 10.0
    d = lo - x if x < lo else x - hi
    return _clamp(10 * (1 - d / width))


def intensity(rows: list[dict]) -> list[float]:
    out, e = [], 0.0
    prev_t = rows[0]["t"] if rows else 0
    for r in rows:
        p = r.get("parts", {})
        f = r.get("f", {})
        spike = 1.0 if ("grab" in p or "hurt" in p) else 0.0
        x = max(f.get("threat", 0), 0.7 * f.get("low", 0), spike)
        dt = max(0.1, r["t"] - prev_t)
        prev_t = r["t"]
        k = 1 - math.exp(-dt / 4)  # ~4 s smoothing: a player's sense of tension, not a sensor
        e = max(x, e + (x - e) * k) if spike else e + (x - e) * k
        out.append(round(e, 3))
    return out


def analyze(rows: list[dict], persona: str, unfair: int = 0, end: str = "") -> dict:
    rows = [r for r in rows if "t" in r]
    if len(rows) < 10:
        return {"skipped": "too short"}
    t0, t1 = rows[0]["t"], rows[-1]["t"]
    mins = max(0.1, (t1 - t0) / 60)
    I = intensity(rows)
    calm = sum(1 for x in I if x < 0.15) / len(I)
    tense = sum(1 for x in I if x > 0.5) / len(I)
    peaks, above, onsets = 0, False, []
    for r, x in zip(rows, I):
        if x > 0.5 and not above:
            peaks += 1
            onsets.append(r["t"])
        above = x > 0.5 if not above else x > 0.35  # hysteresis
    # beats and lulls
    beats, gains = [], []
    last_ph = rows[0].get("f", {}).get("ph")
    for r in rows:
        p = set(r.get("parts", {}))
        ph = r.get("f", {}).get("ph")
        if ph != last_ph:
            p.add("phase")
            last_ph = ph
        if p & BEATS:
            beats.append(r["t"])
        if p & GAINS:
            gains.append(r["t"])
    beats += onsets
    beats = sorted(set(beats))

    def gaps(ts):
        pts = [t0] + ts + [t1]
        return [(b - a, a) for a, b in zip(pts, pts[1:])]

    lull, lull_at = max(gaps(beats), default=(0, t0))
    gain_gaps = sorted(g for g, _ in gaps(gains))
    gain_med = gain_gaps[len(gain_gaps) // 2] if gain_gaps else t1 - t0
    stuck = [r for r in rows if "stuck" in r.get("parts", {})]
    stuck_frac = len(stuck) / len(rows)
    run, worst, worst_at, start = 0, 0, t0, t0
    for r in rows:
        if "stuck" in r.get("parts", {}):
            if run == 0:
                start = r["t"]
            run += 1
            if r["t"] - start > worst:
                worst, worst_at = r["t"] - start, start
        else:
            run = 0
    grabs = sum(1 for r in rows if "grab" in r.get("parts", {}))
    escapes = sum(1 for r in rows if "escape" in r.get("parts", {}))
    hurts = sum(1 for r in rows if "hurt" in r.get("parts", {}))
    novel = [r["t"] for r in rows if "novel" in r.get("parts", {})]
    half = t0 + (t1 - t0) / 2
    nov_a = sum(1 for t in novel if t < half)
    nov_b = len(novel) - nov_a
    up = end.upper()
    died = any(w in up for w in ("DIED", "DRAGGED", "COLLAPSED", "STARVED", "DROWNED", "TAKEN", "CAUSE="))
    # the cause decides how a death is judged: a slow starvation is attrition, not a scare, and
    # "build-up" before it says nothing about fairness (games report it as cause=..., else the
    # run-over screen's own words are used)
    cause = None
    if died:
        for key, words in (("hunger", ("CAUSE=HUNGER", "STARV")), ("drowned", ("CAUSE=DROWNED", "DROWN", "OUT OF AIR")),
                           ("taken", ("CAUSE=TAKEN", "TAKEN", "DRAGGED"))):
            if any(w in up for w in words):
                cause = key
                break
    attrition = cause == "hunger"
    warn = None
    if died and not attrition:  # how long since the last calm moment before the end
        for r, x in zip(reversed(rows), reversed(I)):
            if x < 0.15:
                warn = round(t1 - r["t"], 1)
                break
        warn = warn if warn is not None else round(t1 - t0, 1)

    m = {"minutes": round(mins, 1), "calm": round(calm, 2), "tense": round(tense, 2),
         "peaks_per_min": round(peaks / mins, 2), "longest_lull": round(lull), "lull_at": round(lull_at - t0),
         "gain_gap_median": round(gain_med), "gains_per_min": round(len(gains) / mins, 2),
         "stuck_frac": round(stuck_frac, 2), "worst_stuck": round(worst), "worst_stuck_at": round(worst_at - t0),
         "grabs": grabs, "escapes": escapes, "hurts": hurts, "unfair": unfair,
         "novel_per_min": round(len(novel) / mins, 2), "novel_late_ratio": round(nov_b / max(1, nov_a), 2),
         "died": died, "death_cause": cause, "death_warning": warn}
    phase_at = {round(r["t"] - t0): r.get("f", {}).get("ph") for r in rows}

    def ph(sec):
        k = min(phase_at, key=lambda s: abs(s - sec))
        return phase_at[k] or "?"

    s = {
        "pacing": _clamp(_band(m["peaks_per_min"], 0.4, 2.0, 1.5) - max(0, m["longest_lull"] - 60) / 15),
        "tension": _band(m["tense"], 0.12, 0.45, 0.12),
        "frustration": _clamp(10 - m["stuck_frac"] * 25 - m["worst_stuck"] / 8 - m["unfair"] * 2),
        "agency": _clamp(10 * (m["escapes"] + 1) / (m["grabs"] + 1) if m["grabs"] else 7 + min(3, m["peaks_per_min"] * 2) - m["hurts"] * 0.3),
        "discovery": _clamp(m["novel_per_min"] * 2.5) * (0.7 + 0.3 * min(1, m["novel_late_ratio"])),
        "rewards": _band(m["gain_gap_median"], 0, 45, 90),
        # starving when food barely turned up is the game's fault, not the player's
        "fairness": _clamp(10 - m["unfair"] * 3 - (4 if died and warn is not None and warn < 5 else 0)
                           - (3 if attrition and m["gain_gap_median"] > 90 else 0)),
    }
    s = {k: round(v, 1) for k, v in s.items()}
    taste = TASTE.get(persona, DEFAULT_TASTE)
    fun = round(sum(s[d] * taste[d] for d in DIMS) / sum(taste.values()), 1)

    notes, kinds = [], []

    def note(kind: str, text: str) -> None:
        kinds.append(kind)
        notes.append(text)
    if m["longest_lull"] > 60:
        note("lull", f"Nothing happened for {m['longest_lull']} s (from {m['lull_at']} s, {ph(m['lull_at'])}). I was just swimming around.")
    if m["tense"] < 0.08:
        note("flat", f"It never got scary: tense only {round(m['tense']*100)}% of the time.")
    elif m["tense"] > 0.6:
        note("pressure", f"Too much pressure: tense {round(m['tense']*100)}% of the time, no room to breathe.")
    if m["worst_stuck"] > 15:
        note("stuck", f"Stuck for {m['worst_stuck']} s at {m['worst_stuck_at']} s ({ph(m['worst_stuck_at'])}); the controls were fighting me.")
    if m["gain_gap_median"] > 60:
        note("slow_rewards", f"Rewards came slowly: usually {m['gain_gap_median']} s between finding or storing anything.")
    if attrition:
        note("starved", f"I starved after {m['minutes']} min. That is a slow drain, not a scare; it only feels fair "
                        "if food was findable and the warning was clear.")
    elif died and warn is not None and warn < 5:
        note("cheap_death", f"The death came out of nowhere ({cause or 'unknown cause'}): {warn} s from calm to over.")
    elif died:
        note("earned_death", f"The death ({cause or 'unknown cause'}) had {warn} s of build-up; it felt earned.")
    if m["grabs"] and not m["escapes"]:
        note("helpless", f"Grabbed {m['grabs']} time(s) and never got out; it felt helpless.")
    if m["novel_late_ratio"] < 0.3 and m["minutes"] > 3:
        note("exhausted", "By the second half I had seen everything I could reach.")
    if m["peaks_per_min"] >= 0.4 and m["longest_lull"] <= 60 and m["tense"] >= 0.12:
        note("rhythm", "Good rhythm: calm stretches broken up by real scares.")
    if not notes:
        note("none", "Nothing stood out either way.")
    return {"persona": persona, "fun": fun, "scores": s, "metrics": m, "notes": notes, "kinds": kinds, "curve": I[:: max(1, len(I) // 120)]}


# ---------------------------------------------------------------------------- learning (norms)
def norms_path(knowledge_dir: Path) -> Path:
    return Path(knowledge_dir) / "feel.json"


def compare(knowledge_dir: Path, result: dict, version: str | None = None) -> dict:
    """Judge this session against the game's own history, then add it to that history."""
    if "scores" not in result:
        return result
    p = norms_path(knowledge_dir)
    k = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"n": 0, "stats": {}, "versions": {}}
    rel = []
    for name, v in list(result["scores"].items()) + [("fun", result["fun"])]:
        st = k["stats"].get(name)
        if st and st["n"] >= 5:
            sd = math.sqrt(st["m2"] / (st["n"] - 1)) or 0.5
            z = (v - st["mean"]) / sd
            if abs(z) >= 1.5:
                rel.append(f"{name} {'much better' if z > 0 else 'much worse'} than usual for this game ({v} vs {st['mean']:.1f})")
                result.setdefault("rel_kinds", []).append(f"{name} {'better' if z > 0 else 'worse'} than usual")
        st = st or {"n": 0, "mean": 0.0, "m2": 0.0}
        st["n"] += 1  # Welford
        d = v - st["mean"]
        st["mean"] += d / st["n"]
        st["m2"] += d * (v - st["mean"])
        k["stats"][name] = st
    if version:
        vv = k["versions"].setdefault(version, {"n": 0, "fun": 0.0, "persona": {}})
        vv["n"] += 1
        vv["fun"] += (result["fun"] - vv["fun"]) / vv["n"]
        pv = vv["persona"].setdefault(result["persona"], {"n": 0, "fun": 0.0})
        pv["n"] += 1
        pv["fun"] += (result["fun"] - pv["fun"]) / pv["n"]
    k["n"] += 1
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(k, indent=1), encoding="utf-8")
    result["relative"] = rel
    return result


def trend(knowledge_dir: Path) -> list[str]:
    """Fun per game version, oldest first, for the report."""
    p = norms_path(knowledge_dir)
    if not p.exists():
        return []
    k = json.loads(p.read_text(encoding="utf-8"))
    return [f"{v[:8]}: fun {d['fun']:.1f} over {d['n']} sessions ("
            + ", ".join(f"{pn} {pd['fun']:.1f}" for pn, pd in d["persona"].items()) + ")"
            for v, d in k["versions"].items()]


def section(run_dirs: list[Path], knowledge_dir: Path) -> list[str]:
    """Markdown 'Game feel' section for a report over these session folders."""
    rows = []
    for d in run_dirs:
        f = Path(d) / "feel.json"
        if f.exists():
            r = json.loads(f.read_text(encoding="utf-8"))
            if "fun" in r:
                rows.append((Path(d).name, r))
    L = ["", "## Game feel (subjective)",
         "How each session *felt*, judged by `feel.py` from an intensity timeline: pacing, tension, frustration, agency, "
         "discovery, reward cadence and fairness, each 0-10 (higher is better), and fun weighted by what that persona enjoys. "
         "These are opinions backed by timestamps: replay the moment before acting on one.", ""]
    if not rows:
        return L + ["- no session in this report has a feel judgment yet"]
    L += ["| Session | Fun | " + " | ".join(d.capitalize() for d in DIMS) + " |", "|---|---" + "|---" * len(DIMS) + "|"]
    for name, r in rows:
        L.append(f"| {name} | **{r['fun']}** | " + " | ".join(str(r['scores'][d]) for d in DIMS) + " |")
    means = {d: sum(r["scores"][d] for _, r in rows) / len(rows) for d in DIMS}
    worst = sorted(means, key=means.get)[:2]
    L += ["", f"Average fun **{sum(r['fun'] for _, r in rows) / len(rows):.1f}**. Weakest: "
          + ", ".join(f"{d} ({means[d]:.1f})" for d in worst) + ".", "", "What the testers said:"]
    seen = {}
    for name, r in rows:
        ks = (r.get("kinds") or [n[:30] for n in r["notes"]]) + (r.get("rel_kinds") or r.get("relative", []))
        for kd, n in zip(ks, r["notes"] + r.get("relative", [])):
            seen.setdefault(kd, []).append(f"{r['persona']}: {n}")
    for kd, items in sorted(seen.items(), key=lambda kv: -len(kv[1])):
        L.append(f"- **{kd}** ({len(items)} of {len(rows)} sessions), e.g. {items[0]}" + (f" / {items[1]}" if len(items) > 1 else ""))
    tr = trend(knowledge_dir)
    if tr:
        L += ["", "Fun by game version (oldest first):"] + [f"- {t}" for t in tr]
    return L
