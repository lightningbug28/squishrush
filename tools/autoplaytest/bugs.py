"""Deduplicated bug filing (references/reporting.md).

Always keeps playtest/store/bugs.json (the source for the artifact page) and one markdown note
per signature, in the configured notes dir (an Obsidian vault folder, docs folder, or
playtest/bugs). Posting to an outside tracker is left to the agent, after the user agrees."""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path

SEVERITY = {"error": "critical", "assert": "major", "warn": "minor"}
ORDER = {"critical": 0, "major": 1, "minor": 2}


def signature(check: dict) -> str:
    norm = re.sub(r":\d+", "", check["id"])
    norm = re.sub(r"0x[0-9a-fA-F]+", "", norm)
    return hashlib.sha1(f"{check.get('side', '')}|{norm}".encode()).hexdigest()[:10]


def notes_dir(cfg) -> Path:
    st = cfg["store"]
    return (cfg.root / st["dir"]) if st.get("kind") == "markdown" and st.get("dir") else cfg.pt


def link(cfg, stem: str, rel_from: Path | None = None) -> str:
    return f"[[{stem}]]" if cfg["store"].get("wikilinks") else f"[{stem}](Bugs/{stem}.md)"


def _db_path(cfg) -> Path:
    return cfg.pt / "store" / "bugs.json"


def load_db(cfg) -> dict:
    p = _db_path(cfg)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"bugs": {}}


def save_db(cfg, db: dict) -> None:
    p = _db_path(cfg)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(db, indent=2), encoding="utf-8")


def _status_from_note(note: Path) -> str | None:
    if not note.exists():
        return None
    m = re.search(r"^status: (\S+)", note.read_text(encoding="utf-8"), re.M)
    return m.group(1) if m else None


def alert(cfg, title: str, text: str) -> None:
    a = cfg.pt / "ALERTS.md"
    a.parent.mkdir(parents=True, exist_ok=True)
    with a.open("a", encoding="utf-8") as f:
        f.write(f"- {time.strftime('%Y-%m-%d %H:%M')} **{title}**: {text}\n")
    try:
        if sys.platform == "win32":
            ps = ("Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing;"
                  "$n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Warning; $n.Visible = $true;"
                  f"$n.ShowBalloonTip(8000, {json.dumps(title[:60])}, {json.dumps(text[:200])}, 'Warning'); Start-Sleep 9; $n.Dispose()")
            subprocess.Popen(["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x08000000)
        elif sys.platform == "darwin":
            subprocess.Popen(["osascript", "-e", f"display notification {json.dumps(text[:200])} with title {json.dumps(title[:60])}"])
        else:
            subprocess.Popen(["notify-send", title[:60], text[:200]])
    except OSError:
        pass


def file(cfg, check: dict, session, bundle: Path) -> Path:
    sig = signature(check)
    stem = f"BUG-{sig}"
    bugdir = notes_dir(cfg) / "Bugs"
    bugdir.mkdir(parents=True, exist_ok=True)
    note = bugdir / f"{stem}.md"
    sev = SEVERITY.get(check.get("severity", "warn"), "minor")
    now = time.strftime("%Y-%m-%d %H:%M")
    rel = bundle.relative_to(cfg.root).as_posix()
    occ = f"- {now} · `{session.id}` · persona **{session.p.name}** · seed {session.seed} · bundle `{rel}`\n"
    db = load_db(cfg)
    rec = db["bugs"].get(sig)
    status = _status_from_note(note) or (rec or {}).get("status") or "open"
    if rec or note.exists():
        rec = rec or {"id": check["id"], "severity": sev, "first_seen": now, "count": 0}
        rec["count"] += 1
        rec["last_seen"] = now
        if status == "fixed":
            status = "regressed"
            alert(cfg, f"{cfg['game']} regression", f"{check['id']} is back")
        rec["status"] = status
        if note.exists():
            text = note.read_text(encoding="utf-8")
            text = re.sub(r"^count: \d+", f"count: {rec['count']}", text, flags=re.M)
            text = re.sub(r"^last_seen: .*", f"last_seen: {now}", text, flags=re.M)
            text = re.sub(r"^status: \S+", f"status: {status}", text, flags=re.M)
            note.write_text(text.rstrip("\n") + "\n" + occ, encoding="utf-8")
    else:
        rec = {"id": check["id"], "severity": sev, "status": "open", "count": 1, "first_seen": now, "last_seen": now,
               "side": check.get("side"), "msg": check.get("msg"), "persona": session.p.name, "seed": session.seed,
               "bundle": rel, "replay": f"python -m autoplaytest.run replay \"{rel}/repro.json\""}
        trace = (check.get("trace") or "").strip()
        body = (
            f"---\ntags: [playtest, bug]\nsignature: {sig}\ncheck: {json.dumps(check['id'])}\nseverity: {sev}\n"
            f"side: {check.get('side', '?')}\nstatus: open\ncount: 1\nfirst_seen: {now}\nlast_seen: {now}\n---\n"
            f"# {check['id']}\n\n**{sev.upper()}** · {check.get('side')} · found by the **{session.p.name}** playtester\n\n"
            f"> {check.get('msg')}\n\n## Context\n```json\n{json.dumps(check.get('ctx'), indent=2)}\n```\n\n"
            f"## Stack trace\n```\n{trace or '(none)'}\n```\n\n"
            f"## Reproduce\n1. `{rec['replay']}`\n2. By hand: seed **{session.seed}**, persona {session.p.name}; "
            f"inputs in `{rel}/recent_actions.json`.\n3. State at the failure: `{rel}/oracle.json`; screenshot `{rel}/screenshot.png`.\n\n"
            "## Diagnosis\n(to fill in after investigating)\n\n## Proposed fix\n(to fill in; waits for the user's approval, never applied automatically)\n\n"
            "## Regression test\n- [ ] add a `playtest/regressions/` scenario once fixed\n\n## Occurrences\n" + occ)
        note.write_text(body, encoding="utf-8")
        if sev == "critical":
            alert(cfg, f"{cfg['game']} critical bug", f"{check['id']}: {check.get('msg', '')}")
    db["bugs"][sig] = rec
    save_db(cfg, db)
    write_index(cfg)
    return note


def sync_status(cfg) -> None:
    """Pull status edits the user made in the notes back into bugs.json."""
    db = load_db(cfg)
    for sig, rec in db["bugs"].items():
        s = _status_from_note(notes_dir(cfg) / "Bugs" / f"BUG-{sig}.md")
        if s:
            rec["status"] = s
    save_db(cfg, db)


def write_index(cfg) -> None:
    sync_status(cfg)
    db = load_db(cfg)
    rows = sorted(db["bugs"].items(), key=lambda kv: (ORDER.get(kv[1]["severity"], 3), -kv[1]["count"]))
    lines = ["---", "tags: [playtest, index]", "---", "# Bug Index", "",
             "Filed by the autonomous playtester, deduplicated by signature. Set `status: fixed` in a bug note once its fix "
             "and regression test land; if it fires again it is reopened as `regressed`.", "",
             "| Bug | Severity | Status | Count | Last seen | Check |", "|---|---|---|---|---|---|"]
    for sig, r in rows:
        lines.append(f"| {link(cfg, 'BUG-' + sig)} | {r['severity']} | {r['status']} | {r['count']} | {r['last_seen']} | `{r['id']}` |")
    if not rows:
        lines.append("| (none yet) | | | | | |")
    (notes_dir(cfg) / "Bug Index.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
