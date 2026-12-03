import "./style.css";
import platform from "virtual:platform";
import { AudioEngine } from "./audio.ts";
import {
  MACHINE_MILESTONES, MATERIALS, PET_BY_ID, RARITY_ORDER, SPIN, SQUISHIES, SQUISHY_BY_ID, TUNING, WHEEL,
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
import { WheelView, hatchSequence, oddsText } from "./wheel.ts";

const AUTOSAVE_SECS = 10;
/** Ad pacing: no interstitials in the first 5 minutes, at least 5 minutes apart, never right after a rewarded ad. */
const INTERSTITIAL_GAP_MS = 5 * 60_000;
const AFTER_REWARDED_MS = 90_000;
const TRIAL_MS = 3 * 60_000;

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
  let lastInterstitial = bootTime;
  let lastRewardedAt = 0;
  let trialUntil = 0;
  let labPreviewUntil = 0;
  const hintEl = $("hint");
  let taps = 0;
  let didDrag = false;
  const finePointer = matchMedia("(pointer: fine)").matches;

  const showHint = () => {
    hintEl.textContent = [
      finePointer ? "Tap the squishy! (Space works too)" : "Tap the squishy!",
      "Hold until it shakes, then let go!",
      "Now drag it to stretch!",
    ][state.hints] ?? "";
  };

  const metric = (k: MetricKey) => prog.metric(state, k);

  /** Applies daily/weekly progress and pays predictable rewards immediately. */
  const daily = (kind: DailyKind | WeeklyKind, n = 1, key?: string) => {
    for (const i of prog.bumpDaily(state, kind, n, key)) {
      if (i === -1) {
        state.spins = Math.min(SPIN.maxTokens, state.spins + 3);
        ui.toast("Weekly goal complete! Rare+ egg and 3 free spins");
        void openEgg("rare");
      } else {
        state.spins = Math.min(SPIN.maxTokens, state.spins + 1);
        const coins = eco.bonusCoins(state, Date.now(), 5);
        eco.earn(state, coins);
        prog.addStat(state, "dailies");
        ui.toast(`Daily objective done! +1 spin, +${fmt(coins)} coins`);
        audio.golden();
      }
      saver.soon();
    }
  };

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
      if (state.hints === 0 && kind === "tap" && ++taps >= 4) state.hints = 1;
      else if (state.hints === 2 && didDrag) { state.hints = 3; saver.soon(); }
      showHint();
    },
    gesture: onGesture,
    firstPerfect: () => {
      metric("firstPerfect");
      state.spins = Math.min(SPIN.maxTokens, state.spins + 1);
      state.hints = didDrag ? 3 : 2;
      showHint();
      ui.toast(`Free spin earned! ${eco.TOASTIE_PERFECTS - 1} more perfects unlock Toastie`);
      ui.refresh();
      saver.soon();
    },
    spinEarned: () => {
      audio.golden();
      ui.toast("Free spin ready! Tap ✦");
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

  /** Rewarded ad with a guaranteed, stated reward. Resolves true if earned. */
  const rewarded = async (rewardId: string): Promise<boolean> => {
    const ok = await runAd((h) => platform.rewarded(rewardId, h));
    if (ok) lastRewardedAt = Date.now();
    else {
      noteAdFailure();
      ui.toast("No ad available right now. Try again later.");
    }
    return ok;
  };

  // Rewarded buttons that never pay out get games rejected (CrazyGames Basic Launch disables ads),
  // so after repeated failures stop offering them for this session.
  let adFailures = 0;
  const noteAdFailure = () => {
    if (++adFailures >= 2) app.adsSupported = false;
  };

  /** Only at genuine transitions (challenge results, expansions). Never stacked after a rewarded ad. */
  const maybeInterstitial = async () => {
    const now = Date.now();
    if (!platform.adsSupported || now - lastInterstitial < INTERSTITIAL_GAP_MS || now - lastRewardedAt < AFTER_REWARDED_MS) return;
    lastInterstitial = now;
    await runAd((h) => platform.interstitial(h));
  };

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
    adsSupported: platform.adsSupported,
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
      else audio.buy();
      if (crossed) game.say(`${eco.machineById[id].name} output doubled!`, "#bdf0da");
      ui.refresh();
      saver.soon();
    },
    async unlockSquishy(id: SquishyId, earned = false) {
      const sq = SQUISHY_BY_ID[id];
      if (state.owned.includes(id) || (!earned && state.coins < sq.cost) || !eco.canUnlock(state, sq)) { audio.denied(); return; }
      if (!earned) state.coins -= sq.cost;
      state.owned.push(id);
      state.spins = Math.min(SPIN.maxTokens, state.spins + 1);
      metric("firstSquishy");
      platform.celebrate();
      platform.reportProgress((state.owned.length / SQUISHIES.length) * 100);
      void saver.flush();
      closeDialogs();
      trialUntil = 0;
      audio.fanfare();
      await game.equip(id);
      saver.soon();
      // A new squishy is a moment of excitement: no interstitial here.
      // Offer the signature challenge straight away, so the new toy gets played before the next purchase.
      // Not for the very first earned squishy (seconds into the game): the core squeeze comes first, and
      // its signature run waits in the Goals tab and the collection.
      const offerSig = prog.challengesOpen(state) && !(earned && state.owned.length <= 2);
      const pick = await ui.message({
        title: earned ? `You earned ${sq.name}!` : `${sq.name} joined your collection!`,
        art: `assets/squishy_${id}.webp`,
        body: `<p>${sq.blurb} <b>${sq.abilityText}.</b></p><p>All income +${TUNING.collectionBonus * 100}% · <b>+1 free spin</b></p><p>${sq.name}'s move: ${eco.materialSignature(id)}</p>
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
        body: `<p>You will earn</p><strong>★ ${fmt(gain)} Squish Stars</strong><p>+${fmt(gain * TUNING.starBonus * 100)}% income forever, plus stars to spend on specializations.</p>
          <ul><li>Keep: squishies, pets, mastery, stars, star upgrades, lab</li><li>Reset: coins, upgrades, machines</li><li>Bonus: 3 free spins</li>${headLine}
          ${!moving && unlock && unlock.ready && unlock.at === state.expansions + 1 ? `<li>Unlocks: <b>${unlock.name}</b> (${unlock.text})</li>` : ""}
          ${moving ? `<li>Next chapter: <b>${nextCh.name}</b> (${nextCh.unlocks.join(", ")})</li>` : ""}${state.expansions === 0 ? "<li>New: golden coins drift by. Tap them!</li>" : ""}</ul>`,
        actions: [{ id: "no", label: "Not yet", cls: "alt" }, { id: "yes", label: "Expand!" }],
      });
      if (ok !== "yes") return;
      await modes.abort();
      eco.prestige(state);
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
        body: `<strong>★ ${fmt(state.stars)} stars</strong><p>All income is now +${fmt(state.stars * TUNING.starBonus * 100)}%.</p>
          ${moving ? `<p>Unlocked: ${CHAPTERS[eco.chapterOf(state)].unlocks.join(" · ")}</p>` : ""}<p>Spend stars in the Expand tab.</p>`,
        actions: [{ id: "ok", label: "Back to squishing" }],
      });
      await maybeInterstitial();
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
      } else state.boostReadyAt = Date.now() + 60_000;
      ui.refresh();
    },
    settingsChanged() {
      audio.setVolumes(state.settings.sfx, state.settings.music);
      game.applySettings();
      saver.soon();
    },
    openWheel() {
      closeDialogs();
      wheelResult.textContent = "";
      wheelResult.classList.remove("show");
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
      ui.toast("Specialization stars refunded. Star upgrades stay.");
      ui.refresh();
      saver.soon();
    },
    async overdrive() {
      if (!(await rewarded("machine-overdrive-3x-3min"))) return;
      const now = Date.now();
      state.overdriveUntil = now + 3 * 60_000;
      state.overdriveReadyAt = state.overdriveUntil + 7 * 60_000;
      ui.toast("Machines ×3 for 3 minutes!");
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
  window.addEventListener("pointerdown", () => audio.unlock(), { capture: true });
  if (import.meta.env.DEV) Object.assign(window, { __squish: { game, state, ui, app, get modes() { return modes; } } });

  // ---------- challenges & events ----------

  modes = new Modes(game, state, audio, {
    busy: () => adActive || !!document.querySelector("dialog[open]"),
    challengeDone: (r) => {
      if (r.kind === "expedition") { expStageDone?.(r); expStageDone = null; } else void finishChallenge(r);
    },
    eventDone: (id, reward) => {
      eco.earn(state, reward);
      prog.addStat(state, "events");
      daily("events");
      const name = EVENTS.find((e) => e.id === id)!.name;
      if (reward >= 1) {
        game.celebrate(`+${fmt(reward)}`);
        ui.toast(`${name} complete! +${fmt(reward)} coins`);
      }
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
        state.spins = Math.min(SPIN.maxTokens, state.spins + 1);
        extras.push(`${SQUISHY_BY_ID[r.squishy].name} Pastel variant`, "+1 free spin");
      }
    }
    for (let m = 1; m <= (r.kind === "level" ? r.medal : 0); m++) {
      const key = `firstMedal_${r.id}_${m}`;
      if (state.stats[key]) continue;
      state.stats[key] = 1;
      if (m === 1) { const mod = prog.grantLabToken(state, Math.random); if (mod) extras.push(`Lab mod: ${LAB_BY_ID[mod].name}`); }
      if (m === 2) { const v = prog.grantVariantToken(state, Math.random); if (v) extras.push(`${SQUISHY_BY_ID[v.id].name} ${v.v} variant`); }
      if (m === 3) { state.eggShards += 1; extras.push("Egg shard"); const mod = prog.grantLabToken(state, Math.random); if (mod) extras.push(`Lab mod: ${LAB_BY_ID[mod].name}`); }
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
    const choice = await screens.results(r, async () => {
      if (!(await rewarded("challenge-double-coins"))) return false;
      eco.earn(state, r.reward);
      saver.soon();
      return true;
    });
    // Results → squishy is a genuine transition: the one natural interstitial slot.
    await maybeInterstitial();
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
      metric("firstExpedition");
      daily("expedition");
      platform.celebrate();
      audio.fanfare();
      void saver.flush();
      const lines = [
        `${reward.shards} egg shard${reward.shards > 1 ? "s" : ""}${total >= 2400 ? " (2,400+ points bonus)" : ""}`,
        reward.variant ? `Expedition tokens: ${SQUISHY_BY_ID[reward.variant.id].name} ${reward.variant.v} variant unlocked!` : `Expedition token ${state.exp.tokens}/${EXPEDITION.tokensPerVariant} toward a variant`,
      ];
      const actions = [{ id: "ok", label: "Collect", cls: app.adsSupported ? "alt" : "" }];
      if (app.adsSupported) actions.push({ id: "ad", label: "▶ Watch ad · +1 more shard", cls: "ad" });
      const pick = await ui.message({
        title: reward.best ? "New best expedition!" : "Expedition complete!",
        body: `<strong>${fmt(total)} points</strong><p>Best ${fmt(state.exp.best)} · ${state.exp.done} completed</p><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`,
        actions,
      });
      for (let i = 0; i < reward.shards; i++) await addShard();
      if (pick === "ad" && (await rewarded("expedition-extra-shard"))) await addShard();
      void saver.flush();
      await maybeInterstitial();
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
  const wheelSkipBtn = $<HTMLButtonElement>("wheelSkip");
  const wheel = new WheelView($("wheelHost"), audio);
  $("wheelOdds").textContent = oddsText();
  let pendingFrenzy = false;

  function renderWheelButtons(): void {
    const now = Date.now();
    const busy = wheel.spinning;
    wheelSpinBtn.disabled = busy || state.spins <= 0;
    wheelSpinBtn.textContent = state.spins > 0 ? `Spin! (${state.spins} free)` : "No free spins yet";
    wheelAdBtn.hidden = !(app.adsSupported && state.spins <= 0 && now >= state.adSpinReadyAt);
    wheelAdBtn.disabled = busy;
    wheelSkipBtn.hidden = !(busy && state.spinsDone > SPIN.skipAfter);
    $("wheelMeter").textContent = `Next free spin: ${Math.floor(state.spinMeter)}/${eco.meterTarget(state)} squeeze points (perfects count ×${SPIN.perfectPoints})`;
  }

  async function spin(): Promise<void> {
    if (wheel.spinning || state.spins <= 0) return;
    state.spins -= 1;
    state.spinsDone += 1;
    metric("firstSpin");
    const index = eco.rollWheel(Math.random);
    wheelResult.textContent = "";
    wheelResult.classList.remove("show");
    void saver.flush(); // the spin is spent; save before the result so reloading can't re-roll
    const anim = wheel.animateTo(index, SPIN.spinMs);
    renderWheelButtons();
    await anim;
    const text = await applyPrize(WHEEL[index]);
    wheelResult.textContent = text;
    wheelResult.classList.add("show");
    renderWheelButtons();
    ui.refresh();
    void saver.flush();
  }

  /** The ad option on the wheel is a guaranteed reward the player picks first, never a random spin. */
  async function bonusChoice(): Promise<void> {
    const now = Date.now();
    const coins = eco.bonusCoins(state, now, 3);
    const pick = await screens.choose([
      { id: "coins", label: `+${fmt(coins)} coins`, detail: "Coins right now" },
      { id: "boost", label: "2× income for 5 min", detail: "Stacks with any active boost" },
      { id: "shard", label: "+1 egg shard", detail: `${state.eggShards}/${SPIN.shardsPerEgg} toward a guaranteed Rare+ egg` },
    ]);
    if (!pick || !(await rewarded(`wheel-bonus-${pick}`))) { renderWheelButtons(); return; }
    state.adSpinReadyAt = Date.now() + SPIN.adCooldownSecs * 1000;
    if (pick === "coins") { eco.earn(state, coins); game.celebrate(`+${fmt(coins)}`); }
    if (pick === "boost") state.boostUntil = Math.max(Date.now(), state.boostUntil) + 5 * 60_000;
    if (pick === "shard") await addShard();
    audio.golden();
    renderWheelButtons();
    ui.refresh();
    void saver.flush();
  }

  async function addShard(): Promise<void> {
    state.eggShards += 1;
    if (state.eggShards >= SPIN.shardsPerEgg) {
      state.eggShards -= SPIN.shardsPerEgg;
      ui.toast("4 shards: a Rare+ egg!");
      await openEgg("rare");
    } else ui.toast(`Egg shard ${state.eggShards}/${SPIN.shardsPerEgg}`);
  }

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
        pendingFrenzy = true;
        audio.fanfare();
        return "Squish Frenzy! Close the wheel and squeeze!";
      case "egg":
        audio.fanfare();
        await openEgg(p.minRarity);
        return "You hatched a pet!";
      case "shard":
        await addShard();
        return `Egg shard! ${state.eggShards}/${SPIN.shardsPerEgg}`;
      case "labToken": {
        const mod = prog.grantLabToken(state, Math.random);
        if (!mod) return applyPrize(WHEEL.find((w) => w.id === "coins-m")!);
        metric("firstLab");
        audio.fanfare();
        return `Lab mod unlocked: ${LAB_BY_ID[mod].name}! Try it in the Squishy Lab`;
      }
      case "variantToken": {
        const v = prog.grantVariantToken(state, Math.random);
        if (!v) return applyPrize(WHEEL.find((w) => w.id === "coins-m")!);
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

  wheelSpinBtn.addEventListener("click", () => void spin());
  wheelAdBtn.addEventListener("click", () => void bonusChoice());
  wheelSkipBtn.addEventListener("click", () => wheel.skip());
  $("wheelHost").addEventListener("click", () => { if (wheel.spinning && state.spinsDone > SPIN.skipAfter) wheel.skip(); });
  wheelDlg.addEventListener("close", () => {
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
      state.spins = Math.min(SPIN.maxTokens, state.spins + 1);
      game.celebrate(recipe.name);
      audio.fanfare();
      ui.toast(`Recipe discovered: ${recipe.name}! +1 free spin`);
      void saver.flush();
    } else saver.soon();
  }

  // ---------- secondary screens ----------
  screens = new Screens({
    state,
    get adsSupported() { return app.adsSupported; },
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
      body: "<p>This erases your coins, squishies, pets, stars, medals, lab mods and spins and starts over from Mochi Bunny. Your sound settings stay. <b>This can't be undone.</b></p>",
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
      state.spins = Math.min(SPIN.maxTokens, state.spins + 1);
      ui.toast(`Achievement: ${name}! +1 free spin`);
      audio.fanfare();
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
      for (const r of prog.checkWorlds(state, Math.random, SPIN.maxTokens)) {
        const leg = r.legendary ? SQUISHY_BY_ID[r.legendary].name : null;
        platform.celebrate();
        audio.fanfare();
        saver.soon();
        void ui.message({
          title: `${r.world.name} complete!`,
          body: `<p>Every ${r.world.name} objective is done.</p><ul>${leg ? `<li><b>Legendary ${leg}</b>: an animated look with sparkles</li>` : ""}
            <li>The <b>${r.world.name} backdrop</b> for the ASMR room</li><li><b>+3 free spins</b></li></ul>`,
          actions: [{ id: "ok", label: "Wonderful!" }],
        }).then(() => maybeInterstitial());
        break; // one celebration at a time
      }
    }
    for (const mod of prog.checkLabUnlocks(state)) {
      metric("firstLab");
      ui.toast(`Lab mod unlocked by play: ${LAB_BY_ID[mod].name}! Try it in the Squishy Lab`);
      audio.reveal(1);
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
  $("boot").remove();
  game.start();
  showHint();
  ui.refresh();
  platform.loadingStop();
  platform.gameReady();
  syncActivity();
  if (!canSave) ui.toast("Cloud save unavailable: progress won't be saved this session");

  // Welcome back: one purposeful goal first, offline earnings below it (with an equally prominent free claim).
  const away = eco.offlineEarnings(state, Date.now());
  const hasCoins = away.secs >= 60 && away.coins >= 1;
  const goal = isNew ? null : prog.pickReturnGoal(state);
  if (!isNew && (hasCoins || goal || state.exp.run)) {
    const actions: { id: string; label: string; cls?: string }[] = [];
    if (hasCoins) {
      actions.push({ id: "claim", label: `Claim ${fmt(away.coins)}`, cls: app.adsSupported || goal ? "alt" : "" });
      if (app.adsSupported) actions.push({ id: "double", label: `▶ Watch ad · Claim ${fmt(away.coins * 2)}`, cls: "ad" });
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
      if (choice === "double" && (await rewarded("offline-earnings-double"))) gain *= 2;
      eco.earn(state, gain);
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
