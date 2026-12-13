// Secondary screens: Goals (challenges, daily, achievements), Squishy Lab, challenge results,
// the guaranteed rewarded-reward choice, and the ASMR mode toolbar.
import { SQUISHIES, SQUISHY_BY_ID, type SquishyId } from "./data.ts";
import { chapterOf } from "./economy.ts";
import { fmt } from "./format.ts";
import { levelSpec } from "./levels.ts";
import {
  CHALLENGES, CHAPTERS, EXPEDITION, WORLDS, LAB_BY_ID, LAB_MODS, MEDALS, RECIPES, SIGNATURE_CHALLENGE,
  type ChallengeId, type LabModId,
} from "./meta.ts";
import type { ChallengeResult } from "./modes.ts";
import {
  achievementProgress, labMaxActive, openBackdrops, masteryBook, nextBookReward, bestMedal, bestScore, challengesOpen, dailyText, expeditionsOpen, signatureSpec, topLevel, unlockHint,
  weeklyGoal,
} from "./progress.ts";
import type { GameState } from "./state.ts";
import { bindTablist, whenClear } from "./ui.ts";

export interface ScreensApp {
  state: GameState;

  startChallenge(id: ChallengeId, level: number): void;
  startSignature(id: SquishyId): void;
  startExpedition(): void;
  buyLab(id: LabModId): void;
  toggleLab(id: LabModId): void;
  savePreset(i: number): void;
  loadPreset(i: number): void;
  asmrChanged(): void;
  asmrSwitch(dir: 1 | -1): void;
  exitAsmr(): void;
  featuredLabel(id: ChallengeId): string;
  openAsmr(): void;
  toast(text: string): void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const stars = (n: number) => `<span class="medal-stars" aria-label="${n ? MEDALS[n - 1] : "No"} medal">${[1, 2, 3].map((i) => `<i class="${i <= n ? "on" : ""}">★</i>`).join("")}</span>`;

export class Screens {
  private selectGoals!: (tab: HTMLButtonElement) => void;
  private selectedLevel = new Map<ChallengeId, number>();

  constructor(private app: ScreensApp) {
    const select = bindTablist([...document.querySelectorAll<HTMLButtonElement>("#goalsDlg [role=tab]")], () => this.renderGoals());
    this.selectGoals = select;
    const open = (id: string, tab: string) => $(id).addEventListener("click", () => {
      const s = this.app.state;
      if (challengesOpen(s)) this.openGoals(tab);
      else this.app.toast(`Opens after 120 squeezes (${s.totalSqueezes}/120)`);
    });
    open("goalsBtn", "challenges");
    open("dailyBtn", "daily");
    open("trophyBtn", "ach");
    $("hubBtn").addEventListener("click", () => this.openHub());
    this.bindAsmr();
  }

  // ---------- Goals ----------

  openGoals(tab = "challenges"): void {
    this.selectGoals($<HTMLButtonElement>(`gtab-${tab}`)); // also renders
    $<HTMLDialogElement>("goalsDlg").showModal();
  }

