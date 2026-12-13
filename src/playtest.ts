// Autoplaytest hooks: DEVELOPMENT ONLY. main.ts imports this file behind `import.meta.env.DEV`, so a
// production build contains none of it (scripts/check-bundle.mjs fails the build if `__playtest` leaks).
//
// window.__playtest(cmd, args) → JSON, called by tools/autoplaytest_game/bridge.mjs through the
// DevTools protocol. Personas act only through real mouse and keyboard input sent by the bridge.
// observe = what a player can see on screen; oracle = the full save state (reports and bundles only).

type Check = { id: string; severity: "assert" | "warn" | "error"; msg: string; ctx?: unknown; trace?: string; side: "client"; t: number; count: number };

const checks = new Map<string, Check>();
let fresh: Check[] = [];
const samples: unknown[] = [];
const events: unknown[] = [];
const t0 = performance.now();
const now = () => Math.round((performance.now() - t0) / 100) / 10;

/** Never throws. Same id twice = one entry with a count. */
export function check(cond: unknown, id: string, msg: string, ctx?: unknown, severity: Check["severity"] = "assert"): void {
  if (cond) return;
  const old = checks.get(id);
  if (old) { old.count++; return; }
  const c: Check = { id, severity, msg, ctx, trace: new Error().stack?.split("\n").slice(2, 6).join("\n"), side: "client", t: now(), count: 1 };
  checks.set(id, c);
  fresh.push(c);
}
const warn = (cond: unknown, id: string, msg: string, ctx?: unknown) => check(cond, id, msg, ctx, "warn");

/** Seeded Math.random for `?seed=N`, installed before the game creates anything. */
function seedRandom(): number | null {
  const s = Number(new URLSearchParams(location.search).get("seed"));
  if (!Number.isFinite(s) || s <= 0) return null;
  let a = s >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return s;
}

// ---- fair observation ------------------------------------------------------------------------
const visible = (el: Element): DOMRect | null => {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  for (let e: Element | null = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return null;
  }
  if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null;
  // Behind an open modal dialog = not reachable.
  // The top-most open dialog: modals stack, and the first in DOM order may be covered by a later one.
  const open = [...document.querySelectorAll("dialog[open]")];
  const dlg = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("dialog[open]") ?? open[open.length - 1] ?? null;
  if (dlg && !dlg.contains(el)) return null;
  return r;
};
const label = (el: Element) => ((el as HTMLElement).innerText || el.getAttribute("aria-label") || (el as HTMLInputElement).value || "").replace(/\s+/g, " ").trim().slice(0, 80);

function buttons() {
  const out: { name: string; text: string; x: number; y: number; w: number; h: number; disabled?: boolean; kind: string; id?: string }[] = [];
  for (const el of document.querySelectorAll("button, [role=button], [role=tab], [role=radio], input[type=checkbox], input[type=range], summary")) {
    const r = visible(el);
    if (!r) continue;
    const text = label(el);
    const cls = (el as HTMLElement).className?.toString?.() ?? "";
    out.push({
      name: el.id || cls.split(" ")[0] || el.tagName.toLowerCase(), text,
      x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height),
      ...((el as HTMLButtonElement).disabled ? { disabled: true } : {}),
      kind: el.closest(".panel") ? "shop" : el.closest("dialog") ? "dialog" : cls.includes("ad") && cls.includes("btn") ? "ad" : "hud",
      ...(el.id ? { id: el.id } : {}),
    });
  }
  return out;
}

function toyPoint(): [number, number] | null {
  const sh = document.getElementById("shadow");
  const r = sh && visible(sh);
  return r ? [Math.round(r.x + r.width / 2), Math.round(r.y - r.width * 0.35)] : null;
}

const num = (s: string | null | undefined) => {
  const m = (s ?? "").replace(/,/g, "").match(/([\d.]+)\s*([KMBTQ][a-z]?)?/);
  if (!m) return null;
  const mult: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12, Qa: 1e15, Qi: 1e18 };
  return Number(m[1]) * (m[2] ? mult[m[2]] ?? 1e15 : 1);
};
const txt = (id: string) => document.getElementById(id)?.textContent?.trim() ?? "";

