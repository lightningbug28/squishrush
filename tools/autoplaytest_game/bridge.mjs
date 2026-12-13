// Autoplaytest bridge: one headless Chrome tab running the dev server, driven over the DevTools protocol.
// Serves the harness's JSON commands on http://127.0.0.1:<port> (POST {cmd, args, side}).
// Game commands go to window.__playtest (src/playtest.ts, dev only). Input is real: CDP mouse, touch
// and key events, the same path a player's hardware takes. Never point it at port 5173 (the owner's save).
//
//   node tools/autoplaytest_game/bridge.mjs [--port 8790] [--game http://localhost:5176/] [--headed]
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg("--port", 8790));
const GAME = arg("--game", "http://localhost:5176/");
if (/:5173\b/.test(GAME)) throw new Error("port 5173 holds the owner's real save: use the test server on 5176");
const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
const dbg = 9500 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), "squish-pt-"));
const chrome = spawn(exe, [...(process.argv.includes("--headed") ? [] : ["--headless=new"]), `--remote-debugging-port=${dbg}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "about:blank"], { stdio: "ignore" });

let target;
for (let i = 0; i < 80 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((t) => t.type === "page"); } catch { /* starting */ }
  if (!target) await new Promise((r) => setTimeout(r, 250));
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const wait = new Map();
const consoleLines = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); return; }
  if (d.method === "Runtime.consoleAPICalled") consoleLines.push(`[${d.params.type}] ${d.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`);
  if (d.method === "Runtime.exceptionThrown") consoleLines.push(`[exception] ${d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text}`);
  if (consoleLines.length > 400) consoleLines.splice(0, 200);
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "evaluate failed");
  return r.result?.result?.value;
};
await send("Runtime.enable");
await send("Page.enable");

// Viewport: CrazyGames' iframe sizes at devicePixelRatio 1 by default; the session's start args may pick another.
let view = { w: 1216, h: 684, dpr: 1, mobile: false };
async function applyView(v) {
  view = { ...view, ...v };
  await send("Emulation.setDeviceMetricsOverride", { width: view.w, height: view.h, deviceScaleFactor: view.dpr, mobile: view.mobile });
  await send("Emulation.setTouchEmulationEnabled", { enabled: !!view.mobile, maxTouchPoints: view.mobile ? 5 : 0 });
}

// Round-2 refresh-rate probe: `start` with {raf_hz: N} replaces requestAnimationFrame with a timer that fires at N Hz
// (timestamps advance by 1000/N each call), so the page behaves as if the display ran at N Hz. Without raf_hz the
// override from the previous start is removed.
let rafScriptId = null;
async function applyRaf(hz) {
  if (rafScriptId) { await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: rafScriptId }); rafScriptId = null; }
  if (!hz) return;
  const src = `(() => { const hz = ${Number(hz)}; const step = 1000 / hz; let q = []; let ts = performance.now(); let n = 0; const cancelled = new Set();
    window.requestAnimationFrame = (cb) => { const id = ++n; q.push([id, cb]); return id; };
    window.cancelAnimationFrame = (id) => { cancelled.add(id); };
    const nativeNow = performance.now.bind(performance);
    setInterval(() => { const t = nativeNow(); while (ts + step <= t) { ts += step; const run = q; q = []; for (const [id, cb] of run) { if (cancelled.has(id)) { cancelled.delete(id); continue; } try { cb(ts); } catch (e) { console.error(e); } } } }, 1);
    window.__rafHz = hz; })();`;
  const r = await send("Page.addScriptToEvaluateOnNewDocument", { source: src });
  rafScriptId = r.result?.identifier ?? null;
}

// start {init_js: "..."} runs the source before every page script on each navigation (used for load-time probes).
let initScriptId = null;
async function applyInit(src) {
  if (initScriptId) { await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: initScriptId }); initScriptId = null; }
  if (!src) return;
  initScriptId = (await send("Page.addScriptToEvaluateOnNewDocument", { source: src })).result?.identifier ?? null;
}

async function start(args) {
  await applyView(args.view ?? {});
  await applyRaf(args.raf_hz);
  await applyInit(args.init_js);
  if (args.nocache !== undefined) { await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: !!args.nocache }); }
  const seed = args.seed ?? 1;
  // A brand-new player every session: no save, the seeded Math.random, simulated optional ads.
  await send("Page.navigate", { url: "about:blank" });
  await sleep(300);
  // The previous game page writes its save when it unloads, and the later reload below used to write the old
  // state back after localStorage.clear(), so sessions started with the last session's progress. Wipe the origin
  // while no game page is loaded.
  await send("Storage.clearDataForOrigin", { origin: new URL(GAME).origin, storageTypes: "local_storage,session_storage,indexeddb,cache_storage" }).catch(() => {});
  await send("Page.navigate", { url: `${GAME}?pt=1&seed=${seed}${args.ads === false ? "" : "&fakeads=1"}` });
  await sleep(400);
  await evaluate("localStorage.clear(); sessionStorage.clear()").catch(() => {});
  if (args.save) await evaluate(`localStorage.setItem('squishrush-save', ${JSON.stringify(JSON.stringify(args.save))})`);
  await send("Page.reload");
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    const h = await evaluate("window.__playtest?.('hello')").catch(() => null);
    if (h?.ready) return { ok: true, seed, view };
  }
  return { ok: false, err: "game did not become ready" };
}

// ---- real input ---------------------------------------------------------------------------------
const KEYS = { Space: [" ", "Space", 32], Enter: ["Enter", "Enter", 13], Escape: ["Escape", "Escape", 27], Tab: ["Tab", "Tab", 9],
  ArrowUp: ["ArrowUp", "ArrowUp", 38], ArrowDown: ["ArrowDown", "ArrowDown", 40], ArrowLeft: ["ArrowLeft", "ArrowLeft", 37], ArrowRight: ["ArrowRight", "ArrowRight", 39] };
const keyInfo = (k) => KEYS[k] ?? [k.length === 1 ? k.toLowerCase() : k, k.length === 1 ? `Key${k.toUpperCase()}` : k, k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0];
async function key(type, k) {
  const [keyName, code, vk] = keyInfo(k);
  await send("Input.dispatchKeyEvent", { type, key: keyName, code, windowsVirtualKeyCode: vk, ...(type === "keyDown" && keyName.length === 1 ? { text: keyName } : {}) });
}
let mx = 0, my = 0;
async function pointer(type, x, y, buttons = 0) {
  mx = x; my = y;
  if (view.mobile) {
    const t = { mousePressed: "touchStart", mouseReleased: "touchEnd", mouseMoved: "touchMove" }[type];
    return send("Input.dispatchTouchEvent", { type: t, touchPoints: t === "touchEnd" ? [] : [{ x, y }] });
  }
  return send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1 });
}
async function input(events) {
  for (const e of events) {
    if (e.type === "click") { await pointer("mouseMoved", e.x, e.y); await pointer("mousePressed", e.x, e.y, 1); await sleep(e.ms ?? 60); await pointer("mouseReleased", e.x, e.y); }
    else if (e.type === "press") { await pointer("mousePressed", e.x, e.y, 1); }
    else if (e.type === "release") { await pointer("mouseReleased", e.x ?? mx, e.y ?? my); }
    else if (e.type === "drag") {
      const n = Math.max(4, Math.round((e.ms ?? 400) / 25));
      await pointer("mousePressed", e.x, e.y, 1);
      for (let i = 1; i <= n; i++) { await pointer("mouseMoved", e.x + (e.dx * i) / n, e.y + (e.dy * i) / n, 1); await sleep(25); }
      await sleep(e.hold ?? 150);
      await pointer("mouseReleased", e.x + e.dx, e.y + e.dy);
    } else if (e.type === "down") { for (const k of e.keys) await key("keyDown", k); }
    else if (e.type === "up") { for (const k of e.keys) await key("keyUp", k); }
    else if (e.type === "resize") { await applyView({ w: e.w, h: e.h }); }
    else if (e.type === "hide") {
      // The tab goes to the background (another tab in front), then comes back.
      await send("Emulation.setFocusEmulationEnabled", { enabled: false });
      await evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'))");
      await sleep(e.ms ?? 3000);
      await evaluate("delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'))");
    } else if (e.type === "reload") { await send("Page.reload"); await sleep(2500); }
  }
}

async function handle(cmd, args) {
  switch (cmd) {
    case "start": return start(args);
    case "input": await input(args.events ?? []); return { ok: true };
    case "screenshot": { const r = await send("Page.captureScreenshot", { format: "png" }); return { ok: true, png: r.result?.data }; }
    case "eval": return { ok: true, value: await evaluate(args.expr) };
    case "console": return { ok: true, text: consoleLines.join("\n") };
    default: {
      const r = await evaluate(`window.__playtest ? window.__playtest(${JSON.stringify(cmd)}, ${JSON.stringify(args ?? {})}) : {ok:false, err:'hooks not loaded'}`);
      return r ?? { ok: false, err: "no answer" };
    }
  }
}

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    let out;
    try { const { cmd, args } = JSON.parse(body || "{}"); out = await handle(cmd, args); } catch (e) { out = { ok: false, err: String(e) }; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(out));
  });
}).listen(PORT, "127.0.0.1", () => console.log(`autoplaytest bridge on http://127.0.0.1:${PORT} → ${GAME}`));

const quit = () => { try { chrome.kill(); } catch { /* gone */ } setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch { /* locked */ } process.exit(0); }, 500); };
process.on("SIGINT", quit);
process.on("SIGTERM", quit);
