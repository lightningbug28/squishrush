// DOM UI: HUD, shop panel, collection, settings, message dialogs, toasts. Rows are built once and patched at ~6 Hz.
import { calloutShowing } from "./fx.ts";
import {
  EGG_PITY, MACHINES, MATERIALS, PETS, RARITIES, SQUISHIES, TUNING, UPGRADES,
  type MachineId, type PetId, type SquishyId, type UpgradeId,
} from "./data.ts";
import {
  TOASTIE_PERFECTS, canUnlock, chapterOf, isMastered, machineCost, machineMaxAffordable, machineRate, masteryLevel, nextMilestone,
  nextSquishy, objectiveProgress, worldOpen, perSecond, perSqueeze, petStage, rebuildMachines, starPoints, starsFromRun, upgradeById, upgradeCost,
  baseProduction,
} from "./economy.ts";
import { fmt, fmtTime } from "./format.ts";
import {
  ACCESSORIES, CHAPTERS, EXPANSION_UNLOCKS, WORLDS, WORLD_BY_ID, PET_STAGES, PET_UNLOCKS, REBUILD_FROM, SPECS, SPEC_MAX, STAR_UPS, VARIANTS, specCost,
  type Accessory, type SpecId, type StarUpId, type VariantId,
} from "./meta.ts";
import { challengesOpen, starUpOpen, variantUnlocked, worldObjectives } from "./progress.ts";
import type { GameState } from "./state.ts";

export interface App {
  state: GameState;
  /** An optional ad can be offered right now (available, and the shared cooldown is over). */
  readonly adsReady: boolean;
  playSignature(id: SquishyId): void;
  buyUpgrade(id: UpgradeId): void;
  buyMachine(id: MachineId, count: number): void;
  unlockSquishy(id: SquishyId, earned?: boolean): void;
  equip(id: SquishyId): void;
  inspect(id: SquishyId): void;
  prestige(): void;
  watchBoost(): void;
  openBoosts(): void;
  settingsChanged(): void;
  openWheel(): void;
  equipPet(id: PetId | null): void;
  setVariant(id: SquishyId, v: VariantId): void;
  setFused(id: SquishyId | null): void;
  setPetAcc(id: PetId, acc: Accessory): void;
  buySpec(id: SpecId): void;
  buyStarUp(id: StarUpId): void;
  resetSpecs(): void;
  overdrive(): void;
  trial(id: SquishyId): void;
  masteryBoost(id: SquishyId): void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const ICONS: Record<UpgradeId, string> = { power: "paw", perfect: "wand", combo: "flame", elastic: "spring", golden: "star", frenzy: "bolt" };

const coinImg = '<img src="assets/coin.webp" alt="" width="16" height="16">';
const VARIANT_SWATCH: Record<VariantId, string> = {
  original: "#f3d9cf", pastel: "#fdf1f6", glitter: "repeating-linear-gradient(45deg,#fff3c4 0 3px,#f6d3e7 3px 6px)",
  golden: "#f2c45a", rainbow: "linear-gradient(90deg,#f6a5b9,#ffd77a,#9fe3c6,#a9c8f5,#d3b4f2)",
  legendary: "conic-gradient(from 30deg,#fff6d8,#f8c8ff,#bfe8ff,#d8ffe8,#fff6d8)",
};
const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

interface Row { el: HTMLButtonElement; name: HTMLElement; desc: HTMLElement; cost: HTMLElement; progress?: HTMLElement }

function button(label: string, cls: string, fn: () => void, disabled = false): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `btn ${cls}`;
  b.innerHTML = label;
  b.disabled = disabled;
  b.addEventListener("click", fn);
  return b;
}

type MessageOpts = { title: string; body: string; art?: string; actions: { id: string; label: string; cls?: string }[] };

/** Resolves once no dialog is open and no challenge is running, so modals never stack. */
export async function whenClear(): Promise<void> {
  while (document.querySelector("dialog[open]") || document.body.classList.contains("challenge")) await new Promise((r) => setTimeout(r, 200));
}

export class Ui {
  private upgradeRows = new Map<UpgradeId, Row>();
  private machineRows = new Map<MachineId, Row>();
  private selectPanel!: (tab: HTMLButtonElement) => void;
  private buyAmount: number | "max" = 1;
  private shownCoins = 0;
  private els = {
    coins: $("coins"), rate: $("rate"), stars: $("stars"), starsBtn: $("starsBtn"), love: $("love"), loveBtn: $("loveBtn"), boostBtn: $("boostBtn"), boostLabel: $("boostLabel"),
    collectionDot: $("collectionBtn").querySelector<HTMLElement>(".dot")!, expandTab: $("tab-expand"), buyAmount: $("buyAmount"),
    strip: $("machinesStrip"), expand: $("list-expand"), goalsBtn: $("goalsBtn"),
    goalsDot: $("goalsBtn").querySelector<HTMLElement>(".dot")!,
  };
  private stripKey = "";
  private expandKey = "";
  private goalKey = "";
  private lastShownForBump = 0;
  private goal = {
    btn: $<HTMLButtonElement>("goal"), art: $<HTMLImageElement>("goalArt"), name: $("goalName"), desc: $("goalDesc"), fill: $("goalFill"), kind: $("goalKind"), roster: $("roster"),
  };
  private spin = { btn: $<HTMLButtonElement>("spinBtn"), count: $("spinCount") };