  renderGoals(): void {
    const s = this.app.state;
    // Challenges
    const cp = $("gpanel-challenges");
    if (!cp.hidden) {
      const cards = CHALLENGES.map((c) => {
        const top = topLevel(s, c.id);
        const lvl = Math.min(this.selectedLevel.get(c.id) ?? top, top);
        const spec = levelSpec(c.id, lvl);
        const best = bestScore(s, c.id, lvl);
        const medal = bestMedal(s, c.id, lvl);
        const targets = spec.medals;
        const card = document.createElement("div");
        card.className = "challenge";
        card.innerHTML = `
          <div class="ch-head"><b>${c.name}</b>${stars(medal)}</div>
          <p>${c.blurb}</p>
          <p class="sub">${spec.secs}s · ${this.app.featuredLabel(c.id)}</p>
          <div class="stepper">
            <button type="button" class="lvl step" data-d="-1" aria-label="Previous level" ${lvl <= 1 ? "disabled" : ""}>‹</button>
            <span class="lvl-now" aria-live="polite"><b>Level ${lvl}</b><small>${top} open</small></span>
            <button type="button" class="lvl step" data-d="1" aria-label="Next level" ${lvl >= top ? "disabled" : ""}>›</button>
          </div>
          <p class="mods">${spec.modText.length ? spec.modText.join(" · ") : "Classic rules"}</p>
          <p class="sub">Best: <b>${best ? fmt(best) : "—"}</b> · Bronze ${fmt(targets[0])} · Silver ${fmt(targets[1])} · Gold ${fmt(targets[2])}</p>
          ${lvl === top ? `<p class="sub next-hint">Next level: ${unlockHint(s, c.id, top + 1)}</p>` : ""}`;
        card.querySelectorAll<HTMLButtonElement>(".step").forEach((b) => b.addEventListener("click", () => {
          this.selectedLevel.set(c.id, Math.max(1, Math.min(top, lvl + Number(b.dataset.d))));
          this.renderGoals();
          cp.querySelector<HTMLButtonElement>(`[data-ch="${c.id}"] .step[data-d="${b.dataset.d}"]:not(:disabled)`)?.focus();
        }));
        card.dataset.ch = c.id;
        const play = document.createElement("button");
        play.type = "button";
        play.className = "btn";
        play.textContent = `Play level ${lvl}`;
        play.addEventListener("click", () => { $<HTMLDialogElement>("goalsDlg").close(); this.app.startChallenge(c.id, lvl); });
        card.append(play);
        return card;
      });
      // Signature challenges: one short run per owned squishy, built from its signature move.
      const sigTitle = document.createElement("h3");
      sigTitle.className = "section-title";
      sigTitle.textContent = `Signature challenges · ${s.sigDone.length}/${s.owned.length}`;
      const sigList = document.createElement("div");
      sigList.className = "sig-list";
      sigList.append(...SQUISHIES.filter((q) => s.owned.includes(q.id)).map((q) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "choice sig";
        const done = s.sigDone.includes(q.id);
        b.innerHTML = `<b>${SIGNATURE_CHALLENGE[q.id].name}</b><span>${q.name} · ${signatureSpec(q.id).secs}s${done ? "" : " · Reward: Pastel look"}</span><em>${done ? "✓ Replay" : "Play"}</em>`;
        b.addEventListener("click", () => { $<HTMLDialogElement>("goalsDlg").close(); this.app.startSignature(q.id); });
        return b;
      }));
      cp.replaceChildren(...cards, sigTitle, sigList);
    }
    // Daily
    const dp = $("gpanel-daily");
    if (!dp.hidden) {
      const items = s.daily.items.map((it) => `
        <li class="${it.done ? "done" : ""}"><span>${it.done ? "✓ " : ""}${dailyText(it.kind, it.target)}</span>
        <small>${it.prog}/${it.target} · Reward: 1 free spin + 5 min of coins</small><i style="--p:${it.prog / it.target}"></i></li>`).join("");
      dp.innerHTML = `
        <p class="sub">New objectives every day. Missing a day never costs you anything.</p>
        <ul class="daily">${items}</ul>
        <h3 class="section-title">This week</h3>
        <ul class="daily"><li class="${s.weekly.claimed ? "done" : ""}"><span>${s.weekly.claimed ? "✓ " : ""}${weeklyGoal(s).text}</span>
          <small>${s.weekly.prog}/${weeklyGoal(s).target} · Reward: Rare+ pet egg + 1 spin</small><i style="--p:${s.weekly.prog / weeklyGoal(s).target}"></i></li></ul>`;
    }
    // Achievements
    const ap = $("gpanel-ach");
    if (!ap.hidden) {
      const list = achievementProgress(s);
      ap.innerHTML = `<p class="sub">${list.filter((a) => a.done).length}/${list.length} complete · each gives 10 golden squeezes</p>
        <ul class="daily ach">${list.map((a) => `<li class="${a.done ? "done" : ""}"><span>${a.done ? "✓ " : ""}${a.name}</span>
        <small>${fmt(a.value)}/${fmt(a.target)}</small><i style="--p:${a.value / a.target}"></i></li>`).join("")}</ul>`;
    }
    // Squish Mastery Book: one completion view of everything collectable.
    const bp = $("gpanel-book");
    if (!bp.hidden) {
      const book = masteryBook(s);
      const next = nextBookReward(s);
      bp.innerHTML = `
        <div class="book-head"><b>${book.pct}%</b><span>Squish Mastery Book</span></div>
        ${next ? `<p class="book-next">${next.text}</p>` : `<p class="book-next">Everything in the book is complete!</p>`}
        <ul class="daily book">${book.sections.map((x) => {
          const done = x.done >= x.total;
          return `<li class="${done ? "done" : ""}"><span>${done ? "✓ " : ""}${x.name} <b>${Math.min(x.done, x.total)}/${x.total}</b></span>
            <small>${x.detail}</small><i style="--p:${Math.min(1, x.done / x.total)}"></i></li>`;
        }).join("")}</ul>`;
    }
  }