function observe() {
  // The top-most open dialog: modals stack, and the first in DOM order may be covered by a later one.
  const open = [...document.querySelectorAll("dialog[open]")];
  const dlg = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("dialog[open]") ?? open[open.length - 1] ?? null;
  const toy = toyPoint();
  const texts = [
    txt("hint"), ...[...document.querySelectorAll(".toast")].map((t) => t.textContent ?? ""),
    document.body.classList.contains("challenge") ? `${txt("modeTitle")} ${txt("modeScore")} ${txt("modeSub")}` : "",
  ].filter(Boolean);
  const coins = num(txt("coins"));
  return {
    inRun: true,
    phase: dlg ? "dialog" : document.body.classList.contains("challenge") ? "challenge" : document.body.classList.contains("inspect") ? "asmr" : "squish",
    coins, rate: txt("rate"),
    objective: (document.getElementById("goal") as HTMLElement | null)?.innerText.replace(/\s+/g, " ").trim(),
    toy: toy ? { name: txt("nameplate"), screen: toy } : null,
    combo: document.querySelector(".combo.on") ? txt("comboText") + " " + txt("comboMult") : "",
    owned: Number((window as any).__squish?.state.owned.length ?? 0), // shown in the Collection header
    dialog: dlg ? { id: dlg.id, title: dlg.querySelector("h2,h3")?.textContent?.trim(), text: (dlg as HTMLElement).innerText.replace(/\s+/g, " ").trim().slice(0, 600) } : null,
    ui: { texts, buttons: buttons(), panels: dlg ? [dlg.id] : ["main"], mouseFree: true },
    viewport: [innerWidth, innerHeight],
  };
}

// ---- requirement and quality checks (CrazyGames rules, see playtest/PLAN.md) -------------------
let lastSweep = 0, frames = 0, worst = 0, last = performance.now(), lastDlg = "";
function frame(): void {
  const t = performance.now();
  const dt = t - last;
  last = t;
  if (!document.hidden && dt > worst) worst = dt;
  frames++;
  if (t - lastSweep > 2000) sweep(t);
  requestAnimationFrame(frame);
}