  constructor(private app: App) {
    this.buildUpgrades();
    this.buildMachines();
    this.bindTabs();
    this.bindDialogs();
    this.bindSettings();
    this.els.boostBtn.addEventListener("click", () => app.openBoosts());
    const auto = $("autoBtn");
    const syncAuto = () => auto.setAttribute("aria-pressed", String(app.state.settings.auto));
    syncAuto();
    auto.addEventListener("click", () => {
      app.state.settings.auto = !app.state.settings.auto;
      syncAuto();
      this.toast(app.state.settings.auto ? "Auto squeeze on" : "Auto squeeze off");
      app.settingsChanged();
    });
    this.els.starsBtn.addEventListener("click", () => {
      if (this.els.expandTab.hidden) this.toast("Earn Squish Gems by expanding your factory. Keep squeezing!");
      else this.selectPanel(this.els.expandTab as HTMLButtonElement);
    });
    this.els.loveBtn.addEventListener("click", () => this.openCollection("equipped"));
    $("plate").addEventListener("click", () => this.openCollection("equipped"));
    $("petsBtn").addEventListener("click", () => this.openCollection("pets"));
    this.spin.btn.addEventListener("click", () => app.openWheel());
    this.goal.btn.addEventListener("click", () => {
      const next = nextSquishy(app.state);
      if (!next) return;
      if (app.state.coins >= next.cost) { app.unlockSquishy(next.id); return; }
      // Explain the goal in one line instead of opening the full collection.
      this.toast(next.id === "toast" && app.state.perfects < TOASTIE_PERFECTS
        ? `Hold the squishy until it shakes, then let go. ${TOASTIE_PERFECTS - app.state.perfects} more perfect squeezes earn Toastie!`
        : `Collect ${fmt(next.cost)} coins to unlock ${next.name}. Upgrades and machines speed it up!`);
    });
    this.shownCoins = app.state.coins;
    // Write the real balance before the first frame so a loaded save never flashes 0.
    this.els.coins.textContent = fmt(app.state.coins);
    this.els.rate.textContent = fmt(perSecond(app.state, Date.now()));
    this.lastShownForBump = app.state.coins;
  }

  /** Small scale pop on the coin counter (spatial feedback for big payouts and purchases). */
  bump(): void {
    const c = this.els.coins;
    c.classList.remove("bump-in");
    void c.offsetWidth; // restart the animation
    c.classList.add("bump-in");
  }

  flashRow(kind: "upgrade" | "machine", id: string): void {
    const row = (kind === "upgrade" ? this.upgradeRows.get(id as UpgradeId) : this.machineRows.get(id as MachineId))?.el;
    if (!row) return;
    row.classList.remove("bought");
    void row.offsetWidth;
    row.classList.add("bought");
  }

  private row(icon: string): Row {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "item";
    el.innerHTML = `<span class="ico">${icon}</span><span><div class="name"></div><div class="desc"></div></span><span class="cost"></span>`;
    return { el, name: el.querySelector(".name")!, desc: el.querySelector(".desc")!, cost: el.querySelector(".cost")! };
  }

  private buildUpgrades(): void {
    const list = $("list-upgrades");
    for (const u of UPGRADES) {
      const r = this.row(`<img src="assets/ui_${ICONS[u.id]}.webp" alt="" width="60" height="60">`);
      r.el.addEventListener("click", () => this.app.buyUpgrade(u.id));
      list.append(r.el);
      this.upgradeRows.set(u.id, r);
    }
  }