  // ---------- Play hub: direct access to the toy-focused modes (playtest F4) ----------

  openHub(): void {
    const s = this.app.state;
    const dlg = $<HTMLDialogElement>("hubDlg");
    const labOpen = chapterOf(s) > 0 || s.labOwned.length > 0;
    const items = [
      { icon: "medal", label: "Squish Challenges", detail: challengesOpen(s) ? "30–60 s skill runs with medals and personal bests" : `Unlocks after 120 squeezes (${s.totalSqueezes}/120)`, enabled: challengesOpen(s), go: () => this.openGoals() },
      { icon: "headphones", label: "ASMR room", detail: "Just you and your squishy: no coins, custom backdrop and softness", enabled: true, go: () => this.app.openAsmr() },
      { icon: "flask", label: "Squishy Lab", detail: labOpen ? "Mix up to 3 feel mods on any squishy and discover recipes" : "Opens in the Squishy Shop. Win a Lab mod on the wheel or with a first medal to try it early", enabled: labOpen, go: () => this.openLab() },
      {
        icon: "map", label: s.exp.run ? "Resume expedition" : "Squish Expedition",
        detail: expeditionsOpen(s)
          ? `${EXPEDITION.stages} seeded stages with perks · ${s.exp.done} done · best ${fmt(s.exp.best)} pts`
          : `Unlocks after ${EXPEDITION.expansions} factory expansions (${s.expansions}/${EXPEDITION.expansions})`,
        enabled: expeditionsOpen(s), go: () => this.app.startExpedition(),
      },
    ];
    $("hubList").replaceChildren(...items.map((it) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "choice";
      b.disabled = !it.enabled;
      b.innerHTML = `<img src="assets/ui_${it.enabled ? it.icon : "lock"}.webp" alt="" width="48" height="48"><b>${it.label}</b><span>${it.detail}</span><em>${it.enabled ? "Go" : "Locked"}</em>`;
      b.addEventListener("click", () => { dlg.close(); it.go(); });
      return b;
    }));
    dlg.showModal();
  }

  // ---------- Lab ----------

  openLab(): void {
    this.renderLab();
    $<HTMLDialogElement>("labDlg").showModal();
  }

  renderLab(): void {
    const s = this.app.state;
    const ch = chapterOf(s);
    $("labGrid").replaceChildren(...LAB_MODS.map((m) => {
      const owned = s.labOwned.includes(m.id);
      const active = s.labActive.includes(m.id);
      const locked = ch < m.chapter;
      const playLocked = !owned && !!m.unlock;
      const card = document.createElement("div");
      card.className = `lab${active ? " active" : ""}${locked || playLocked ? " locked" : ""}`;
      card.innerHTML = `<b>${m.name}</b><span>${m.effect}</span>`;
      const b = document.createElement("button");
      b.type = "button";
      if (playLocked) {
        b.className = "btn small alt";
        b.textContent = m.unlockText ?? "Locked";
        b.disabled = true;
      } else if (locked) {
        b.className = "btn small alt";
        b.textContent = CHAPTERS[m.chapter].name;
        b.disabled = true;
      } else if (!owned) {
        b.className = "btn small";
        b.innerHTML = `<img src="assets/coin.webp" alt="" width="16" height="16"> ${fmt(m.cost)}`;
        b.disabled = s.coins < m.cost;
        b.addEventListener("click", () => { this.app.buyLab(m.id); this.renderLab(); });
      } else {
        b.className = `btn small ${active ? "" : "alt"}`;
        b.setAttribute("aria-pressed", String(active));
        b.textContent = active ? "On" : "Off";
        b.addEventListener("click", () => { this.app.toggleLab(m.id); this.renderLab(); });
      }
      card.append(b);
      return card;
    }));
    $("labPresets").replaceChildren(...[0, 1, 2].map((i) => {
      const mix = s.labPresets[i];
      const wrap = document.createElement("div");
      wrap.className = "preset";
      wrap.innerHTML = `<b>Mix ${i + 1}</b><span>${mix.length ? mix.map((id) => LAB_MODS.find((m) => m.id === id)!.name).join(" + ") : "Empty"}</span>`;
      const save = document.createElement("button");
      save.type = "button";
      save.className = "btn small alt";
      save.textContent = "Save current";
      save.disabled = s.labActive.length === 0;
      save.addEventListener("click", () => { this.app.savePreset(i); this.renderLab(); });
      const load = document.createElement("button");
      load.type = "button";
      load.className = "btn small";
      load.textContent = "Use";
      load.disabled = mix.length === 0;
      load.addEventListener("click", () => { this.app.loadPreset(i); this.renderLab(); });
      wrap.append(save, load);
      return wrap;
    }));
    // Recipes: found ones by name; unfound ones hint at one ingredient you already own.
    $("labRecipes").replaceChildren(...RECIPES.map((r) => {
      const found = s.recipesFound.includes(r.id);
      const li = document.createElement("li");
      li.className = found ? "done" : "";
      const hint = r.mods.find((m) => s.labOwned.includes(m));
      li.innerHTML = found
        ? `<span>✓ ${r.name}</span><small>${r.mods.map((m) => LAB_BY_ID[m].name).join(" + ")}</small>`
        : `<span>??? </span><small>${hint ? `Uses ${LAB_BY_ID[hint].name} and two more` : "Unlock more mods to get a hint"}</small>`;
      return li;
    }));
    $("labRecipeCount").textContent = `Recipes · ${s.recipesFound.length}/${RECIPES.length}`;
    $("labTitle").textContent = `Squishy Lab · ${s.labActive.length}/${labMaxActive(s)} active`;
  }

  // ---------- results ----------

  /** Shows the results screen. Resolves with the player's choice once they leave it. */
  results(r: ChallengeResult, onAd: (() => Promise<boolean>) | null, rewardText?: string): Promise<"again" | "back" | "next"> {
    const dlg = $<HTMLDialogElement>("resultDlg");
    $("resultName").textContent = r.title;
    $("resultMedal").innerHTML = stars(r.medal);
    $("resultMedal").dataset.medal = String(r.medal);
    $("resultTitle").textContent = r.medal ? `${MEDALS[r.medal - 1]} medal!` : "Nice try!";
    $("resultScore").textContent = fmt(r.score);
    $("resultDetail").textContent = `${r.newBest ? "New personal best! · " : `Best ${fmt(r.best)} · `}${r.detail}`;
    // Next medal and the gap: "I can beat that" rather than "collect and leave".
    const targets = r.targets;
    const next = $("resultNext");
    if (r.medal < 3) {
      const gap = targets[r.medal] - r.score;
      const pct = Math.max(1, Math.round((gap / targets[r.medal]) * 100));
      // Near-medal nudge: "I can beat that" rather than "collect and leave".
      next.textContent = pct <= 15
        ? `You were ${pct}% from ${MEDALS[r.medal]}! ${fmt(gap)} more points`
        : `${fmt(gap)} more for ${MEDALS[r.medal]} (${fmt(targets[r.medal])})`;
    } else if (r.kind === "level") {
      // Point at what's new next door instead of repeating "Gold".
      const cur = levelSpec(r.id, r.level).modText;
      const fresh = levelSpec(r.id, r.level + 1).modText.find((t) => !cur.includes(t));
      next.textContent = `Level ${r.level + 1} is open${fresh ? `: ${fresh.charAt(0).toLowerCase()}${fresh.slice(1)}` : ""}`;
    } else {
      next.textContent = "";
    }
    const reward = $("resultReward");
    reward.textContent = rewardText ?? `Reward +${fmt(r.reward)} coins${r.extras?.length ? ` · Bonus: ${r.extras.join(", ")}` : ""}`;
    const ad = $<HTMLButtonElement>("resultAd");
    ad.hidden = !onAd;
    ad.disabled = false;
    ad.onclick = async () => {
      if (!onAd) return;
      ad.disabled = true;
      if (await onAd()) {
        reward.textContent = `Reward +${fmt(r.reward * 2)} coins (doubled!)`;
        ad.hidden = true;
      } else ad.disabled = false;
    };
    const again = $<HTMLButtonElement>("resultAgain");
    const back = $<HTMLButtonElement>("resultBack");
    const level = $<HTMLButtonElement>("resultLevel");
    const gold = r.medal >= 3;
    // Expedition stages have no retry: the run moves on.
    again.hidden = r.kind === "expedition";
    // After a Gold there's nothing left to chase here: the next level (or the toy) becomes the primary
    // action and Retry steps back.
    level.hidden = !(gold && r.kind === "level");
    level.textContent = `Play level ${r.level + 1}`;
    again.className = gold ? "btn alt" : "btn";
    back.className = gold && r.kind === "signature" ? "btn" : "btn alt";
    back.textContent = r.kind === "expedition" ? "Continue" : r.kind === "signature" && gold ? "Back to squishy" : "Return to squishy";
    // Primary button first.
    if (gold && r.kind === "signature") back.parentElement!.prepend(back);
    else back.parentElement!.append(back);
    return new Promise((resolve) => void whenClear().then(() => {
      let choice: "again" | "back" | "next" = "back";
      again.onclick = () => { choice = "again"; dlg.close(); };
      back.onclick = () => { choice = "back"; dlg.close(); };
      level.onclick = () => { choice = "next"; dlg.close(); };
      dlg.addEventListener("close", () => resolve(choice), { once: true });
      dlg.showModal();
      // Enter / Space = the primary action.
      (!level.hidden ? level : gold && r.kind === "signature" ? back : again.hidden ? back : again).focus();
    }));
  }

  // ---------- pick one of several options ----------

  choose(
    options: { id: string; label: string; detail: string; icon?: string }[],
    opts: { title: string; sub: string; cta: string },
  ): Promise<string | null> {
    const dlg = $<HTMLDialogElement>("choiceDlg");
    $("choiceTitle").textContent = opts.title;
    $("choiceSub").textContent = opts.sub;
    return new Promise((resolve) => {
      let pick: string | null = null;
      $("choiceList").replaceChildren(...options.map((o) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "choice";
        b.innerHTML = `${o.icon ? `<img src="assets/${o.icon}.webp" alt="">` : ""}<b>${o.label}</b><span>${o.detail}</span><em>${opts.cta}</em>`;
        b.addEventListener("click", () => { pick = o.id; dlg.close(); });
        return b;
      }));
      dlg.addEventListener("close", () => resolve(pick), { once: true });
      dlg.showModal();
    });
  }

  // ---------- ASMR toolbar ----------

  private bindAsmr(): void {
    const s = this.app.state.settings;
    const soft = $<HTMLInputElement>("asmrSoft");
    const parts = $("asmrParticles"), music = $("asmrMusic");
    const sync = () => {
      soft.value = String(2 - s.softness); // slider reads "softer" to the right
      parts.setAttribute("aria-pressed", String(s.asmrParticles));
      music.setAttribute("aria-pressed", String(s.asmrMusic));
      const world = WORLDS.find((w) => w.backdrop === s.bg);
      $("asmrBg").textContent = world ? `${world.name} backdrop` : s.bg === 0 ? "Its own world" : `Plain ${s.bg}`;
      $("asmrSurface").textContent = `Surface ${s.surface + 1}`;
      $("asmrLight").textContent = ["Daylight", "Warm", "Night"][s.light];
    };
    sync();
    soft.addEventListener("input", () => { s.softness = 2 - Number(soft.value); this.app.asmrChanged(); });
    $("asmrBg").addEventListener("click", () => {
      // Cycle through the base backdrops plus each completed world's.
      const open = openBackdrops(this.app.state);
      s.bg = open[(open.indexOf(s.bg) + 1) % open.length];
      sync();
      this.app.asmrChanged();
    });
    $("asmrSurface").addEventListener("click", () => { s.surface = (s.surface + 1) % 3; sync(); this.app.asmrChanged(); });
    $("asmrLight").addEventListener("click", () => { s.light = (s.light + 1) % 3; sync(); this.app.asmrChanged(); });
    parts.addEventListener("click", () => { s.asmrParticles = !s.asmrParticles; sync(); this.app.asmrChanged(); });
    music.addEventListener("click", () => { s.asmrMusic = !s.asmrMusic; sync(); this.app.asmrChanged(); });
    $("asmrPrev").addEventListener("click", () => this.app.asmrSwitch(-1));
    $("asmrNext").addEventListener("click", () => this.app.asmrSwitch(1));
    $("exitInspect").addEventListener("click", () => this.app.exitAsmr());
  }
}

export const squishyName = (id: keyof typeof SQUISHY_BY_ID) => SQUISHY_BY_ID[id].name;
