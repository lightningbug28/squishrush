import "./style.css";
import "./main-screen.css";
import platform from "virtual:platform";
import { AudioEngine } from "./audio.ts";
import {
  MACHINE_MILESTONES, MATERIALS, PET_BY_ID, RARITY_ORDER, SPIN, SQUISHIES, SQUISHY_BY_ID, TUNING, WHEEL, WHEEL_BIG,
  type MachineId, type PetId, type Rarity, type SquishyId, type UpgradeId, type WheelSlice,
} from "./data.ts";
import * as eco from "./economy.ts";
import { fmt, fmtTime } from "./format.ts";
import { Game, type GestureEvent } from "./game.ts";
import * as exp from "./expedition.ts";
import {
  CHALLENGE_BY_ID, CHAPTERS, EVENTS, EXPEDITION, LAB_BY_ID, PERK_BY_ID, SIGNATURE_CHALLENGE,
  type ChallengeId, type DailyKind, type LabModId, type MetricKey, type WeeklyKind,
} from "./meta.ts";
import { Modes, type ChallengeResult } from "./modes.ts";
import * as prog from "./progress.ts";
import { Screens } from "./screens.ts";
import { newState, parseSave, serialize, type GameState } from "./state.ts";
import { Ui, type App } from "./ui.ts";
import type { AdHooks } from "./platform/types.ts";
import { WheelView, hatchSequence, oddsList, pityLine } from "./wheel.ts";

const AUTOSAVE_SECS = 10;
/** Every ad is optional and asked for by the player. After one, no ad option shows anywhere for this long. */
const AD_COOLDOWN_MS = 90_000;
/** An offer the player passed on stays away for this long. */
const AD_REST_MS = 10 * 60_000;
/** No ad options at all until the player has had this much time with the game. */
const AD_MIN_PLAY_SECS = 300;
/** How long the Boosts menu keeps the "double your event coins" option. */
const EVENT_DOUBLE_MS = 3 * 60_000;
const TRIAL_MS = 3 * 60_000;

declare global {
  interface Window { folderArt?: Record<string, string> }
}

/** Opened from a folder instead of a web server: see opensFromFolder in vite.config.ts. */
const loadFolderArt = () => new Promise<void>((done) => {
  const s = document.createElement("script");
  s.src = "assets/folder-art.js";
  s.onload = s.onerror = () => done();
  document.head.append(s);
});

/** The game runs in a frame on a longer page: the wheel, arrow keys and long presses must not reach that page. */
function keepPageStill(): void {
  document.addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("wheel", (e) => {
    for (let el = e.target as Element | null; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return;
    }
    e.preventDefault();
  }, { passive: false });
  window.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (/^(Arrow|Page|Home|End)/.test(e.key) && (t === document.body || t.id === "stage")) e.preventDefault();
  });
}

/** Serialised writes: one in flight at a time, latest state wins, never older over newer. */
class Saver {
  private inFlight: Promise<void> | null = null;
  private pending = false;
  private timer = 0;
  private lastScore = 0;
  constructor(private state: GameState, readonly enabled: boolean) {}

  flush(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    clearTimeout(this.timer);
    if (this.inFlight) {
      this.pending = true;
      return this.inFlight;
    }
    this.state.lastSavedAt = Date.now();
    this.inFlight = platform.save(serialize(this.state))
      .catch(() => {})
      .finally(() => {
        this.inFlight = null;
        if (this.pending) { this.pending = false; void this.flush(); }
      });
    if (this.state.totalSqueezes > this.lastScore) {
      this.lastScore = this.state.totalSqueezes;
      platform.submitScore(this.state.totalSqueezes);
    }
    return this.inFlight;
  }

  soon(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 800);
  }
}