  private buildMachines(): void {
    const list = $("list-machines");
    for (const m of MACHINES) {
      const r = this.row(`<img src="assets/machine_${m.id}.webp" alt="" width="40" height="40" loading="lazy">`);
      const bar = document.createElement("div");
      bar.className = "progress";
      bar.innerHTML = "<i></i>";
      r.desc.after(bar);
      r.progress = bar.firstElementChild as HTMLElement;
      r.el.addEventListener("click", () => {
        const n = this.buyAmount === "max" ? machineMaxAffordable(this.app.state, m.id) : this.buyAmount;
        this.app.buyMachine(m.id, Math.max(1, n));
      });
      list.append(r.el);
      this.machineRows.set(m.id, r);
    }
    this.els.buyAmount.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-amount]");
      if (!b) return;
      this.buyAmount = b.dataset.amount === "max" ? "max" : Number(b.dataset.amount);
      for (const x of this.els.buyAmount.querySelectorAll("button")) x.setAttribute("aria-checked", String(x === b));
      this.refresh();
    });
  }

  private bindTabs(): void {
    this.selectPanel = bindTablist([...document.querySelectorAll<HTMLButtonElement>('.panel .tabs [role="tab"]')], () => this.refresh());
  }

  private bindDialogs(): void {
    for (const d of document.querySelectorAll<HTMLDialogElement>("dialog")) {
      d.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).closest("[data-close]")) d.close();
      });
    }
    $("collectionBtn").addEventListener("click", () => this.openCollection());
    $("settingsBtn").addEventListener("click", () => this.openSettings());
  }

  private bindSettings(): void {
    const s = this.app.state.settings;
    const music = $<HTMLInputElement>("musicVol"), sfx = $<HTMLInputElement>("sfxVol");
    const haptics = $<HTMLInputElement>("haptics"), reduced = $<HTMLInputElement>("reduced"), muted = $<HTMLInputElement>("muted");
    if (!("vibrate" in navigator)) $("hapticsRow").hidden = true;
    const sync = () => {
      music.value = String(s.music);
      sfx.value = String(s.sfx);
      haptics.checked = s.haptics;
      muted.checked = s.muted;
      reduced.checked = s.reducedEffects;
    };
    sync();
    music.addEventListener("input", () => { s.music = Number(music.value); this.app.settingsChanged(); });
    sfx.addEventListener("input", () => { s.sfx = Number(sfx.value); this.app.settingsChanged(); });
    muted.addEventListener("change", () => { s.muted = muted.checked; this.app.settingsChanged(); });
    haptics.addEventListener("change", () => { s.haptics = haptics.checked; this.app.settingsChanged(); });
    reduced.addEventListener("change", () => { s.reducedEffects = reduced.checked; this.app.settingsChanged(); });
  }

  openSettings(): void {
    const s = this.app.state;
    const m = s.metrics;
    const milestones = Object.entries(m).map(([k, v]) => `<li>${k.replace(/^first/, "First ").replace(/([A-Z])/g, " $1").trim()}: ${fmtTime(v ?? 0)}</li>`).join("");
    $("stats").innerHTML = [
      ["Total squeezes", fmt(s.totalSqueezes)],
      ["Coins earned (all time)", fmt(s.lifetimeEarned)],
      ["Squish Gems", fmt(s.stars)],
      ["Chapter", CHAPTERS[chapterOf(s)].name],
      ["Squishies collected", `${s.owned.length}/${SQUISHIES.length}`],
      ["Play time", fmtTime(s.playSecs)],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")
      + (milestones && import.meta.env.DEV ? `<dt class="span">Playtest milestones</dt><dd class="span"><details><summary>Show</summary><ul class="metrics">${milestones}</ul></details></dd>` : "");
    $<HTMLDialogElement>("settingsDlg").showModal();
  }

  openCollection(at: "top" | "equipped" | "pets" = "top"): void {
    this.renderCollection();
    const dlg = $<HTMLDialogElement>("collectionDlg");
    // Laying out every card at once drops frames: open with the first few, add the rest while it fades in.
    const cards = [...dlg.querySelectorAll<HTMLElement>("#collectionGrid > *, #petGrid > *")];
    const rest = cards.slice(5);
    for (const c of rest) c.style.display = "none";
    dlg.showModal();
    dlg.scrollTop = 0;
    const more = () => {
      for (const c of rest.splice(0, 4)) c.style.display = "";
      if (rest.length) { requestAnimationFrame(more); return; }
      const target = at === "pets" ? $("petsTitle") : at === "equipped" ? dlg.querySelector("#collectionGrid .equipped") : null;
      target?.scrollIntoView({ block: at === "pets" ? "start" : "center" });
    };
    requestAnimationFrame(more);
  }

  renderCollection(): void {
    const s = this.app.state;
    const grid = $("collectionGrid");
    const reachable = SQUISHIES.filter((q) => canUnlock(s, q)).length;
    const complete = s.owned.length === SQUISHIES.length;
    $("collectionSummary").textContent = complete
      ? "Collection complete! Every squishy owned. More are on the way in future updates."
      : `${s.owned.length}/${SQUISHIES.length} collected (${reachable} in open worlds) · each adds +${TUNING.collectionBonus * 100}% to all income`;
    const now = Date.now();
    const trialTarget = nextSquishy(s);
    // Name and preview the next two squishies so players want something specific (playtest U2).
    const previews = SQUISHIES.filter((q) => !s.owned.includes(q.id)).slice(0, 2).map((q) => q.id);
    // One section per world: header with its objectives, then its squishies.
    const worldHead = (wid: (typeof WORLDS)[number]["id"]) => {
      const w = WORLD_BY_ID[wid];
      const open = s.expansions >= w.unlock.expansions;
      const objs = worldObjectives(s, w);
      const done = s.worldsDone.includes(w.id);
      const head = document.createElement("div");
      head.className = `world-head${open ? "" : " locked"}${done ? " done" : ""}`;
      head.dataset.world = w.id;
      head.innerHTML = `<div><b>${done ? "✓ " : ""}${w.name}</b><small>${w.blurb}</small></div>
        <span>${!open ? `Opens after the ${ordinal(w.unlock.expansions)} expansion` : done ? "Complete" : `${objs.filter((o) => o.done).length}/${objs.length} objectives`}</span>
        ${open ? `<details><summary>Objectives · reward: a Legendary look, the ${w.name} backdrop and a free spin</summary>
          <ul class="objectives">${objs.map((o) => `<li class="${o.done ? "done" : ""}"><span>${o.done ? "✓ " : ""}${o.text}</span><i style="--p:${o.prog / o.target}"></i></li>`).join("")}</ul></details>` : ""}`;
      return head;
    };
    let lastWorld = "";
    grid.replaceChildren(...SQUISHIES.flatMap((sq) => {
      const pre: HTMLElement[] = [];
      if (sq.world !== lastWorld) { lastWorld = sq.world; pre.push(worldHead(sq.world)); }
      const owned = s.owned.includes(sq.id);
      const card = document.createElement("div");
      card.className = `card${owned ? "" : " locked"}${s.equipped === sq.id ? " equipped" : ""}`;
      const lvl = masteryLevel(s.mastery[sq.id]);
      const gated = !canUnlock(s, sq);
      card.innerHTML = `
        <img src="assets/squishy_${sq.id}.webp" alt="" width="96" height="96" loading="lazy">
        <h3>${owned || previews.includes(sq.id) ? sq.name : "???"}${owned && isMastered(s, sq.id) ? ' <span class="mastered" title="Fully mastered">★</span>' : ""}</h3>
        ${!owned && previews.includes(sq.id) ? `<span class="preview-move">Move: ${MATERIALS[sq.material].signature}</span>` : ""}
        <span class="mat">${MATERIALS[sq.material].name}</span>
        <p>${sq.abilityText}</p>
        ${owned ? `<span class="mastery">Mastery ${lvl} · ${fmt(s.mastery[sq.id])} squeezes</span>` : ""}
        <div class="btns"></div>`;
      const btns = card.querySelector(".btns")!;
      if (owned) {
        const objectives = document.createElement("ul");
        objectives.className = "objectives";
        objectives.innerHTML = objectiveProgress(s, sq.id).map((o) =>
          `<li class="${o.done ? "done" : ""}"><span>${o.done ? "✓ " : ""}${o.text}</span><i style="--p:${o.prog / o.target}"></i></li>`).join("");
        card.insertBefore(objectives, btns);
        const variants = document.createElement("div");
        variants.className = "variants";
        variants.setAttribute("role", "radiogroup");
        variants.setAttribute("aria-label", "Variant");
        for (const v of VARIANTS) {
          const unlocked = variantUnlocked(s, sq.id, v.id);
          const b = document.createElement("button");
          b.type = "button";
          b.className = "swatch";
          b.setAttribute("role", "radio");
          b.setAttribute("aria-checked", String((s.variant[sq.id] ?? "original") === v.id));
          b.title = unlocked ? v.name : `${v.name}: ${v.how}`;
          b.setAttribute("aria-label", unlocked ? v.name : `${v.name} (locked: ${v.how})`);
          b.style.background = VARIANT_SWATCH[v.id];
          b.disabled = !unlocked;
          b.addEventListener("click", () => { this.app.setVariant(sq.id, v.id); this.renderCollection(); });
          variants.append(b);
        }
        card.insertBefore(variants, btns);
        if (s.equipped !== sq.id) btns.append(button("Equip", "", () => this.app.equip(sq.id)));
        btns.append(button("ASMR", "alt", () => this.app.inspect(sq.id)));
        if (challengesOpen(s)) {
          const done = s.sigDone.includes(sq.id);
          btns.append(button(done ? "Signature ✓" : "Signature run", done ? "alt" : "", () => this.app.playSignature(sq.id)));
        }
        if (chapterOf(s) >= 3 && s.equipped !== sq.id) {
          btns.append(button(s.fused === sq.id ? "Unfuse" : "Fuse", "alt", () => { this.app.setFused(s.fused === sq.id ? null : sq.id); this.renderCollection(); }));
        }
        if (this.app.adsReady && s.equipped === sq.id && now >= s.masteryAdReadyAt) {
          btns.append(button("▶ +100 mastery", "ad small", () => this.app.masteryBoost(sq.id)));
        }
      } else if (gated) {
        btns.append(button(`Opens with ${WORLD_BY_ID[sq.world].name}`, "alt", () => {}, true));
      } else {
        btns.append(button(`${coinImg} ${fmt(sq.cost)}`, "", () => this.app.unlockSquishy(sq.id), s.coins < sq.cost));
        if (this.app.adsReady && trialTarget?.id === sq.id && now >= s.trialReadyAt) {
          btns.append(button("▶ Try 3 min", "ad small", () => this.app.trial(sq.id)));
        }
      }
      return [...pre, card];
    }));
    this.renderPets();
  }

  private renderPets(): void {
    const s = this.app.state;
    const owned = PETS.filter((p) => s.pets[p.id] > 0).length;
    $("petSummary").textContent = owned === 0
      ? "Hatch pets from wheel eggs, or earn each one by its goal below. Duplicates level a pet up."
      : `${owned}/${PETS.length} pets · Pet shards ${s.eggShards}/4 · Epic+ within ${EGG_PITY.epic - s.eggsSinceEpic} eggs · Legendary within ${EGG_PITY.legendary - s.eggsSinceLegendary}`;
    $("petGrid").replaceChildren(...PETS.map((p) => {
      const lvl = s.pets[p.id];
      const r = RARITIES[p.rarity];
      const xp = s.petXp[p.id];
      const stage = petStage(xp);
      const next = PET_STAGES[stage + 1];
      const card = document.createElement("div");
      card.className = `card${lvl ? "" : " locked"}${s.pet === p.id ? " equipped" : ""}`;
      card.innerHTML = `
        <img src="assets/pet_${p.id}.webp" alt="" width="84" height="84" loading="lazy">
        <span class="rarity" style="background:${r.color};color:${r.ink}">${r.name}</span>
        <h3>${lvl ? `${p.name} · Lv ${lvl}` : p.name}</h3>
        <p>${p.describe(Math.max(1, lvl))}</p>
        ${lvl ? `<span class="mastery">${PET_STAGES[stage].name}${next ? ` · ${xp}/${next.xp} XP` : " · fully grown"}</span>` : `<p class="unlock-hint">Or earn it: ${PET_UNLOCKS[p.id]}</p>`}
        <div class="btns"></div>`;
      if (lvl) {
        const btns = card.querySelector(".btns")!;
        btns.append(button(s.pet === p.id ? "Put away" : "Take along", s.pet === p.id ? "alt" : "", () => {
          this.app.equipPet(s.pet === p.id ? null : p.id);
          this.renderCollection();
        }));
        const accs = ACCESSORIES.filter((a) => a.stage <= stage);
        if (accs.length > 1) {
          const cur = s.petAcc[p.id] ?? "none";
          const nextAcc = accs[(accs.findIndex((a) => a.id === cur) + 1) % accs.length];
          btns.append(button(`Wear: ${ACCESSORIES.find((a) => a.id === cur)!.name}`, "alt small", () => {
            this.app.setPetAcc(p.id, nextAcc.id);
            this.renderCollection();
          }));
        }
      }
      return card;
    }));
  }

  /** Squishies we've already nudged the player to save for (once each per session). */
  private savedFor = new Set<string>();
  private renderGoal(): void {
    const s = this.app.state;
    const next = nextSquishy(s);
    const btn = this.goal.btn;
    btn.hidden = !next;
    if (!next) return;
    const affordable = s.coins >= next.cost;
    const key = `${next.id}|${affordable}|${s.owned.length}|${s.expansions}`;
    if (key !== this.goalKey) {
      this.goalKey = key;
      // The collection hook, visible from the first second: each toy is a different material with its own move.
      const upcoming = SQUISHIES.filter((q) => q.id !== next.id && !s.owned.includes(q.id) && worldOpen(s, q.world)).slice(0, 3);
      this.goal.roster.innerHTML = `<b>${s.owned.length}/${SQUISHIES.length}</b><span>collected</span>${upcoming.map((q) => `<img src="assets/squishy_${q.id}.webp" alt="" draggable="false" />`).join("")}`;
      this.goal.art.src = `assets/squishy_${next.id}.webp`;
      this.goal.name.textContent = affordable ? `Unlock ${next.name}!` : next.name;
      btn.classList.toggle("affordable", affordable);
      btn.setAttribute("aria-label", `Next squishy: ${next.name}, ${fmt(next.cost)} coins`);
    }
    if (next.id === "toast" && s.perfects < TOASTIE_PERFECTS && !affordable) {
      // Earned route first: perfect releases (the coin price still works, and the card says so once it's affordable).
      this.goal.kind.textContent = `Next · ${MATERIALS[next.material].name}`;
      btn.classList.remove("close");
      this.goal.desc.textContent = `Perfect squeezes ${s.perfects}/${TOASTIE_PERFECTS}`;
      this.goal.fill.style.transform = `scaleX(${s.perfects / TOASTIE_PERFECTS})`;
      return;
    }
    // Past halfway, nudge the player to save instead of spending everything on upgrades.
    const close = !affordable && s.coins >= next.cost * 0.5;
    btn.classList.toggle("close", close);
    this.goal.kind.textContent = close ? "Almost there · save up!" : `Next · ${MATERIALS[next.material].name}`;
    const rate = close ? perSecond(s, Date.now()) : 0;
    const eta = rate > 0 ? (next.cost - s.coins) / rate : Infinity;
    this.goal.desc.textContent = `${fmt(Math.min(s.coins, next.cost))}/${fmt(next.cost)}${eta < 600 ? ` · ~${fmtTime(eta)}` : " coins"}`;
    if (close && !this.savedFor.has(next.id)) { this.savedFor.add(next.id); this.toast(`Almost there! Save up for ${next.name}`); }
    this.goal.fill.style.transform = `scaleX(${Math.min(1, s.coins / next.cost)})`;
  }

  private renderSpin(): void {
    const s = this.app.state;
    this.spin.btn.classList.toggle("has-spin", s.spins > 0);
    this.spin.count.hidden = s.spins === 0;
    this.spin.count.textContent = String(s.spins);
    this.spin.btn.setAttribute("aria-label", s.spins > 0 ? `Squish Wheel: ${s.spins} free spins` : "Squish Wheel");
  }

  private toasts: string[] = [];
  /** Messages show one at a time, so they never pile up over the toy. */
  toast(text: string): void {
    if (this.toasts.includes(text)) return;
    this.toasts.push(text);
    if (this.toasts.length === 1) this.nextToast();
  }

  private nextToast(): void {
    // Hold messages back during a challenge: its card sits where they appear.
    if (document.body.classList.contains("challenge")) { setTimeout(() => this.nextToast(), 700); return; }
    // Never cover a big callout ("FIRST PERFECT!", "Mastery 1!"): wait until it has been read.
    if (calloutShowing()) { setTimeout(() => this.nextToast(), 250); return; }
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = this.toasts[0];
    $("toasts").append(t);
    this.placeToasts();
    const stay = this.toasts.length > 1 ? 1500 : 2400;
    setTimeout(() => t.classList.add("out"), stay);
    setTimeout(() => {
      t.remove();
      this.toasts.shift();
      if (this.toasts.length) this.nextToast();
    }, stay + 260);
  }

  /** Keeps the toast off the goal card: beside it when there is room, otherwise just under it. */
  private placeToasts(): void {
    const box = $("toasts");
    box.style.left = box.style.top = box.style.maxWidth = box.style.translate = "";
    const goal = this.goal.btn;
    if (goal.hidden || !goal.offsetParent) return;
    const g = goal.getBoundingClientRect(), b = box.getBoundingClientRect();
    const overlaps = b.left < g.right + 6 && b.right > g.left && b.top < g.bottom && b.bottom > g.top;
    // The toy's top edge (viewport px): a toast that would drop onto the toy goes on the goal card instead.
    const toyTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--toy-top")) || Infinity;
    if (!overlaps && b.bottom <= toyTop) return;
    const panel = document.querySelector<HTMLElement>(".panel");
    const p = panel?.getBoundingClientRect();
    const right = p && p.width > 0 && p.left > g.right && p.top < g.bottom ? p.left - 8 : innerWidth - 8;
    const room = right - (g.right + 8);
    if (room >= 200) {
      box.style.left = `${g.right + 8 + room / 2}px`;
      box.style.maxWidth = `${room}px`;
    } else {
      // No room beside it (phones): briefly sit on the goal card itself rather than drop onto the toy.
      box.style.left = `${(g.left + g.right) / 2}px`;
      box.style.maxWidth = `${Math.max(g.width, 220)}px`;
      box.style.top = `${g.top + Math.max(0, (g.height - b.height) / 2)}px`;
    }
  }

  /** Generic modal. Resolves with the chosen action id, or null if dismissed (Esc).
   * Messages queue: each waits for the one before it, for any other open dialog and for a running challenge. */
  private msgChain: Promise<unknown> = Promise.resolve();
  message(opts: MessageOpts): Promise<string | null> {
    const run = this.msgChain.then(async () => { await whenClear(); return this.showMessage(opts); });
    this.msgChain = run.catch(() => null);
    return run;
  }

  private showMessage(opts: MessageOpts): Promise<string | null> {
    const dlg = $<HTMLDialogElement>("messageDlg");
    $("msgTitle").textContent = opts.title;
    $("msgBody").innerHTML = opts.body;
    const art = $<HTMLImageElement>("msgArt");
    art.hidden = !opts.art;
    if (opts.art) art.src = opts.art;
    const actions = $("msgActions");
    return new Promise((resolve) => {
      let choice: string | null = null;
      actions.replaceChildren(...opts.actions.map((a) => button(a.label, a.cls ?? "", () => { choice = a.id; dlg.close(); })));
      dlg.addEventListener("close", () => resolve(choice), { once: true });
      dlg.showModal();
    });
  }

  /** Called every frame; does cheap work only at ~15 Hz / 6 Hz. */
  private hudTimer = 0;
  private listTimer = 0;
  frame(dt: number): void {
    const s = this.app.state;
    // Smoothly animated counter that never overshoots.
    this.shownCoins += (s.coins - this.shownCoins) * Math.min(1, dt * 10);
    if (Math.abs(s.coins - this.shownCoins) < 1 || s.coins < this.shownCoins) this.shownCoins = s.coins;
    this.hudTimer += dt;
    this.listTimer += dt;
    if (this.hudTimer > 1 / 15) {
      this.hudTimer = 0;
      this.els.coins.textContent = fmt(this.shownCoins);
      // Pop the counter on sudden big jumps (perfects, golden, wheel prizes), not on steady income.
      if (this.shownCoins > this.lastShownForBump * 1.15 + 5) this.bump();
      this.lastShownForBump = this.shownCoins;
      this.els.rate.textContent = fmt(perSecond(s, Date.now()));
    }
    if (this.listTimer > 1 / 6) {
      this.listTimer = 0;
      this.refresh();
    }
  }

  refresh(): void {
    const s = this.app.state;
    const now = Date.now();
    const seen = Math.max(s.runEarned, s.coins);
    // "Best value": the affordable buy with the most income per coin (playtest U2).
    const candidates: { el: HTMLElement; value: number }[] = [];

    UPGRADES.forEach((u, i) => {
      const r = this.upgradeRows.get(u.id)!;
      const lvl = s.upgrades[u.id];
      r.el.hidden = !(lvl > 0 || i < 1 || u.baseCost <= seen * 2.5);
      if (r.el.hidden) return;
      const maxed = lvl >= u.max;
      const cost = upgradeCost(s, u.id);
      r.name.innerHTML = `${u.name}<small>Lv ${lvl}</small>`;
      r.desc.textContent = maxed ? "Maxed out" : upgradeById[u.id].describe(lvl);
      r.cost.innerHTML = maxed ? "MAX" : `${coinImg}${fmt(cost)}`;
      r.el.classList.toggle("maxed", maxed);
      r.el.disabled = maxed || s.coins < cost;
      if (u.id === "power" && !r.el.disabled) {
        const gain = (perSqueeze({ ...s, upgrades: { ...s.upgrades, power: lvl + 1 } }, now) - perSqueeze(s, now)) * 3;
        candidates.push({ el: r.el, value: gain / cost });
      }
    });

    const ownedAny = MACHINES.map((m) => s.machines[m.id] > 0);
    const lastOwned = ownedAny.lastIndexOf(true);
    let totalMachines = 0;
    MACHINES.forEach((m, i) => {
      const r = this.machineRows.get(m.id)!;
      const n = s.machines[m.id];
      totalMachines += n;
      const visible = i <= lastOwned + 1 || m.baseCost <= seen * 2;
      const mystery = !visible && i === Math.max(lastOwned + 2, 1);
      r.el.hidden = !visible && !mystery;
      r.el.classList.toggle("mystery", mystery);
      if (r.el.hidden) return;
      if (mystery) {
        r.name.textContent = "???";
        r.desc.textContent = "Keep squeezing to discover";
        r.cost.textContent = "";
        r.el.disabled = true;
        r.progress!.parentElement!.hidden = true;
        return;
      }
      const count = this.buyAmount === "max" ? Math.max(1, machineMaxAffordable(s, m.id)) : this.buyAmount;
      const cost = machineCost(s, m.id, count);
      const next = nextMilestone(n);
      r.name.innerHTML = `${m.name}<small>×${n}</small>`;
      const each = machineRate(s, m.id) / Math.max(1, n) || m.baseRate;
      r.desc.textContent = `${fmt(each)} coin/s each${next ? ` · Double output at ${next} owned` : ""}`;
      r.progress!.parentElement!.hidden = !next || n === 0;
      if (next) {
        const prev = [0, 10, 25, 50, 100, 150, 200].filter((x) => x < next).pop() ?? 0;
        r.progress!.style.transform = `scaleX(${(n - prev) / (next - prev)})`;
      }
      r.cost.innerHTML = `${count > 1 ? `×${count} ` : ""}${coinImg}${fmt(cost)}`;
      r.el.disabled = s.coins < cost;
      if (!r.el.disabled) {
        const gain = perSecond({ ...s, machines: { ...s.machines, [m.id]: n + 1 } }, now) - perSecond(s, now);
        candidates.push({ el: r.el, value: gain / machineCost(s, m.id, 1) });
      }
    });
    this.els.buyAmount.hidden = totalMachines < 5 || $("list-machines").hidden;

    // HUD chips
    this.els.stars.textContent = fmt(s.stars);
    this.els.starsBtn.setAttribute("aria-label", `${fmt(s.stars)} Squish Gems: +${fmt(s.stars * TUNING.starBonus * 100)}% income`);
    this.els.love.textContent = fmt(s.mastery[s.equipped]);
    this.els.loveBtn.setAttribute("aria-label", `Mastery: ${fmt(s.mastery[s.equipped])} squeezes with this squishy`);
    const until = Math.max(s.boostUntil, s.overdriveUntil);
    this.els.boostLabel.textContent = now < until ? fmtTime((until - now) / 1000) : "Boosts";
    this.els.boostBtn.classList.toggle("on", now < until);
    const questsOpen = challengesOpen(s);
    this.els.goalsBtn.classList.toggle("locked", !questsOpen);
    this.revealHud(s);
    this.guide(s, totalMachines);
    this.els.collectionDot.hidden = !SQUISHIES.some((sq) => !s.owned.includes(sq.id) && canUnlock(s, sq) && s.coins >= sq.cost);
    // Dot until the first challenge is played, or while a daily objective reward is fresh.
    this.els.goalsDot.hidden = (s.stats.challenges ?? 0) > 0 || !challengesOpen(s);

    const best = candidates.sort((a, b) => b.value - a.value)[0]?.el ?? null;
    for (const el of document.querySelectorAll<HTMLElement>(".item")) {
      const tag = el.querySelector(".best");
      if (el === best && !tag) el.insertAdjacentHTML("beforeend", '<span class="best">Best value</span>');
      else if (el !== best && tag) tag.remove();
    }
    this.renderStrip();
    this.renderExpand();
    this.renderGoal();
    this.renderSpin();
  }

  /** Buttons appear as their systems become useful, so a new player starts with the toy, the shop and one goal. */
  private revealed = new Map<string, boolean>();
  private revealHud(s: GameState): void {
    const later = s.expansions > 0;
    const quests = later || s.totalSqueezes >= 120 || s.owned.length >= 3 || (s.stats.challenges ?? 0) > 0;
    const rules: [id: string, on: boolean, news: string][] = [
      ["collectionBtn", later || s.owned.length >= 2, "New: the Squishy Shop! Collect every squishy"],
      ["loveBtn", later || s.owned.length >= 2, ""],
      ["goalsBtn", quests, "New: Quests! Challenges and daily goals"],
      ["dailyBtn", quests, ""],
      ["trophyBtn", quests, ""],
      ["autoBtn", later || s.totalSqueezes >= 250 || s.owned.length >= 3, "New: Auto squeeze! It squeezes for you"],
      ["hubBtn", later || s.owned.length >= 3 || (s.stats.challenges ?? 0) > 0, "New: Events! ASMR room and more"],
      ["petsBtn", later || s.owned.length >= 3 || Object.values(s.pets).some((v) => v > 0) || s.eggShards > 0, "New: Pets! Hatch a helper"],
      ["spinBtn", later || s.spins > 0 || s.spinsDone > 0, ""], // the first-perfect toast already points at it
      ["boostBtn", later || (this.app.adsReady && s.lifetimeEarned >= 3000), ""],
      ["starsBtn", later || s.stars > 0 || !this.els.expandTab.hidden, ""],
    ];
    const first = this.revealed.size === 0;
    for (const [id, on, news] of rules) {
      const el = $(id);
      el.classList.toggle("later", !on);
      if (on && this.revealed.get(id) === false) {
        el.classList.add("revealed");
        el.addEventListener("animationend", () => el.classList.remove("revealed"), { once: true });
        if (news) this.toast(news);
      }
      if (first || on) this.revealed.set(id, on);
    }
  }

  /** First session: point at the first upgrade, then at the first machine (the start of passive income). */
  private machineTip = false;
  private guide(s: GameState, totalMachines: number): void {
    const boughtAny = Object.values(s.upgrades).some((v) => v > 0);
    const up = this.upgradeRows.get(UPGRADES[0].id)!.el;
    up.classList.toggle("nudge", !boughtAny && s.expansions === 0 && !up.disabled);
    const m0 = MACHINES[0];
    const machineReady = boughtAny && totalMachines === 0 && s.expansions === 0 && s.coins >= machineCost(s, m0.id, 1);
    const tab = $("tab-machines");
    tab.classList.toggle("nudge", machineReady && tab.getAttribute("aria-selected") !== "true");
    this.machineRows.get(m0.id)!.el.classList.toggle("nudge", machineReady);
    if (machineReady && !this.machineTip) {
      this.machineTip = true;
      this.toast("Machines earn coins every second. Open the Machines tab!");
    }
  }

  private renderStrip(): void {
    const s = this.app.state;
    const key = MACHINES.map((m) => s.machines[m.id]).join(",");
    if (key === this.stripKey) return;
    this.stripKey = key;
    this.els.strip.replaceChildren(...MACHINES.filter((m) => s.machines[m.id] > 0).map((m) => {
      const d = document.createElement("div");
      d.className = "m";
      d.innerHTML = `<img src="assets/machine_${m.id}.webp" alt="" width="44" height="44"><b>${s.machines[m.id]}</b>`;
      return d;
    }));
  }

  private expandView: "unlocks" | "upgrades" | "specs" = "unlocks";
  private renderExpand(): void {
    const s = this.app.state;
    const gain = starsFromRun(s.runEarned);
    this.els.expandTab.hidden = !(s.expansions > 0 || s.runEarned >= TUNING.prestigeUnit * 0.2);
    const key = `${gain}|${s.stars}|${s.starsSpent}|${JSON.stringify(s.spec)}|${JSON.stringify(s.starUps)}|${s.expansions}|${Math.floor(Math.log10(s.runEarned + 1) * 10)}`;
    if (key === this.expandKey || this.els.expand.hidden) return;
    this.expandKey = key;
    const ch = chapterOf(s);
    const nextCh = CHAPTERS[Math.min(4, ch + 1)];
    const nextAt = (gain + 1) ** 2 * TUNING.prestigeUnit;
    const pct = Math.min(1, s.runEarned / nextAt);
    const points = starPoints(s);
    const specRows = SPECS.map((sp) => {
      const lvl = s.spec[sp.id];
      const locked = ch < sp.chapter;
      const cost = specCost(lvl);
      return `<div class="spec${locked ? " locked" : ""}">
        <div><b>${sp.name}</b> <small>${sp.branch} · Lv ${lvl}/${SPEC_MAX}</small><span>${locked ? `Unlocks in ${CHAPTERS[sp.chapter].name}` : sp.per}</span></div>
        <button type="button" class="btn small" data-spec="${sp.id}" ${locked || lvl >= SPEC_MAX || points < cost ? "disabled" : ""}>${lvl >= SPEC_MAX ? "MAX" : `<img class="gem-i" src="assets/ui_gem.webp" alt="" width="20" height="20" /> ${cost}`}</button>
      </div>`;
    }).join("");
    // Expansion track: what each expansion opens, the next one highlighted.
    const track = EXPANSION_UNLOCKS.map((u) => {
      const got = s.expansions >= u.at;
      const next = !got && EXPANSION_UNLOCKS.find((x) => x.at > s.expansions) === u;
      return `<li class="${got ? "done" : next ? "next" : ""}"><span>${got ? "✓" : u.at}</span><div><b>${u.name}</b><small>${u.ready ? u.text : "Coming soon"}</small></div></li>`;
    }).join("");
    // Free head start for the next run, once it applies.
    const headStart = rebuildMachines(s.expansions + 1);
    const headText = s.expansions + 1 >= REBUILD_FROM
      ? `<p class="sub">Next run starts with free machines making <b>${fmt(baseProduction(headStart))}/s</b> before bonuses.</p>` : "";
    const upRows = STAR_UPS.map((u) => {
      const lvl = s.starUps[u.id];
      const open = starUpOpen(s, u.id);
      const cost = u.cost(lvl);
      return `<div class="spec${open ? "" : " locked"}">
        <div><b>${u.name}</b> <small>Permanent · Lv ${lvl}/${u.max}</small><span>${open ? u.per : `Unlocks at expansion ${u.expansions}`}</span></div>
        <button type="button" class="btn small" data-starup="${u.id}" ${!open || lvl >= u.max || points < cost ? "disabled" : ""}>${lvl >= u.max ? "MAX" : `<img class="gem-i" src="assets/ui_gem.webp" alt="" width="20" height="20" /> ${cost}`}</button>
      </div>`;
    }).join("");
    // One section at a time (a segmented control) so a phone never scrolls 1,600 px of rows.
    const views: [id: typeof this.expandView, label: string][] = [["unlocks", "Unlocks"]];
    if (s.stars > 0) views.push(["upgrades", "Upgrades"], ["specs", "Specs"]);
    if (!views.some(([id]) => id === this.expandView)) this.expandView = "unlocks";
    const body = this.expandView === "upgrades"
      ? `<p class="exp-wallet"><img class="gem-i" src="assets/ui_gem.webp" alt="" width="20" height="20" /> <b>${points}</b> to spend · kept forever</p>${upRows}`
      : this.expandView === "specs"
        ? `<p class="exp-wallet"><img class="gem-i" src="assets/ui_gem.webp" alt="" width="20" height="20" /> <b>${points}</b> to spend · free to refund</p>${specRows}
          <button type="button" class="btn alt small" id="respecBtn" ${Object.values(s.spec).every((v) => v === 0) ? "disabled" : ""}>Refund specialization gems</button>`
        : `<div class="chapter-card"><small>Chapter ${ch + 1} of ${CHAPTERS.length}</small><b>${CHAPTERS[ch].name}</b>
            ${ch < 4 ? `<span>Next: <b>${nextCh.name}</b> · ${nextCh.unlocks.join(" · ")}</span>` : "<span>You've reached the final chapter. Keep expanding for more gems.</span>"}</div>
          <ol class="exp-track">${track}</ol>`;
    this.els.expand.innerHTML = `
      <div class="exp-hero">
        <img class="exp-gem" src="assets/ui_gem.webp" alt="" width="56" height="56" />
        <div class="exp-gain"><b>+${fmt(gain)} ${gain === 1 ? "gem" : "gems"}</b><small>${gain < 1 ? "Keep earning to expand" : "if you expand now"}</small></div>
        <button type="button" class="btn" id="expandBtn" ${gain < 1 ? "disabled" : ""}>Expand</button>
        <div class="meter"><i style="transform:scaleX(${pct})"></i></div>
        <small class="exp-next">Next gem at <b>${fmt(nextAt)}</b> coins earned this run</small>
      </div>
      <div class="exp-keep"><span class="keep"><b>Keep</b> squishies, pets, mastery, gems, lab</span><span class="reset"><b>Reset</b> coins, upgrades, machines</span></div>
      ${headText}
      <div class="seg" role="tablist" aria-label="Expansion sections">${views.map(([id, label]) => `<button type="button" role="tab" aria-selected="${id === this.expandView}" data-view="${id}">${label}</button>`).join("")}</div>
      <div class="exp-body">${body}</div>`;
    this.els.expand.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.addEventListener("click", () => {
      this.expandView = b.dataset.view as typeof this.expandView;
      this.expandKey = "";
      this.renderExpand();
    }));
    this.els.expand.querySelector("#expandBtn")!.addEventListener("click", () => this.app.prestige());
    this.els.expand.querySelectorAll<HTMLButtonElement>("[data-starup]").forEach((b) => b.addEventListener("click", () => this.app.buyStarUp(b.dataset.starup as StarUpId)));
    this.els.expand.querySelectorAll<HTMLButtonElement>("[data-spec]").forEach((b) => b.addEventListener("click", () => this.app.buySpec(b.dataset.spec as SpecId)));
    this.els.expand.querySelector("#respecBtn")?.addEventListener("click", () => this.app.resetSpecs());
  }
}

/** Roving-tabindex tablist with arrow keys (game-ui-ux: keyboard/gamepad navigable). */
export function bindTablist(tabs: HTMLButtonElement[], onSelect: () => void): (tab: HTMLButtonElement) => void {
  const select = (tab: HTMLButtonElement) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")!)!.hidden = !on;
    }
    onSelect();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => select(t));
    t.addEventListener("keydown", (e) => {
      const visible = tabs.filter((x) => !x.hidden);
      const at = visible.indexOf(t);
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        const next = visible[(at + (e.key === "ArrowRight" ? 1 : visible.length - 1)) % visible.length];
        next.focus();
        select(next);
      }
    });
    t.tabIndex = i === 0 ? 0 : -1;
  });
  return select;
}