function sweep(t: number): void {
  const secs = (t - lastSweep) / 1000;
  lastSweep = t;
  const fps = frames / secs;
  frames = 0;
  const sq = (window as any).__squish;
  if (!document.hidden) {
    warn(worst < 250, "perf.long_frame", `a frame took ${Math.round(worst)} ms`, { worst: Math.round(worst) });
    warn(fps > 40 || secs > 5, "perf.low_fps", `${fps.toFixed(0)} fps over ${secs.toFixed(1)} s`, { fps: Math.round(fps) });
  }
  worst = 0;
  if (sq) {
    const s = sq.state;
    check(Number.isFinite(s.coins) && s.coins >= 0, "state.coins_invalid", `coins = ${s.coins}`, { coins: s.coins });
    check(Number.isFinite(s.lifetimeEarned), "state.lifetime_invalid", `lifetimeEarned = ${s.lifetimeEarned}`);
    check(s.owned.includes(s.equipped) || sq.game.temporary, "state.equipped_not_owned", `equipped ${s.equipped} is not owned`);
  }
  const vw = innerWidth, vh = innerHeight;
  const list = buttons();
  for (const b of list) {
    check(b.x - b.w / 2 >= -1 && b.y - b.h / 2 >= -1 && b.x + b.w / 2 <= vw + 1 && b.y + b.h / 2 <= vh + 1 || b.kind === "dialog" || b.kind === "shop",
      `req.button_offscreen:${b.name}`, `"${b.text || b.name}" is partly outside the ${vw}×${vh} frame`, { b, vw, vh });
    warn(b.w >= 24 && b.h >= 24 || b.kind === "shop", `ui.tiny_target:${b.name}`, `"${b.text || b.name}" is only ${b.w}×${b.h} px`, { b, vw, vh });
  }
  // CrazyGames: rewarded-ad buttons must never sit on the active gameplay screen.
  // The top-most open dialog: modals stack, and the first in DOM order may be covered by a later one.
  const open = [...document.querySelectorAll("dialog[open]")];
  const dlg = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("dialog[open]") ?? open[open.length - 1] ?? null;
  for (const el of document.querySelectorAll(".btn.ad")) {
    if (visible(el) && !el.closest("dialog")) check(false, "req.ad_on_gameplay", `ad button "${label(el)}" on the play screen`, { vw, vh });
  }
  // CrazyGames: readable at devicePixelRatio 1. Visible text under 11 px is too small.
  if (devicePixelRatio <= 1) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent?.trim() || el.closest("#boot, .fake-ad, details:not([open])")) continue;
      const f = parseFloat(getComputedStyle(el).fontSize);
      if (f < 11 && visible(el)) warn(false, `req.text_small:${el.className || el.tagName}`, `"${n.textContent.trim().slice(0, 30)}" is ${f.toFixed(1)} px at ${vw}×${vh}`, { f, vw, vh });
    }
  }
  // Overlapping controls (one covering another's centre) can't both be clicked.
  for (const b of list) {
    if (b.kind === "dialog" && !dlg) continue;
    const top = document.elementFromPoint(b.x, b.y);
    const owner = top?.closest("button, [role=button], [role=tab], [role=radio], input, summary, dialog, .toast, .mode-hud");
    const el = document.getElementById(b.id ?? "");
    if (owner && el && owner !== el && !el.contains(owner) && !owner.contains(el) && !owner.matches(".toast"))
      warn(false, `ui.covered:${b.name}`, `"${b.text || b.name}" is covered by ${owner.id || owner.className}`, { b, by: owner.id || owner.className, vw, vh });
  }
  // A dialog left open for minutes with nothing happening, or one with no way out.
  const key = dlg ? dlg.id : "";
  if (key !== lastDlg) { lastDlg = key; events.push({ t: now(), kind: "dialog", id: key || "closed" }); }
  if (dlg) check(list.some((b) => b.kind === "dialog" && !b.disabled), `ui.dialog_no_exit:${dlg.id}`, `dialog ${dlg.id} has no enabled button`, { title: dlg.querySelector("h2,h3")?.textContent });
  // Text cut off inside its box.
  for (const el of document.querySelectorAll<HTMLElement>(".btn, .item .name, .goal-text b, .toast, .hint")) {
    if (visible(el) && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).textOverflow !== "ellipsis")
      warn(false, `ui.text_clipped:${el.id || el.className.split(" ")[0]}`, `"${label(el)}" is wider than its box`, { vw, vh });
  }
  if (sq) samples.push({ t: now(), coins: sq.state.coins, rate: txt("rate"), owned: sq.state.owned.length, phase: observe().phase, fps: Math.round(fps), vw, vh });
  if (samples.length > 600) samples.splice(0, 300);
}

// ---- commands ---------------------------------------------------------------------------------
const commands: Record<string, (args: any) => unknown> = {
  hello: () => ({ ok: true, game: "Squishy Rush", version: (window as any).__squish ? "dev" : "booting", players: 1, seedable: true, ready: !!(window as any).__squish && !document.getElementById("boot") }),
  observe: () => ({ ok: true, obs: observe() }),
  oracle: () => ({ ok: true, oracle: { state: (window as any).__squish?.state, url: location.href, seed: seed } }),
  checks: () => { const out = fresh; fresh = []; return { ok: true, checks: out }; },
  telemetry: () => { const out = { ok: true, samples: samples.splice(0), events: events.splice(0) }; return out; },
  reset: () => { fresh = []; checks.clear(); return { ok: true }; },
  // start / screenshot / input are handled by the bridge (they need a reload or the DevTools protocol).
};

let seed: number | null = null;
export function install(): void {
  seed = seedRandom();
  window.addEventListener("error", (e) => check(false, `error:${(e.message || "").slice(0, 80)}`, e.message, { file: e.filename, line: e.lineno }, "error"));
  window.addEventListener("unhandledrejection", (e) => check(false, `error:rejection ${String(e.reason).slice(0, 70)}`, String(e.reason), undefined, "error"));
  const ce = console.error.bind(console);
  console.error = (...a: unknown[]) => { check(false, `error:console ${String(a[0]).slice(0, 70)}`, a.map(String).join(" "), undefined, "error"); ce(...a); };
  (window as any).__playtest = (cmd: string, args: unknown) => {
    try {
      const f = commands[cmd];
      return f ? f(args ?? {}) : { ok: false, err: `unknown command ${cmd}` };
    } catch (e) {
      return { ok: false, err: String(e) };
    }
  };
  (window as any).__playtestEvent = (e: unknown) => events.push({ t: now(), ...(e as object) });
  requestAnimationFrame(frame);
}