async function boot(): Promise<void> {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("pt")) (await import("./playtest.ts")).install();
  if (location.protocol === "file:") await loadFolderArt();
  await platform.init();
  platform.loadingStart();
  platform.firstFrameReady(); // the boot screen is up and says it is loading

  let raw: string | null = null;
  let canSave = true;
  try {
    raw = await platform.load();
  } catch {
    canSave = false; // never overwrite progress we could not read
  }
  const bootTime = Date.now();
  const state = parseSave(raw, bootTime) ?? newState(bootTime);
  const isNew = !raw;
  prog.ensureDaily(state, bootTime);
  const saver = new Saver(state, canSave);
  const audio = new AudioEngine();
  audio.setVolumes(state.settings.sfx, state.settings.music);
  audio.setGate("muted", state.settings.muted);
  audio.setGate("platform", platform.audioEnabled());
  platform.onAudioChange((on) => audio.setGate("platform", on));

  document.getElementById("app")!.hidden = false;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

  let ui!: Ui;
  let screens!: Screens;
  let modes!: Modes;
  let saveClock = 0;
  let activityClock = 0;
  let progressClock = 0;
  let inGameplay = false;
  let adActive = false;
  let trialUntil = 0;
  let labPreviewUntil = 0;
  const hintEl = $("hint");
  let taps = 0;
  let didDrag = false;
  const device = platform.deviceType();
  const hasKeyboard = device ? device === "desktop" : matchMedia("(pointer: fine)").matches;

  // Onboarding is a finger on the toy, not a wall of text: tap, then hold and let go, then drag.
  // It steps aside while the player is squeezing and comes back if they stop before learning the move.
  const guideEl = $("guide");
  const guideLabel = guideEl.querySelector("b")!;
  const GUIDE: [string, string][] = [
    ["tap", hasKeyboard ? "Tap! (or Space)" : "Tap!"],
    ["hold", "Hold, then let go!"],
    ["drag", "Drag to stretch!"],
  ];
  let gameReady = false;
  let holdStepAt = 0;
  const plateEl = $("plate");
  const updateGuide = () => {
    const step = GUIDE[state.hints];
    const wait = state.hints === 0 && state.totalSqueezes === 0 ? 0 : 1.4;
    // Players who never pause still get the hold lesson: after 6 s on that step it shows anyway
    // (stepping aside only while a press is actually being held).
    if (state.hints === 1 && !holdStepAt) holdStepAt = performance.now();
    const pushHold = state.hints === 1 && performance.now() - holdStepAt > 6000 && game.holdingSecs < 0.25;
    const show = !!step && gameReady && !document.querySelector("dialog[open]") && (game.idleSecs >= wait || pushHold);
    if (show && !guideEl.classList.contains(step[0])) { guideEl.className = `guide ${step[0]}`; guideLabel.textContent = step[1]; }
    if (guideEl.hidden === show) guideEl.hidden = !show;
    if (show) {
      // Short screens: if the label would sit on the nameplate, put it above the toy instead.
      guideEl.classList.remove("up");
      const a = guideLabel.getBoundingClientRect(), b = plateEl.getBoundingClientRect();
      guideEl.classList.toggle("up", b.width > 0 && a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right);
    }
  };
  const showHint = () => {
    hintEl.textContent = "";
    if (gameReady) updateGuide();
  };

  const metric = (k: MetricKey) => prog.metric(state, k);

  /** Applies daily/weekly progress and pays predictable rewards immediately. */
  const daily = (kind: DailyKind | WeeklyKind, n = 1, key?: string) => {
    for (const i of prog.bumpDaily(state, kind, n, key)) {
      if (i === -1) {
        ui.toast(`Weekly goal complete! Rare+ egg and ${giveSpin()}`);
        void openEgg("rare");
      } else {
        const spin = giveSpin();
        const coins = eco.bonusCoins(state, Date.now(), 5);
        eco.earn(state, coins);
        prog.addStat(state, "dailies");
        ui.toast(`Daily objective done! ${spin[0].toUpperCase()}${spin.slice(1)}, +${fmt(coins)} coins`);
        audio.golden();
      }
      saver.soon();
    }
  };

  /** A milestone spin. With a full bank it becomes golden squeezes, so nothing earned is lost. */
  function giveSpin(): string {
    if (eco.addSpins(state, 1)) return "+1 free spin";
    state.goldenTaps += SPIN.goldenBonus;
    return `+${SPIN.goldenBonus} golden squeezes (spins full)`;
  }

  const onGesture = (ev: GestureEvent) => {
    modes.onGesture(ev);
    if (ev.kind === "perfect") daily("perfects");
    if (ev.kind === "stretch") daily("stretches");
    if (ev.kind === "pop") daily("pops");
    // Signature move of whatever squishy is in hand ("all" = any of the special moves).
    const sig = MATERIALS[game.squishy.material].sig;
    const k = ev.kind === "golden" ? "tap" : ev.kind;
    if (sig === k || (sig === "all" && (k === "perfect" || k === "stretch" || k === "risen"))) daily("signatureMoves");
  };

  const game = new Game(state, audio, {
    changed: () => { ui.refresh(); saver.soon(); },
    squeezed: (kind) => {
      metric("firstSqueeze");
      if (kind === "drag") didDrag = true;
      if (state.hints === 0 && kind === "tap" && ++taps >= 3) state.hints = 1;
      else if (state.hints === 2 && didDrag) { state.hints = 3; saver.soon(); }
      showHint();
    },
    gesture: onGesture,
    firstPerfect: () => {
      metric("firstPerfect");
      giveSpin();
      state.hints = didDrag ? 3 : 2;
      showHint();
      ui.toast("Free spin earned! Tap the gift to spin the wheel");
      ui.refresh();
      saver.soon();
    },
    spinEarned: () => {
      audio.golden();
      ui.toast("Free spin ready! Tap the gift");
      ui.refresh();
      saver.soon();
    },
    frenzy: () => daily("frenzies"),
    petGrew: (pet, stage) => {
      ui.toast(`${PET_BY_ID[pet].name} grew into a ${stage}!`);
      audio.fanfare();
      saver.soon();
    },
  });

  // ---------- ads ----------

  const runAd = async <T>(fn: (hooks: AdHooks) => Promise<T>): Promise<T> => {
    const block = $("adBlock");
    adActive = true;
    block.hidden = false;
    game.stop();
    syncActivity();
    try {
      return await fn({ started: () => audio.setGate("ad", true) });
    } finally {
      audio.setGate("ad", false);
      block.hidden = true;
      adActive = false;
      game.start();
      syncActivity();
    }
  };

  // Buttons that never pay out get games rejected, so after repeated "no ad" answers they stay hidden this session.
  let adFailures = 0;

  /** Whether any ad option may be on screen right now. */
  const adsReady = () => platform.adsSupported && state.playSecs >= AD_MIN_PLAY_SECS && adFailures < 2 && !adActive && Date.now() >= state.adReadyAt;
  /** Offers the game shows by itself (after an event, a run, time away) also respect an earlier "no". */
  const canOffer = (kind: string) => adsReady() && Date.now() >= (state.adRest[kind] ?? 0);
  const passOn = (kind: string) => { state.adRest[kind] = Date.now() + AD_REST_MS; saver.soon(); };

  /** Plays an ad the player asked for. Resolves true if the reward was earned. */
  const rewarded = async (rewardId: string): Promise<boolean> => {
    if (!adsReady()) return false;
    const result = await runAd((h) => platform.rewarded(rewardId, h));
    if (result === "unavailable") {
      adFailures += 1;
      ui.toast("No ad available right now. Try again later.");
    } else {
      adFailures = 0;
      state.adReadyAt = Date.now() + AD_COOLDOWN_MS;
      saver.soon();
    }
    ui.refresh();
    return result === "earned";
  };

  /** The last event's coins can be doubled from the Boosts menu. Ad buttons never sit on the squeeze screen itself. */
  let eventDouble = { name: "", worth: 0, until: 0 };

  async function doubleEvent(): Promise<void> {
    const { worth } = eventDouble;
    eventDouble.until = 0;
    if (!(await rewarded("event-double-coins"))) return;
    eco.earn(state, worth);
    game.celebrate(`+${fmt(worth)}`);
    ui.toast(`Doubled! +${fmt(worth)} coins`);
    void saver.flush();
  }

  /** CrazyGames gameplayStart/Stop follow whether the player is in the squish screen. */
  function syncActivity(): void {
    const playing = !adActive && !document.querySelector("dialog[open]");
    if (playing === inGameplay) return;
    inGameplay = playing;
    if (playing) platform.gameplayStart();
    else platform.gameplayStop();
  }

  const closeDialogs = () => document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach((d) => d.close());

  /** Chapter look: each factory chapter re-themes the room. */
  const applyChapterTheme = () => {
    const c = CHAPTERS[eco.chapterOf(state)];
    const root = document.documentElement.style;
    root.setProperty("--wall", c.wall);
    root.setProperty("--wall-dot", c.dot);
    root.setProperty("--shelf", c.shelf);
    root.setProperty("--shelf-edge", c.edge);
  };

  const app: App = {
    state,
    get adsReady() { return adsReady(); },
    playSignature(id: SquishyId) {
      closeDialogs();
      trialUntil = 0;
      const sig = SIGNATURE_CHALLENGE[id];
      void modes.startChallenge(sig.base, 1, { kind: "signature", spec: prog.signatureSpec(id), squishy: id, title: `${sig.name} · ${SQUISHY_BY_ID[id].name}` });
    },
    buyUpgrade(id: UpgradeId) {
      if (eco.buyUpgrade(state, id)) {
        audio.buy();
        ui.flashRow("upgrade", id);
        metric("firstUpgrade");
        game.applySettings();
        saver.soon();
      } else audio.denied();
      ui.refresh();
    },
    buyMachine(id: MachineId, count: number) {
      const before = state.machines[id];
      const n = eco.buyMachine(state, id, count);
      if (!n) { audio.denied(); return; }
      ui.flashRow("machine", id);
      metric("firstMachine");
      const crossed = MACHINE_MILESTONES.find((m) => before < m && state.machines[id] >= m);
      if (before === 0) game.installMachine(eco.machineById[id].name);
      if (before === 0 && Object.values(state.machines).reduce((a, b) => a + b, 0) === n && state.expansions === 0) {
        ui.toast(`Passive income! +${fmt(eco.perSecond(state, Date.now()))}/s, even while you're away`);
      }
      else audio.buy();
      if (crossed) {
        // A milestone is a moment, not a line of text: coins burst from the toy and a fanfare plays.
        game.celebrate(`${crossed} ${eco.machineById[id].name}s: output ×2!`, "#bdf0da");
        audio.fanfare();
      }
      ui.refresh();
      saver.soon();
    },
    async unlockSquishy(id: SquishyId, earned = false) {
      const sq = SQUISHY_BY_ID[id];
      if (state.owned.includes(id) || (!earned && state.coins < sq.cost) || !eco.canUnlock(state, sq)) { audio.denied(); return; }
      if (!earned) state.coins -= sq.cost;
      state.owned.push(id);
      metric("firstSquishy");
      platform.celebrate();
      platform.reportProgress((state.owned.length / SQUISHIES.length) * 100);
      void saver.flush();
      // A purchase closes the collection so the new toy is seen. An earned unlock waits its turn (ui.message queues).
      if (!earned) closeDialogs();
      trialUntil = 0;
      audio.fanfare();
      await game.equip(id);
      saver.soon();
      // Offer the signature challenge straight away, so the new toy gets played before the next purchase.
      // Not for the very first earned squishy (seconds into the game): the core squeeze comes first, and
      // its signature run waits in the Goals tab and the collection.
      const offerSig = prog.challengesOpen(state) && !(earned && state.owned.length <= 2);
      const pick = await ui.message({
        title: earned ? `You earned ${sq.name}!` : `${sq.name} joined your collection!`,
        art: `assets/squishy_${id}.webp`,
        body: `<p>${sq.blurb} <b>${sq.abilityText}.</b></p><p>All income +${TUNING.collectionBonus * 100}%</p><p>${sq.name}'s move: ${eco.materialSignature(id)}</p>
          ${offerSig ? `<p>Try <b>${SIGNATURE_CHALLENGE[id].name}</b>, a ${prog.signatureSpec(id).secs}-second signature challenge. Clear it for the Pastel look.</p>` : ""}`,
        actions: offerSig ? [{ id: "ok", label: "Squeeze it!", cls: "alt" }, { id: "sig", label: "Signature challenge" }] : [{ id: "ok", label: "Squeeze it!" }],
      });
      if (pick === "sig") app.playSignature(id);
    },
    async equip(id: SquishyId) {
      closeDialogs();
      trialUntil = 0;
      await game.equip(id);
      ui.refresh();
      saver.soon();
    },
    async inspect(id: SquishyId) {
      closeDialogs();
      if (game.squishy.id !== id) await game.equip(id);
      game.setInspect(true);
    },
    async prestige() {
      const gain = eco.starsFromRun(state.runEarned);
      if (gain < 1) return;
      const nextCh = CHAPTERS[Math.min(4, eco.chapterOf(state) + 1)];
      const moving = eco.chapterOf(state) < 4;
      const unlock = prog.nextExpansionUnlock(state);
      const head = eco.runStartMachines({ ...state, expansions: state.expansions + 1 });
      const headLine = eco.baseProduction(head) > 0 ? `<li>Head start: the new run begins with machines making ${fmt(eco.baseProduction(head))}/s</li>` : "";
      const ok = await ui.message({
        title: "Expand your factory?",
        body: `<p>You will earn</p><strong><img class="gem-i" src="assets/ui_gem.webp" alt="" width="20" height="20" /> ${fmt(gain)} Squish Gems</strong><p>+${fmt(gain * TUNING.starBonus * 100)}% income forever, plus gems to spend on specializations.</p>
          <ul><li>Keep: squishies, pets, mastery, gems, gem upgrades, lab</li><li>Reset: coins, upgrades, machines</li><li>Bonus: 1 free spin</li>${headLine}
          ${!moving && unlock && unlock.ready && unlock.at === state.expansions + 1 ? `<li>Unlocks: <b>${unlock.name}</b> (${unlock.text})</li>` : ""}
          ${moving ? `<li>Next chapter: <b>${nextCh.name}</b> (${nextCh.unlocks.join(", ")})</li>` : ""}${state.expansions === 0 ? "<li>New: golden coins drift by. Tap them!</li>" : ""}</ul>`,
        actions: [{ id: "no", label: "Not yet", cls: "alt" }, { id: "yes", label: "Expand!" }],
      });
      if (ok !== "yes") return;
      await modes.abort();
      eco.prestige(state);
      giveSpin();
      metric("firstExpansion");
      applyChapterTheme();
      game.applySettings();
      game.resetCombo();
      platform.celebrate();
      audio.fanfare();
      await saver.flush();
      ui.refresh();
      await ui.message({
        title: moving ? `Welcome to the ${CHAPTERS[eco.chapterOf(state)].name}!` : "Factory expanded!",
        body: `<strong><img class="gem-i" src="assets/ui_gem.webp" alt="" width="20" height="20" /> ${fmt(state.stars)} gems</strong><p>All income is now +${fmt(state.stars * TUNING.starBonus * 100)}%.</p>
          ${moving ? `<p>Unlocked: ${CHAPTERS[eco.chapterOf(state)].unlocks.join(" · ")}</p>` : ""}<p>Spend gems in the Expand tab.</p>`,
        actions: [{ id: "ok", label: "Back to squishing" }],
      });
    },
    async openBoosts() {
      const now = Date.now();
      const list: { id: string; label: string; detail: string; icon: string }[] = [];
      if (app.adsReady && now < eventDouble.until) list.push({ id: "event", label: `Double your ${eventDouble.name} coins: +${fmt(eventDouble.worth)}`, detail: "Watch a short optional ad", icon: "ui_double" });
      if (app.adsReady && now >= state.boostReadyAt) list.push({ id: "income", label: "2× income for 5 min", detail: "Watch a short optional ad", icon: "coin" });
      if (app.adsReady && now >= state.overdriveReadyAt && Object.values(state.machines).some((n) => n > 0)) list.push({ id: "machines", label: "2× production for 5 min", detail: "Watch a short optional ad", icon: "ui_gear" });
      list.push({ id: "wheel", label: "Squish Wheel", detail: state.spins > 0 ? `${state.spins} free spin${state.spins > 1 ? "s" : ""} ready` : "Squeeze to charge your next free spin", icon: "ui_wheel" });
      const pick = await screens.choose(list, { title: "Boosts", sub: "Give your factory a push.", cta: "Go" });
      if (pick === "event") void doubleEvent();
      if (pick === "income") void app.watchBoost();
      if (pick === "machines") void app.overdrive();
      if (pick === "wheel") app.openWheel();
    },
    async watchBoost() {
      if (await rewarded("income-boost-2x-5min")) {
        const now = Date.now();
        state.boostUntil = now + TUNING.boostSecs * 1000;
        state.boostReadyAt = state.boostUntil + TUNING.boostCooldownSecs * 1000;
        metric("firstBoost");
        ui.toast("2× income for 5 minutes!");
        audio.golden();
        void saver.flush();
      }
      ui.refresh();
    },
    settingsChanged() {
      audio.setVolumes(state.settings.sfx, state.settings.music);
      audio.setGate("muted", state.settings.muted);
      game.applySettings();
      saver.soon();
    },
    openWheel() {
      closeDialogs();
      if (!wheelBusy) { wheel.reset(); wheelResult.innerHTML = `<small>Slices show the normal odds. ${pityLine(state.wheelDry)}</small>`; wheelResult.classList.remove("show"); }
      renderWheelButtons();
      wheelDlg.showModal();
    },
    equipPet(id: PetId | null) {
      state.pet = id;
      game.setPet(id);
      saver.soon();
    },
    setVariant(id, v) {
      if (!prog.variantUnlocked(state, id, v)) return;
      state.variant[id] = v;
      if (v !== "original") metric("firstVariant");
      if (game.squishy.id === id) game.applySettings();
      saver.soon();
    },
    setFused(id) {
      state.fused = id;
      ui.toast(id ? `${SQUISHY_BY_ID[id].name}'s ability is fused in` : "Fusion cleared");
      saver.soon();
    },
    setPetAcc(id, acc) {
      state.petAcc[id] = acc;
      game.refreshPetLook();
      saver.soon();
    },
    buySpec(id) {
      if (prog.buySpec(state, id)) {
        metric("firstSpec");
        audio.buy();
        ui.refresh();
        saver.soon();
      } else audio.denied();
    },
    buyStarUp(id) {
      if (prog.buyStarUp(state, id)) {
        audio.buy();
        if (id === "labSlot") ui.toast("Lab now holds 4 mods at once!");
        if (id === "kit") ui.toast("+10 Tiny Squeezers and +5 Mechanical Hands, now and every run");
        ui.refresh();
        saver.soon();
      } else audio.denied();
    },
    resetSpecs() {
      prog.resetSpecs(state);
      ui.toast("Specialization gems refunded. Gem upgrades stay.");
      ui.refresh();
      saver.soon();
    },
    async overdrive() {
      if (!(await rewarded("machine-boost-2x-5min"))) return;
      const now = Date.now();
      state.overdriveUntil = now + TUNING.overdriveSecs * 1000;
      state.overdriveReadyAt = state.overdriveUntil + 7 * 60_000;
      ui.toast("2× production for 5 minutes!");
      audio.golden();
      ui.refresh();
      saver.soon();
    },
    async trial(id) {
      if (!(await rewarded("squishy-trial-3min"))) return;
      closeDialogs();
      state.trialReadyAt = Date.now() + 10 * 60_000;
      trialUntil = Date.now() + TRIAL_MS;
      await game.equip(id, true);
      ui.toast(`Trying ${SQUISHY_BY_ID[id].name} for 3 minutes!`);
      saver.soon();
    },
    async masteryBoost(id) {
      if (!(await rewarded("mastery-bonus-100"))) return;
      state.mastery[id] += 100;
      state.sq[id].squeezes += 100;
      state.masteryAdReadyAt = Date.now() + 15 * 60_000;
      ui.toast(`+100 mastery for ${SQUISHY_BY_ID[id].name}`);
      ui.renderCollection();
      saver.soon();
    },
  };

  ui = new Ui(app);
  // iOS only lets audio start from touchend or click.
  for (const type of ["pointerdown", "touchend", "click", "keydown"]) window.addEventListener(type, () => audio.unlock(), { capture: true, passive: true });
  keepPageStill();
  if (platform.id === "youtube") $("muteRow").remove(); // Playables have their own mute button
  if (import.meta.env.DEV) Object.assign(window, { __squish: { game, state, ui, app, get modes() { return modes; } } });

  // ---------- challenges & events ----------

  modes = new Modes(game, state, audio, {
    busy: () => adActive || !!document.querySelector("dialog[open]"),
    challengeDone: (r) => {
      if (r.kind === "expedition") { expStageDone?.(r); expStageDone = null; } else void finishChallenge(r);
    },
    eventDone: (id, reward, worth) => {
      eco.earn(state, reward);
      prog.addStat(state, "events");
      daily("events");
      const name = EVENTS.find((e) => e.id === id)!.name;
      if (reward >= 1) {
        game.celebrate(`+${fmt(reward)}`);
      }
      const double = worth >= 1 && adsReady();
      if (double) eventDouble = { name, worth, until: Date.now() + EVENT_DOUBLE_MS };
      const tell = double && canOffer("event");
      if (tell) passOn("event"); // mention it once, then not again for a while
      if (reward >= 1) ui.toast(`${name} complete! +${fmt(reward)} coins${tell ? ". Double it in Boosts" : ""}`);
      saver.soon();
    },
  });
  modes.hooks2.gesture = (ev) => onGesture(ev);

  let expStageDone: ((r: ChallengeResult) => void) | null = null;

  async function finishChallenge(r: ChallengeResult): Promise<void> {
    eco.earn(state, r.reward);
    // First Bronze / Silver / Gold in each challenge pays a fixed collection reward (not income-scaled).
    const extras: string[] = [];
    if (r.kind === "signature") {
      metric("firstSignature");
      prog.addStat(state, `sigTried:${r.squishy}`);
      daily("signatureChallenge");
      if (r.medal >= 1 && !state.sigDone.includes(r.squishy)) {
        state.sigDone.push(r.squishy);
        if (!prog.variantUnlocked(state, r.squishy, "pastel")) state.variantGrants.push(`${r.squishy}:pastel`);
        extras.push(`${SQUISHY_BY_ID[r.squishy].name} Pastel variant`);
      }
    }
    for (let m = 1; m <= (r.kind === "level" ? r.medal : 0); m++) {
      const key = `firstMedal_${r.id}_${m}`;
      if (state.stats[key]) continue;
      state.stats[key] = 1;
      if (m === 1) { const mod = prog.grantLabToken(state, Math.random); if (mod) extras.push(`Lab mod: ${LAB_BY_ID[mod].name}`); }
      if (m === 2) { const v = prog.grantVariantToken(state, Math.random); if (v) extras.push(`${SQUISHY_BY_ID[v.id].name} ${v.v} variant`); }
      if (m === 3) { state.eggShards += 1; extras.push("Pet shard"); const mod = prog.grantLabToken(state, Math.random); if (mod) extras.push(`Lab mod: ${LAB_BY_ID[mod].name}`); }
    }
    r.extras = extras;
    prog.addStat(state, "challenges");
    metric("firstChallenge");
    if (r.kind === "level" && r.level >= 4) metric("firstLevel4");
    daily("challenges");
    daily("differentChallenges", 1, r.id);
    if (r.beatBest) daily("personalBest");
    if (r.medal >= 1) daily("medal");
    if (r.medal >= 2) daily("silver");
    if (r.medal === 3) platform.celebrate();
    audio.reveal(Math.max(0, r.medal));
    progressCheck();
    void saver.flush();
    const offered = r.reward >= 1 && canOffer("challenge");
    let doubled = false;
    const choice = await screens.results(r, offered ? async () => {
      doubled = await rewarded("challenge-double-coins");
      if (doubled) { eco.earn(state, r.reward); saver.soon(); }
      return doubled;
    } : null);
    if (offered && !doubled) passOn("challenge");
    if (choice === "next") { void modes.startChallenge(r.id, r.level + 1, { quick: true }); return; }
    if (choice !== "again") return;
    metric("firstChallengeRetry");
    if (r.kind === "signature") app.playSignature(r.squishy);
    else void modes.startChallenge(r.id, r.level, { quick: true });
  }

  // ---------- Squish Expeditions ----------

  let expRunning = false;
  async function runExpedition(): Promise<void> {
    if (expRunning || modes.run || !prog.expeditionsOpen(state)) return;
    closeDialogs();
    trialUntil = 0;
    if (!state.exp.run) {
      const squishy = await screens.choose(
        SQUISHIES.filter((q) => state.owned.includes(q.id)).map((q) => ({ id: q.id, label: q.name, detail: eco.materialSignature(q.id) })),
        { title: "Expedition: pick a squishy", sub: `${EXPEDITION.stages} seeded stages with a perk between each. Points only: your coins don't matter here.`, cta: "Pick" },
      ) as SquishyId | null;
      if (!squishy) return;
      const pets = (Object.keys(state.pets) as PetId[]).filter((p) => state.pets[p] > 0);
      let pet: PetId | null = null;
      if (pets.length) {
        const pick = await screens.choose(
          [{ id: "none", label: "No pet", detail: "Go solo" }, ...pets.map((p) => ({ id: p, label: PET_BY_ID[p].name, detail: PET_BY_ID[p].describe(state.pets[p]) }))],
          { title: "Pick a companion", sub: "Your pet's ability helps during every stage.", cta: "Pick" },
        );
        if (!pick) return;
        pet = pick === "none" ? null : (pick as PetId);
      }
      state.exp.run = exp.newExpedition(squishy, pet, (Math.random() * 2 ** 32) >>> 0);
      void saver.flush();
    }
    const run = state.exp.run;
    const homePet = state.pet;
    expRunning = true;
    if (run.pet !== state.pet) { state.pet = run.pet; game.setPet(run.pet); }
    try {
      while (!exp.expeditionFinished(run)) {
        if (run.offers.length) {
          const perk = await screens.choose(
            run.offers.map((p) => ({ id: p, label: PERK_BY_ID[p].name, detail: PERK_BY_ID[p].text })),
            { title: `Pick a perk · ${run.score} pts so far`, sub: "Perks last for the rest of this expedition.", cta: "Take" },
          );
          if (!perk) { ui.toast("Expedition saved. Resume it from the Play menu"); return; }
          exp.pickPerk(run, perk as (typeof run.offers)[number]);
          audio.golden();
          void saver.flush();
        }
        const st = exp.stageFor(run, run.stage);
        const name = CHALLENGE_BY_ID[st.id].name;
        const go = await ui.message({
          title: `Stage ${run.stage + 1}/${EXPEDITION.stages}: ${name}`,
          body: `<p>Level ${st.level} · ${st.spec.secs}s · ${SQUISHY_BY_ID[run.squishy].name}</p>
            <p>${st.spec.modText.length ? st.spec.modText.join(" · ") : "Classic rules"}</p>
            <p>Gold (${fmt(st.spec.medals[2])}) = 1,000 points.${run.perks.length ? ` Perks: ${run.perks.map((p) => PERK_BY_ID[p].name).join(", ")}` : ""}</p>`,
          actions: [{ id: "later", label: "Later", cls: "alt" }, { id: "quit", label: "Abandon", cls: "alt" }, { id: "go", label: "Start stage" }],
        });
        if (go === "quit") {
          const sure = await ui.message({
            title: "Abandon this expedition?",
            body: "<p>The run and its points are discarded. Your finished expeditions and rewards stay.</p>",
            actions: [{ id: "no", label: "Keep going", cls: "alt" }, { id: "yes", label: "Abandon", cls: "danger" }],
          });
          if (sure === "yes") { state.exp.run = null; void saver.flush(); return; }
          continue;
        }
        if (go !== "go") { ui.toast("Expedition saved. Resume it from the Play menu"); return; }
        const result = await new Promise<ChallengeResult>((resolve) => {
          expStageDone = resolve;
          void modes.startChallenge(st.id, st.level, {
            kind: "expedition", spec: st.spec, squishy: run.squishy, perks: run.perks,
            title: `Expedition ${run.stage + 1}/${EXPEDITION.stages} · ${name} L${st.level}`,
          });
        });
        const pts = exp.finishStage(run, result.score, st.spec);
        audio.reveal(result.medal);
        void saver.flush();
        await screens.results(result, null, `Stage points +${fmt(pts)} (Gold = 1,000) · Run total ${fmt(run.score)}`);
      }
      const total = run.score;
      const reward = exp.completeExpedition(state, Math.random);
      if (!reward) return;
      state.eggShards += reward.shards;
      metric("firstExpedition");
      daily("expedition");
      platform.celebrate();
      audio.fanfare();
      void saver.flush();
      const lines = [
        `${reward.shards} pet shard${reward.shards > 1 ? "s" : ""}${total >= 2400 ? " (2,400+ points bonus)" : ""}`,
        reward.variant ? `Expedition tokens: ${SQUISHY_BY_ID[reward.variant.id].name} ${reward.variant.v} variant unlocked!` : `Expedition token ${state.exp.tokens}/${EXPEDITION.tokensPerVariant} toward a variant`,
      ];
      const actions = [{ id: "ok", label: "Collect", cls: "" }];
      const offered = canOffer("expedition");
      if (offered) actions.push({ id: "ad", label: `▶ Optional ad · 2× shards (${reward.shards * 2})`, cls: "ad" });
      const pick = await ui.message({
        title: reward.best ? "New best expedition!" : "Expedition complete!",
        body: `<strong>${fmt(total)} points</strong><p>Best ${fmt(state.exp.best)} · ${state.exp.done} completed</p><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`,
        actions,
      });
      if (offered && pick !== "ad") passOn("expedition");
      const doubled = pick === "ad" && (await rewarded("expedition-double-shards"));
      await addShards(doubled ? reward.shards : 0);
      void saver.flush();
    } finally {
      expRunning = false;
      if (state.pet !== homePet) { state.pet = homePet; game.setPet(homePet); }
    }
  }

  // ---------- Squish Wheel ----------
  const wheelDlg = $<HTMLDialogElement>("wheelDlg");
  const wheelResult = $("wheelResult");
  const wheelSpinBtn = $<HTMLButtonElement>("wheelSpin");
  const wheelAdBtn = $<HTMLButtonElement>("wheelAd");
  const wheel = new WheelView($("wheelHost"), audio);
  $("wheelOdds").innerHTML = oddsList();
  let wheelBusy = false; // from the press until the prize is handed over

  function renderWheelButtons(): void {
    const turning = wheel.spinning;
    wheelSpinBtn.disabled = !turning && (wheelBusy || state.spins <= 0);
    wheelSpinBtn.textContent = turning ? "Skip" : state.spins > 0 ? `Spin! (${state.spins} free)` : "No free spins yet";
    wheelSpinBtn.classList.toggle("alt", turning);
    wheelAdBtn.hidden = wheelBusy || state.spins > 0 || !app.adsReady || Date.now() < state.adSpinReadyAt;
    wheelSpinBtn.hidden = !wheelAdBtn.hidden; // out of spins: the meter below says so
    const target = eco.meterTarget(state);
    $("wheelMeter").style.setProperty("--p", String(Math.min(1, state.spinMeter / target)));
    $("wheelMeterText").textContent = state.spins >= SPIN.maxTokens ? "Spins full" : `Next free spin ${Math.floor(state.spinMeter)}/${target}`;
  }

  function showPrize(slice: WheelSlice): void {
    wheelResult.innerHTML = `<img src="assets/${slice.icon}.webp" alt="" width="60" height="60"><b>${slice.label}!</b>`;
    wheelResult.classList.add("show");
    const img = wheelResult.querySelector("img")!;
    const a = wheel.winIcon?.getBoundingClientRect(), b = img.getBoundingClientRect();
    if (!a?.width || !b.width || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // The picture hops off the wheel into the prize card.
    const dx = a.x + a.width / 2 - b.x - b.width / 2, dy = a.y + a.height / 2 - b.y - b.height / 2;
    img.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${a.width / b.width})`, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      { transform: `translate(${dx * 0.8}px, ${dy * 0.8 - 14}px) scale(1.5)`, offset: 0.4, easing: "cubic-bezier(0.5, 0, 0.75, 0.6)" },
      { transform: "scale(1.12, 0.86)", offset: 0.8, easing: "ease-out" },
      { transform: "none" },
    ], 620);
  }

  async function spin(): Promise<void> {
    if (wheelBusy || state.spins <= 0) return;
    wheelBusy = true;
    state.spins -= 1;
    state.spinsDone += 1;
    metric("firstSpin");
    const slice = WHEEL[eco.rollWheel(Math.random, state.wheelDry)];
    state.wheelDry = WHEEL_BIG.includes(slice.id) ? 0 : state.wheelDry + 1;
    wheelResult.classList.remove("show");
    wheelResult.textContent = "";
    void saver.flush(); // the spin is spent; save before the result so reloading can't re-roll
    const anim = wheel.animateTo(WHEEL.indexOf(slice), SPIN.spinMs);
    renderWheelButtons();
    await anim;
    showPrize(slice);
    renderWheelButtons();
    if (slice.prize.kind === "egg" && wheelDlg.open) await new Promise((r) => setTimeout(r, 900)); // see the win before the egg opens
    const text = await applyPrize(slice);
    wheelResult.querySelector("b")!.textContent = text;
    wheelBusy = false;
    renderWheelButtons();
    ui.refresh();
    void saver.flush();
  }

  /** One free spin for an optional ad. The odds are on screen, right under the wheel. */
  async function adSpin(): Promise<void> {
    if (wheelBusy || !(await rewarded("wheel-free-spin"))) { renderWheelButtons(); return; }
    state.adSpinReadyAt = Date.now() + SPIN.adCooldownSecs * 1000;
    state.spins += 1;
    void saver.flush();
    ui.refresh();
    await spin();
  }

  async function addShards(n: number): Promise<void> {
    state.eggShards += n;
    if (state.eggShards < SPIN.shardsPerEgg) ui.toast(`Pet shard ${state.eggShards}/${SPIN.shardsPerEgg}`);
    while (state.eggShards >= SPIN.shardsPerEgg) {
      state.eggShards -= SPIN.shardsPerEgg;
      ui.toast("4 pet shards: a Rare+ egg!");
      await openEgg("rare");
    }
  }

  let pendingFrenzy = false;
  async function applyPrize(slice: WheelSlice): Promise<string> {
    const now = Date.now();
    const p = slice.prize;
    switch (p.kind) {
      case "coins": {
        const amount = eco.bonusCoins(state, now, p.minutes);
        eco.earn(state, amount);
        audio.golden();
        game.celebrate(`+${fmt(amount)}`);
        return `+${fmt(amount)} coins!`;
      }
      case "golden":
        state.goldenTaps += p.taps;
        audio.golden();
        return `Your next ${p.taps} squeezes are golden (×${TUNING.goldenMult})!`;
      case "boost":
        state.boostUntil = Math.max(now, state.boostUntil) + p.minutes * 60_000;
        audio.golden();
        return `2× income for ${p.minutes} minutes!`;
      case "frenzy":
        audio.fanfare();
        if (!wheelDlg.open) { game.startFrenzy(); return "Squish Frenzy!"; }
        pendingFrenzy = true;
        return "Squish Frenzy! Close the wheel and squeeze!";
      case "egg":
        audio.fanfare();
        await openEgg(p.minRarity);
        return "You hatched a pet!";
      case "shard":
        await addShards(p.count);
        return `${p.count} pet shards! ${state.eggShards}/${SPIN.shardsPerEgg}`;
      case "variantToken": {
        const v = prog.grantVariantToken(state, Math.random);
        if (!v) return applyPrize(WHEEL.find((w) => w.id === "jackpot")!);
        metric("firstVariant");
        audio.fanfare();
        return `${SQUISHY_BY_ID[v.id].name} ${v.v} variant unlocked! Pick it in the Collection`;
      }
    }
  }

  // ---------- eggs ----------
  const eggDlg = $<HTMLDialogElement>("eggDlg");
  async function openEgg(minRarity: Rarity): Promise<void> {
    const previous = state.pet;
    const res = eco.hatchEgg(state, minRarity, Math.random);
    metric("firstPet");
    const rarity = PET_BY_ID[res.pet].rarity;
    void saver.flush();
    const actions = $("eggActions");
    actions.hidden = true;
    $("eggHint").hidden = false;
    $("eggTitle").textContent = minRarity === "common" ? "Pet egg!" : "Rare+ egg!";
    eggDlg.showModal();
    await hatchSequence({ egg: $<HTMLButtonElement>("egg"), stage: $("eggStage"), result: $("eggResult") }, audio, res.pet, rarity, res.level, res.isNew);
    $("eggHint").hidden = true;
    if (RARITY_ORDER.indexOf(rarity) >= 2) platform.celebrate();
    const equipBtn = $<HTMLButtonElement>("eggEquip");
    const keepBtn = $<HTMLButtonElement>("eggKeep");
    const swapOffer = previous !== null && previous !== res.pet;
    equipBtn.textContent = swapOffer ? `Take ${PET_BY_ID[res.pet].name} along` : "Yay!";
    keepBtn.hidden = !swapOffer;
    actions.hidden = false;
    equipBtn.focus();
    const choice = await new Promise<"equip" | "keep">((resolve) => {
      const done = (c: "equip" | "keep") => () => { eggDlg.close(); resolve(c); };
      equipBtn.onclick = done("equip");
      keepBtn.onclick = done("keep");
      eggDlg.addEventListener("cancel", () => resolve("keep"), { once: true });
    });
    app.equipPet(choice === "equip" || !swapOffer ? res.pet : previous);
    ui.refresh();
  }

  wheelSpinBtn.addEventListener("click", () => { if (wheel.spinning) wheel.skip(); else void spin(); });
  wheelAdBtn.addEventListener("click", () => void adSpin());
  $("wheelHost").addEventListener("click", () => wheel.skip());
  wheelDlg.addEventListener("close", () => {
    wheel.skip();
    if (pendingFrenzy) {
      pendingFrenzy = false;
      game.startFrenzy();
    }
  });

  /** After any Lab change: new combos count for the daily, exact 3-mod recipes are discovered. */
  function labChanged(): void {
    if (prog.noteLabCombo(state)) daily("labCombo");
    const recipe = prog.discoverRecipe(state);
    game.applySettings();
    game.body.impulse(1.2);
    if (recipe) {
      metric("firstRecipe");
      const spin = giveSpin();
      game.celebrate(recipe.name);
      audio.fanfare();
      ui.toast(`Recipe discovered: ${recipe.name}! ${spin}`);
      void saver.flush();
    } else saver.soon();
  }

  // ---------- secondary screens ----------
  screens = new Screens({
    state,
    startChallenge: (id: ChallengeId, level: number) => { closeDialogs(); trialUntil = 0; void modes.startChallenge(id, level); },
    startSignature: (id: SquishyId) => app.playSignature(id),
    startExpedition: () => void runExpedition(),
    buyLab: (id: LabModId) => {
      if (prog.buyLabMod(state, id)) { metric("firstLab"); audio.buy(); saver.soon(); } else audio.denied();
    },
    toggleLab: (id: LabModId) => {
      const why = prog.toggleLabMod(state, id);
      if (why) { ui.toast(why); audio.denied(); return; }
      labChanged();
    },
    savePreset: (i: number) => { state.labPresets[i] = [...state.labActive]; ui.toast(`Saved as Mix ${i + 1}`); saver.soon(); },
    loadPreset: (i: number) => {
      state.labActive = state.labPresets[i].filter((m) => state.labOwned.includes(m));
      labChanged();
    },
    asmrChanged: () => {
      game.applySettings();
      audio.musicMuted = game.inspect && !state.settings.asmrMusic;
      saver.soon();
    },
    asmrSwitch: (dir: 1 | -1) => {
      const owned = SQUISHIES.filter((q) => state.owned.includes(q.id)).map((q) => q.id);
      const at = owned.indexOf(game.squishy.id);
      void game.equip(owned[(at + dir + owned.length) % owned.length]);
    },
    exitAsmr: () => {
      game.setInspect(false);
      audio.musicMuted = false;
      if (game.squishy.id !== state.equipped) void game.equip(state.equipped);
    },
    featuredLabel: (id: ChallengeId) => modes.featuredLabel(id),
    toast: (text: string) => ui.toast(text),
    openAsmr: () => void app.inspect(state.equipped),
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && game.inspect && !document.querySelector("dialog[open]")) $("exitInspect").click(); // no preventDefault on Esc
  });

  // ---------- reset all progress ----------
  $("resetBtn").addEventListener("click", async () => {
    closeDialogs();
    const choice = await ui.message({
      title: "Reset all progress?",
      body: "<p>This erases your coins, squishies, pets, gems, medals, lab mods and spins and starts over from Mochi Bunny. Your sound settings stay. <b>This can't be undone.</b></p>",
      actions: [{ id: "no", label: "Keep my progress", cls: "alt" }, { id: "yes", label: "Reset everything", cls: "danger confirm" }],
    });
    if (choice !== "yes") return;
    await modes.abort();
    if (game.inspect) game.setInspect(false);
    const fresh = newState(Date.now());
    fresh.settings = state.settings;
    Object.assign(state, fresh);
    prog.ensureDaily(state, Date.now());
    game.resetCombo();
    taps = 0;
    didDrag = false;
    trialUntil = 0;
    applyChapterTheme();
    await game.equip("bunny");
    game.setPet(null);
    showHint();
    ui.refresh();
    await saver.flush();
    ui.toast("Progress reset. Fresh start!");
  });

  // ---------- periodic progression checks ----------
  function progressCheck(): void {
    // The first new material is earned by playing: 3 perfect releases unlock Toastie for free.
    if (state.perfects >= eco.TOASTIE_PERFECTS && !state.owned.includes("toast") && !modes.run && !adActive && !document.querySelector("dialog[open]")) {
      void app.unlockSquishy("toast", true);
    }
    if (prog.ensureDaily(state, Date.now())) ui.toast("New daily objectives are in!");
    for (const name of prog.checkAchievements(state)) {
      state.goldenTaps += SPIN.goldenBonus;
      ui.toast(`Achievement: ${name}! +${SPIN.goldenBonus} golden squeezes`);
      audio.fanfare();
      saver.soon();
    }
    for (const what of prog.checkSpinMilestones(state)) {
      ui.toast(`${what}! ${giveSpin()}`);
      audio.golden();
      saver.soon();
    }
    for (const pet of prog.checkPetUnlocks(state)) {
      metric("firstPet");
      ui.toast(`${PET_BY_ID[pet].name} joined you! (earned)`);
      audio.reveal(RARITY_ORDER.indexOf(PET_BY_ID[pet].rarity));
      if (state.pet === pet) game.setPet(pet);
      saver.soon();
    }
    // Worlds: completing every objective grants a Legendary look, the world's backdrop and spins.
    if (!modes.run && !adActive && !document.querySelector("dialog[open]")) {
      for (const r of prog.checkWorlds(state, Math.random)) {
        const leg = r.legendary ? SQUISHY_BY_ID[r.legendary].name : null;
        platform.celebrate();
        audio.fanfare();
        saver.soon();
        void ui.message({
          title: `${r.world.name} complete!`,
          body: `<p>Every ${r.world.name} objective is done.</p><ul>${leg ? `<li><b>Legendary ${leg}</b>: an animated look with sparkles</li>` : ""}
            <li>The <b>${r.world.name} backdrop</b> for the ASMR room</li><li><b>${giveSpin()}</b></li></ul>`,
          actions: [{ id: "ok", label: "Wonderful!" }],
        });
        break; // one celebration at a time
      }
    }
    for (const mod of prog.checkLabUnlocks(state)) {
      metric("firstLab");
      // Only announce it once the Lab can be reached; before that it waits quietly in the Lab.
      if (!$("hubBtn").classList.contains("later")) {
        ui.toast(`Lab mod unlocked by play: ${LAB_BY_ID[mod].name}! Try it in the Squishy Lab`);
        audio.reveal(1);
      }
      saver.soon();
    }
    // Weekly goals measured as deltas of profile totals.
    const mastery = prog.masteryLevelSum(state);
    const variants = prog.unlockedVariantCount(state);
    if (state.stats.wkMastery === undefined) state.stats.wkMastery = mastery;
    if (state.stats.wkVariants === undefined) state.stats.wkVariants = variants;
    if (mastery > state.stats.wkMastery) { daily("masteryUp", mastery - state.stats.wkMastery); state.stats.wkMastery = mastery; }
    if (variants > state.stats.wkVariants) { daily("variants", variants - state.stats.wkVariants); state.stats.wkVariants = variants; }
    // Lab preview: one free 60 s taste of Extra soft at about 3–5 minutes, before the Lab opens.
    const busy = modes.run || adActive || document.querySelector("dialog[open]") || game.inspect;
    if (!prog.labOpen(state) && !state.stats.labPreview && (state.playSecs >= 180 || state.totalSqueezes >= 150) && !busy) {
      state.stats.labPreview = 1;
      metric("firstLabPreview");
      game.trialMod = "extraSoft";
      labPreviewUntil = Date.now() + 60_000;
      game.applySettings();
      game.body.impulse(1.4);
      game.say("Lab preview: Extra soft!", "#ffd9f5", 1.4);
      ui.toast("Free Lab preview: Extra soft for 60 s. Feel how squishy it gets!");
      saver.soon();
    }
    if (labPreviewUntil && Date.now() > labPreviewUntil) {
      labPreviewUntil = 0;
      game.trialMod = null;
      game.applySettings();
      ui.toast(prog.labOpen(state) ? "Preview over: Extra soft is in your Lab" : "Preview over. Get the full Squishy Lab in the Squishy Shop (first expansion)");
    }
    if (prog.unlockedVariantCount(state) > 0 && state.stats.variantNotice !== 1) {
      state.stats.variantNotice = 1;
      ui.toast("New variant unlocked! Pick it in the Collection");
    }
  }

  // Per-frame app work rides on the game loop so YouTube's onPause stops everything at once.
  const baseTick = game.tick.bind(game);
  game.tick = (dt: number) => {
    baseTick(dt);
    modes.update(dt);
    ui.frame(dt);
    saveClock += dt;
    if (saveClock > AUTOSAVE_SECS) { saveClock = 0; void saver.flush(); }
    activityClock += dt;
    if (activityClock > 0.25) {
      activityClock = 0;
      syncActivity();
      if (wheelDlg.open) renderWheelButtons(); // ad and meter states change with time
      if (trialUntil && Date.now() > trialUntil && !modes.run) {
        trialUntil = 0;
        ui.toast("Trial over. Unlock it in the Collection!");
        void game.equip(state.equipped);
      }
    }
    progressClock += dt;
    if (progressClock > 1) { progressClock = 0; progressCheck(); }
  };

  try {
    await game.equip(state.equipped);
  } catch {
    await game.equip("bunny");
  }
  const coin = new Image();
  coin.src = "assets/coin.webp";
  game.fx.coinImg = coin;
  await coin.decode().catch(() => {});
  applyChapterTheme();

  // Lifecycle handlers only after the game exists, so an early pause can't save a half-booted state.
  let pausedAt = 0;
  platform.onPause(() => {
    if (pausedAt) return;
    pausedAt = Date.now();
    game.stop();
    audio.setGate("paused", true);
    void saver.flush();
  });
  platform.onResume(() => {
    if (!pausedAt) return;
    const away = eco.offlineEarnings({ ...state, lastSavedAt: pausedAt }, Date.now());
    pausedAt = 0;
    audio.setGate("paused", false);
    if (away.secs > 30 && away.coins >= 1) {
      eco.earn(state, away.coins);
      ui.toast(`+${fmt(away.coins)} while you were away`);
    }
    if (!adActive) game.start();
  });

  game.tick(0);
  // Lay the biggest dialog out once behind the boot screen: the first text layout (fonts, symbols) is the slow part.
  ui.renderCollection();
  const warm = $("collectionDlg");
  warm.style.cssText = "display:block;visibility:hidden";
  void warm.offsetHeight;
  warm.style.cssText = "";
  const bootEl = $("boot");
  bootEl.classList.add("out"); // fade, don't cut, into the toy
  setTimeout(() => bootEl.remove(), 360);
  // A click on the dimmed backdrop closes a dialog the same way Escape does (and is refused the same way).
  document.addEventListener("click", (e) => {
    const dlg = e.target;
    if (!(dlg instanceof HTMLDialogElement) || !dlg.open) return;
    const r = dlg.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
    if (dlg.dispatchEvent(new Event("cancel", { cancelable: true }))) dlg.close();
  });
  game.start();
  gameReady = true;
  setInterval(updateGuide, 200);
  showHint();
  ui.refresh();
  platform.loadingStop();
  platform.gameReady();
  syncActivity();
  if (!canSave) ui.toast("Cloud save unavailable: progress won't be saved this session");

  // Welcome back: one purposeful goal first, offline earnings below it (with an equally prominent free claim).
  const away = eco.offlineEarnings(state, Date.now());
  const hasCoins = away.secs >= 60 && away.coins >= 1;
  // Banked before the dialog, in the same save that moves lastSavedAt: a refresh can neither lose them nor pay twice.
  if (!isNew && hasCoins) { eco.earn(state, away.coins); void saver.flush(); }
  const goal = isNew ? null : prog.pickReturnGoal(state);
  if (!isNew && (hasCoins || goal || state.exp.run)) {
    const offerDouble = hasCoins && canOffer("offline");
    const actions: { id: string; label: string; cls?: string }[] = [];
    if (hasCoins) {
      actions.push({ id: "claim", label: `Claim ${fmt(away.coins)}`, cls: goal ? "alt" : "" });
      if (offerDouble) actions.push({ id: "double", label: `▶ Optional ad · Claim ${fmt(away.coins * 2)}`, cls: "ad" });
    } else actions.push({ id: "claim", label: "Just squish", cls: "alt" });
    if (state.exp.run) actions.push({ id: "exp", label: `Resume expedition (stage ${Math.min(EXPEDITION.stages, state.exp.run.stage + 1)})`, cls: goal ? "alt" : "" });
    if (goal) actions.push({ id: "goal", label: goal.button });
    const choice = await ui.message({
      title: "Welcome back!",
      body: `${goal ? `<p class="return-goal">${goal.text}</p>` : ""}${hasCoins ? `<p>Your factory kept squeezing for ${fmtTime(away.secs)}.</p><strong>+${fmt(away.coins)}</strong>` : ""}`,
      actions,
    });
    if (hasCoins) {
      let gain = away.coins;
      if (offerDouble && choice !== "double") passOn("offline");
      if (choice === "double" && (await rewarded("offline-earnings-double"))) gain *= 2;
      eco.earn(state, gain - away.coins);
      ui.toast(`+${fmt(gain)} coins${choice === "goal" || choice === "exp" ? " collected" : ""}`);
    }
    if (choice === "exp") void runExpedition();
    if (choice === "goal" && goal) {
      prog.addStat(state, "returnGoalTaken");
      const a = goal.action;
      if (a.kind === "challenge") void modes.startChallenge(a.id, a.level);
      else if (a.kind === "signature") app.playSignature(a.id);
      else if (a.kind === "collection") ui.openCollection();
      else void app.equip(a.id);
    }
  }
  void saver.flush();
}

void boot();
