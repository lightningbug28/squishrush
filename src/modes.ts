// Squish Challenges (30–60 s skill runs with medals) and short optional events (10–20 s).
// Both listen to the game's gesture events and use its stage targets; neither touches the economy directly
// except through the reward callbacks.
import type { AudioEngine } from "./audio.ts";
import { SQUISHY_BY_ID, type SquishyId } from "./data.ts";
import { bonusCoins, challengeReward, live, perSecond, resetLiveTuning } from "./economy.ts";
import { fmt } from "./format.ts";
import type { Game, GestureEvent, Target } from "./game.ts";
import { levelSpec, score, sprintSequence, type LevelSpec, type SprintGesture } from "./levels.ts";
import { CHALLENGE_BY_ID, EVENTS, EVENT_GAP, type ChallengeId, type EventId, type PerkId } from "./meta.ts";
import { addStat, bestScore } from "./progress.ts";
import type { GameState } from "./state.ts";

export type RunKind = "level" | "signature" | "expedition";

export interface ChallengeResult {
  id: ChallengeId;
  kind: RunKind;
  level: number;
  title: string;
  score: number;
  medal: number;
  targets: [number, number, number];
  best: number;
  newBest: boolean;
  /** Beat an existing (non-zero) personal best. */
  beatBest: boolean;
  detail: string;
  reward: number;
  /** Squishy played (signature runs). */
  squishy: SquishyId;
  /** One-time collection rewards for first medals. */
  extras?: string[];
}

export interface RunOptions {
  /** Skips most of the countdown (instant retry). */
  quick?: boolean;
  kind?: RunKind;
  /** Replaces the level's spec (signature challenges, expedition stages). */
  spec?: LevelSpec;
  /** Squishy to play with instead of the challenge's featured one. */
  squishy?: SquishyId;
  perks?: PerkId[];
  title?: string;
}

export interface ModeHooks {
  challengeDone(r: ChallengeResult): void;
  /** `reward` is still to be paid; `worth` is what the event earned in total, including boosted income already paid. */
  eventDone(id: EventId, reward: number, worth: number): void;
  /** True while a dialog or ad is up (events must not start then). */
  busy(): boolean;
}

interface Run {
  id: ChallengeId;
  kind: RunKind;
  level: number;
  title: string;
  spec: LevelSpec;
  perks: Set<PerkId>;
  secs: number;
  t: number; // seconds remaining
  countdown: number;
  score: number;
  streak: number;
  chain: number;
  lastPop: number;
  hits: number;
  lastKind: string;
  spawnIn: number;
  prevEquipped: SquishyId;
  squishy: SquishyId;
  ring: Target | null;
  /** Upcoming ring of a sequence (preview only). */
  nextRing: Target | null;
  ringA: number;
  ringDir: number;
  setI: number;
  setChain: number;
  /** Sprint: required gesture sequence and progress. */
  seq: SprintGesture[];
  seqI: number;
  sets: number;
  /** Untimed practice holds left before Perfect Rush starts (first run only). */
  practice: number;
  varietyUntil: number;
}

interface Ev {
  id: EventId;
  t: number;
  reward: number;
  /** Extra income from a multiplier event (already paid as it happened). */
  boosted: number;
  /** Lifetime coins when the event began. */
  from: number;
  done: Set<string>;
  hits: number;
  ring: Target | null;
  rings: number;
}

const GESTURE_NAME: Record<SprintGesture, string> = { tap: "Tap", stretch: "Stretch", perfect: "Perfect", hold: "Hold" };

export class Modes {
  run: Run | null = null;
  ev: Ev | null = null;
  private nextEventAt: number = EVENT_GAP.first;
  private clock = 0;
  private hud = {
    root: document.getElementById("modeHud")!,
    title: document.getElementById("modeTitle")!,
    sub: document.getElementById("modeSub")!,
    score: document.getElementById("modeScore")!,
    fill: document.getElementById("modeFill")!,
  };

  constructor(private game: Game, private state: GameState, private audio: AudioEngine, private hooks: ModeHooks) {}

  get active(): boolean {
    return this.run !== null || this.ev !== null;
  }

  // ---------- challenges ----------

  async startChallenge(id: ChallengeId, level: number, opts: RunOptions = {}): Promise<void> {
    if (this.run) return;
    if (this.ev) this.endEvent(false);
    const c = CHALLENGE_BY_ID[id];
    const spec = opts.spec ?? levelSpec(id, level);
    const p = spec.params;
    const perks = new Set(opts.perks ?? []);
    const prev = this.state.equipped;
    // Sprint uses your own squishy; the others feature a material (free trial if you don't own it).
    const featured = opts.squishy ?? (id === "sprint" ? prev : c.featured);
    // Level and perk tuning lives in `live` for the length of the run.
    resetLiveTuning();
    live.chargeMult = p.charge * (perks.has("superSoft") ? 0.85 : 1);
    live.windowMult = p.window * (perks.has("timekeeper") ? 1.4 : 1);
    live.recoveryMult = p.recovery;
    live.stretchMult = p.elastic * (perks.has("elasticMaster") ? 1.2 : 1);
    live.softMult = perks.has("superSoft") ? 1.3 : 1;
    if (featured !== this.game.squishy.id) await this.game.equip(featured, featured !== prev);
    else this.game.applyMaterial();
    this.game.suppressCoins = true;
    this.game.resetCombo();
    this.game.targets = [];
    document.body.classList.add("challenge");
    const secs = spec.secs + (perks.has("timekeeper") ? 5 : 0);
    const kind = opts.kind ?? "level";
    this.run = {
      id, kind, level, spec, perks, secs, t: secs, countdown: opts.quick ? 1.2 : 3.2, score: 0, streak: 0, chain: 0, lastPop: -9, hits: 0,
      lastKind: "", spawnIn: 0, prevEquipped: prev, squishy: featured, ring: null, nextRing: null, ringA: -Math.PI / 2, ringDir: 1,
      setI: 0, setChain: 0, seq: p.combo > 0 ? sprintSequence(p.combo, Math.random) : [], seqI: 0, sets: 0, varietyUntil: 0,
      title: opts.title ?? `${c.name} · Level ${level}`,
      // First Perfect Rush ever: three untimed practice holds before the clock starts (skippable).
      practice: id === "perfectRush" && kind === "level" && bestScore(this.state, "perfectRush", 1) === 0 && !opts.quick ? 3 : 0,
    };
    this.hud.root.hidden = false;
    this.hud.root.dataset.kind = "challenge";
    this.hud.title.textContent = this.run.title;
    this.hud.sub.textContent = spec.modText.length ? spec.modText.join(" · ") : c.how;
    this.hud.score.textContent = "0";
    this.hud.fill.style.transform = "scaleX(1)";
    const skip = document.getElementById("modeSkip")!;
    skip.hidden = this.run.practice === 0;
    skip.onclick = () => this.endPractice();
    if (this.run.practice > 0) {
      this.run.countdown = 0;
      this.hud.sub.textContent = "Practice: hold until it shakes, then let go. No timer yet.";
    }
    this.game.showEndpoint = id === "stretchMaster";
    this.audio.whoosh();
  }

  private endPractice(): void {
    const r = this.run;
    if (!r || r.practice === 0) return;
    r.practice = 0;
    r.countdown = 3.2;
    r.streak = 0;
    document.getElementById("modeSkip")!.hidden = true;
  }

  /** Abandon without a result (e.g. reset progress). */
  async abort(): Promise<void> {
    if (this.run) await this.finishChallenge(false);
    if (this.ev) this.endEvent(false);
  }

  private async finishChallenge(report = true): Promise<void> {
    const r = this.run;
    if (!r) return;
    this.run = null;
    this.game.targets = [];
    this.game.suppressCoins = false;
    this.game.showEndpoint = false;
    this.game.readyCue = null;
    document.getElementById("modeSkip")!.hidden = true;
    this.game.resetCombo();
    document.body.classList.remove("challenge");
    this.hud.root.hidden = true;
    resetLiveTuning();
    if (this.game.squishy.id !== r.prevEquipped || this.game.temporary) await this.game.equip(r.prevEquipped);
    else this.game.applyMaterial();
    if (!report) return;
    const total = Math.round(r.score);
    const targets = r.spec.medals;
    const medal = targets.filter((t) => total >= t).length;
    let prevBest = 0;
    if (r.kind === "level") {
      prevBest = bestScore(this.state, r.id, r.level);
      if (total > prevBest) this.state.ch[r.id][r.level - 1] = total;
      for (let i = 0; i < r.level; i++) this.state.ch[r.id][i] ??= 0; // no holes in the save
      addStat(this.state, `tries:${r.id}:${r.level}`);
    } else if (r.kind === "signature") {
      prevBest = this.state.stats[`sigBest:${r.squishy}`] ?? 0;
      if (total > prevBest) this.state.stats[`sigBest:${r.squishy}`] = total;
    }
    // Signature runs pay coins at the Bronze rate at most: their real prize is the Pastel look and a spin.
    const reward = r.kind === "expedition" ? 0 : challengeReward(this.state, r.kind === "signature" ? Math.min(1, medal) : medal, r.kind === "level" ? r.level : 1);
    const detail = r.id === "perfectRush" ? `${r.hits} perfect releases`
      : r.id === "bubbleBurst" ? `${r.hits} bubbles popped`
      : r.id === "perfectRise" ? `${r.hits} fully risen squeezes`
      : r.id === "stretchMaster" ? `${r.hits} targets hit${r.sets ? ` · ${r.sets} full sequences` : ""}`
      : `${r.hits} scoring moves${r.sets ? ` · ${r.sets} sequences` : ""}`;
    this.hooks.challengeDone({
      id: r.id, kind: r.kind, level: r.level, title: r.title, score: total, medal, targets, best: Math.max(total, prevBest),
      newBest: r.kind !== "expedition" && total > prevBest, beatBest: prevBest > 0 && total > prevBest, detail, reward, squishy: r.squishy,
    });
  }

  /** Score multiplier: level points and expedition perks. */
  private mult(r: Run): number {
    const elapsed = r.secs - r.t;
    return r.spec.params.points * (r.perks.has("goldenTouch") ? 1.2 : 1) * (r.perks.has("frenzyBurst") && elapsed < 8 ? 2 : 1);
  }

  private ringAt(angle: number, radius: number): Target {
    const b = this.game.bounds;
    const cy = (b.t + b.b) / 2 - 0.1;
    return { kind: "ring", x: Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius * 0.85, r: 40, life: 999, onToy: false, tappable: false };
  }

  /** Upper half, left to right. */
  private randomAngle = () => -Math.PI * (0.15 + Math.random() * 0.7);

  private ringAround(radius = 1.2): Target {
    return this.ringAt(this.randomAngle(), radius);
  }

  private spawnBubble(r: Run, at?: { x: number; y: number }, child = false): void {
    const p = r.spec.params;
    const pos = at ?? this.game.randomInside(0.14);
    const life = child ? 1 : p.life;
    const roll = child ? 1 : Math.random();
    const style = roll < p.golden ? "gold" : roll < p.golden + p.decoy ? "decoy" : undefined;
    const cap = r.perks.has("bubbleChain") ? 8 : 5;
    const window = r.perks.has("bubbleChain") ? 1.5 : 1;
    const t: Target = {
      kind: "bubble", x: pos.x, y: pos.y, r: child ? p.bubbleR * 0.7 : p.bubbleR, life, max: life, onToy: true, tappable: true, style,
      onHit: () => {
        if (this.run !== r || r.countdown > 0) return;
        if (style === "decoy") {
          r.chain = 0;
          r.score = Math.max(0, r.score - score.decoy(this.mult(r)));
          this.game.say("Decoy! Chain lost", "#ffe0e6", 0.8);
          this.audio.denied();
          return;
        }
        r.chain = this.clock - r.lastPop < window ? r.chain + 1 : 1;
        r.lastPop = this.clock;
        r.hits++;
        r.score += score.bubble(r.chain, style === "gold", this.mult(r), cap);
        if (style === "gold") this.game.say("Golden ×3!", "#ffe08a", 0.7);
        this.state.sq[this.game.squishy.id].pops += 1;
        this.state.stats.pops = (this.state.stats.pops ?? 0) + 1;
        this.hooks2.gesture?.({ kind: "pop", x: 0, y: 0, combo: 0 });
        if (!child && Math.random() < p.split) {
          for (const dx of [-0.18, 0.18]) this.spawnBubble(r, { x: t.x + dx, y: t.y - 0.08 }, true);
        }
      },
    };
    this.game.targets.push(t);
  }

  /** Optional external listeners (objectives) for pops inside modes. */
  hooks2: { gesture?: (ev: GestureEvent) => void } = {};

  private scoreChallenge(ev: GestureEvent): void {
    const r = this.run!;
    const p = r.spec.params;
    const pop = (text: string, color = "#ffe08a") => this.game.say(text, color, 0.9);
    if (r.practice > 0) {
      if (ev.kind === "perfect" || ev.kind === "missEarly" || ev.kind === "missLate" || ev.kind === "hold") {
        r.practice--;
        if (ev.kind === "perfect") pop(`Practice perfect! ${3 - r.practice}/3`, "#bdf0da");
        if (r.practice === 0) this.endPractice();
      }
      return;
    }
    if (r.countdown > 0) return;
    switch (r.id) {
      case "perfectRush":
        if (ev.kind === "perfect") {
          r.streak++; r.hits++;
          r.score += score.perfectRush(r.streak, this.mult(r));
          if (r.streak >= 3) pop(`Streak ×${(1 + 0.25 * (r.streak - 1)).toFixed(2)}`);
        } else if (ev.kind === "missEarly" || ev.kind === "missLate") r.streak = 0;
        // Unsteady shake: every hold charges at a slightly different speed.
        if (p.jitter > 0 && ["perfect", "missEarly", "missLate", "hold"].includes(ev.kind)) {
          live.chargeMult = p.charge * (r.perks.has("superSoft") ? 0.85 : 1) * (1 + p.jitter * (Math.random() * 2 - 1));
        }
        break;
      case "perfectRise":
        if (ev.kind === "risen") {
          r.streak++; r.hits++;
          r.score += score.perfectRise(r.streak, this.mult(r));
        } else if (ev.kind === "tap" || ev.kind === "golden") {
          if (r.streak > 0) pop("Too soon! Streak lost", "#ffe0e6");
          r.streak = 0;
        }
        if (p.recoveryJitter > 0 && (ev.kind === "risen" || ev.kind === "tap" || ev.kind === "golden")) {
          live.recoveryMult = p.recovery * (1 + p.recoveryJitter * (Math.random() * 2 - 1));
          this.game.applyMaterial();
        }
        break;
      case "stretchMaster":
        if (ev.kind === "stretch" && r.ring && ev.endX !== undefined && ev.endY !== undefined) {
          const at = this.game.toScreen(r.ring.x, r.ring.y);
          const reach = r.ring.r * 1.6 * (r.perks.has("elasticMaster") ? 1.35 : 1);
          const d = Math.hypot(ev.endX - at.x, ev.endY - at.y);
          if (d <= reach) {
            const acc = 1 - d / reach;
            r.hits++;
            r.score += Math.round(score.ring(acc, r.setChain, this.mult(r)));
            r.setChain++;
            r.setI++;
            if (p.seq > 1 && r.setI >= p.seq) {
              if (r.setChain >= p.seq) { r.score += score.ringSet(p.seq, this.mult(r)); r.sets++; pop("Sequence bonus!", "#bdf0da"); }
              else pop(acc > 0.7 ? "Bullseye!" : "Nice!");
              r.setI = 0;
              r.setChain = 0;
            } else pop(acc > 0.7 ? "Bullseye!" : acc > 0.35 ? "Nice!" : "Close!");
            r.ring.hit = 0.01;
            r.ring = null;
          } else {
            r.setChain = 0;
            pop("Missed: let go on the ring", "#ffe0e6");
          }
        }
        break;
      case "sprint": {
        const base: Partial<Record<GestureEvent["kind"], number>> = { tap: 10, risen: 30, golden: 30, hold: 25, perfect: 60, stretch: 40 };
        const pts = base[ev.kind];
        if (!pts) break;
        const g: SprintGesture = ev.kind === "risen" || ev.kind === "golden" ? "tap" : (ev.kind as SprintGesture);
        const onSeq = r.seq.length === 0 || r.seq[r.seqI] === g;
        const variety = r.lastKind !== "" && r.lastKind !== ev.kind;
        if (variety) r.varietyUntil = this.clock + 0.9;
        r.lastKind = ev.kind;
        r.hits++;
        r.score += score.sprintMove(pts, variety, ev.combo, onSeq, p.strict, this.mult(r));
        if (r.seq.length && onSeq) {
          r.seqI++;
          if (r.seqI >= r.seq.length) {
            r.score += score.sprintSet(r.seq.length, this.mult(r));
            r.sets++;
            pop("Sequence complete!", "#bdf0da");
            this.audio.perfect();
            r.seq = sprintSequence(p.combo, Math.random);
            r.seqI = 0;
          }
        }
        break;
      }
      case "bubbleBurst":
        break; // scored by bubble hits
    }
  }

  private updateChallenge(dt: number): void {
    const r = this.run!;
    const p = r.spec.params;
    // Perfect Rise: a ready/wait marker stays above the toy for the whole run.
    this.game.readyCue = r.id === "perfectRise" && r.practice === 0 ? (this.game.risen ? "ready" : "wait") : null;
    if (r.practice > 0) {
      this.hud.score.textContent = `Practice ${3 - r.practice}/3`;
      return;
    }
    if (r.countdown > 0) {
      const before = Math.ceil(r.countdown);
      r.countdown -= dt;
      const after = Math.ceil(r.countdown);
      if (after !== before && after > 0) { this.game.say(String(after), "#ffffff", 0.8); this.audio.tick(0.5); }
      if (r.countdown <= 0) { this.game.say("GO!", "#bdf0da", 0.8); this.audio.perfect(); }
      return;
    }
    // Stretch Master's first ring is a practice target: the clock waits for the first hit.
    const practiceRing = r.id === "stretchMaster" && r.hits === 0;
    if (!practiceRing) r.t -= dt;
    if (r.id === "bubbleBurst") {
      r.spawnIn -= dt;
      if (r.spawnIn <= 0) {
        this.spawnBubble(r);
        r.spawnIn = p.spawn;
      }
    }
    if (r.id === "stretchMaster") this.updateRings(r, dt);
    this.hud.score.textContent = fmt(Math.round(r.score));
    this.hud.fill.style.transform = `scaleX(${Math.max(0, r.t / r.secs)})`;
    const seqText = () => r.seq.map((g, i) => `${i < r.seqI ? "✓" : ""}${GESTURE_NAME[g]}`).join(" → ");
    const liveText = r.id === "perfectRise" ? `${this.game.risen ? "READY: tap now!" : "WAIT for the rise…"} · Streak ${r.streak}`
      : r.id === "perfectRush" ? `Streak ${r.streak}`
      : r.id === "bubbleBurst" ? `Chain ×${Math.min(r.perks.has("bubbleChain") ? 8 : 5, r.chain)}`
      : r.id === "stretchMaster" ? (practiceRing ? "Practice target: the clock starts after your first hit"
        : p.seq > 1 ? `Ring ${r.setI + 1}/${p.seq} · ${r.hits} hit` : `${r.hits} targets hit`)
      : r.seq.length ? `Next: ${seqText()}`
      : this.clock < r.varietyUntil ? "Variety bonus ×1.5!" : `${r.hits} scoring moves · switch gestures for ×1.5`;
    this.hud.sub.textContent = liveText;
    if (r.t <= 0) void this.finishChallenge();
  }

  /** Stretch rings: shrink with hits, optionally move, and preview the next ring of a sequence. */
  private updateRings(r: Run, dt: number): void {
    const p = r.spec.params;
    const radius = () => Math.max(22, p.ringR - Math.min(r.hits, 10) * 0.8);
    if (!r.ring) {
      if (r.nextRing) {
        r.ring = r.nextRing;
        r.ring.style = undefined;
        r.ringA = Math.atan2((r.ring.y - ((this.game.bounds.t + this.game.bounds.b) / 2 - 0.1)) / 0.85, r.ring.x);
        r.nextRing = null;
      } else {
        r.ringA = this.randomAngle();
        r.ring = this.ringAt(r.ringA, p.ringDist);
        this.game.targets.push(r.ring);
      }
      r.ring.r = radius();
      r.ringDir = Math.random() < 0.5 ? 1 : -1;
      if (p.seq > 1 && r.setI + 1 < p.seq) {
        // Keep the preview clearly apart from the live ring (about 40° or more).
        let na = this.randomAngle();
        for (let i = 0; i < 12 && Math.abs(na - r.ringA) < 0.7; i++) na = this.randomAngle();
        r.nextRing = this.ringAt(na, p.ringDist);
        r.nextRing.style = "next";
        r.nextRing.r = radius();
        this.game.targets.push(r.nextRing);
      }
    }
    if (p.ringMove > 0 && r.hits > 0) {
      r.ringA += r.ringDir * p.ringMove * dt;
      const lo = -Math.PI * 0.85, hi = -Math.PI * 0.15;
      if (r.ringA < lo || r.ringA > hi) { r.ringA = Math.min(hi, Math.max(lo, r.ringA)); r.ringDir *= -1; }
      const pos = this.ringAt(r.ringA, p.ringDist);
      r.ring.x = pos.x;
      r.ring.y = pos.y;
    }
  }

  // ---------- events ----------

  private startEvent(id: EventId): void {
    const def = EVENTS.find((e) => e.id === id)!;
    const ev: Ev = { id, t: def.secs, reward: 0, boosted: 0, from: this.state.lifetimeEarned, done: new Set(), hits: 0, ring: null, rings: 0 };
    this.ev = ev;
    document.body.classList.add("event");
    this.hud.root.hidden = false;
    this.hud.root.dataset.kind = "event";
    this.hud.title.textContent = def.name;
    this.hud.sub.textContent = def.how;
    this.hud.score.textContent = "";
    this.audio.golden();
    const now = Date.now();
    const pay = (secs: number) => {
      const g = bonusCoins(this.state, now, secs / 60);
      ev.reward += g;
      return g;
    };
    switch (id) {
      case "bubbleShower":
        for (let i = 0; i < 10; i++) {
          this.game.targets.push({
            kind: "bubble", x: (Math.random() * 2 - 1) * 1.35, y: -0.9 + Math.random() * 1.2, r: 20 + Math.random() * 8,
            life: def.secs, onToy: false, tappable: true, onHit: () => { ev.hits++; this.game.say(`+${fmt(pay(5))}`, "#bfe8ff", 0.6); },
          });
        }
        break;
      case "miniSquishies": {
        const w = this.game.view.w;
        const y = this.game.toScreen(0, this.game.bounds.b).y - 24;
        [0.08, 0.2, 0.8, 0.92, 0.5].forEach((fx, i) => {
          const x = i === 4 ? w * 0.5 : w * fx;
          this.game.targets.push({
            kind: "mini", x, y: i === 4 ? y - this.game.view.scale * 1.75 : y, r: 26, life: def.secs, onToy: false, screen: true, tappable: true,
            onHit: () => { ev.hits++; this.audio.squeeze(this.game.squishy.material, 0.3); this.game.say(`+${fmt(pay(8))}`, "#ffe0f0", 0.6); },
          });
        });
        break;
      }
      case "factoryRush":
        live.machineMult = 5;
        break;
      case "giantSquishy":
        this.game.zoomTarget = 1.35;
        live.payMult = 3;
        break;
      case "rainbowSqueeze":
      case "superStretch":
        break;
    }
  }

  private eventGesture(ev: GestureEvent): void {
    const e = this.ev!;
    const now = Date.now();
    if (e.id === "rainbowSqueeze") {
      const k = ev.kind === "risen" || ev.kind === "golden" ? "tap" : ev.kind;
      if (["tap", "perfect", "stretch"].includes(k) && !e.done.has(k)) {
        e.done.add(k);
        this.game.say(`${e.done.size}/3 ✓`, "#ffd9f5", 0.8);
        if (e.done.size === 3) {
          e.reward += bonusCoins(this.state, now, 2);
          this.endEvent(true);
        }
      }
    } else if (e.id === "superStretch" && ev.kind === "stretch" && e.ring && ev.endX !== undefined && ev.endY !== undefined) {
      const p = this.game.toScreen(e.ring.x, e.ring.y);
      if (Math.hypot(ev.endX - p.x, ev.endY - p.y) <= e.ring.r * 1.7) {
        e.rings++;
        e.reward += bonusCoins(this.state, now, 20 / 60);
        e.ring.hit = 0.01;
        e.ring = null;
        this.game.say(`Target ${e.rings}/3!`, "#ffe08a", 0.8);
        if (e.rings >= 3) { e.reward += bonusCoins(this.state, now, 1); this.endEvent(true); }
      }
    }
  }

  private updateEvent(dt: number): void {
    const e = this.ev!;
    const def = EVENTS.find((x) => x.id === e.id)!;
    e.t -= dt;
    if (live.machineMult > 1) e.boosted += perSecond(this.state, Date.now()) * (1 - 1 / live.machineMult) * dt;
    this.hud.fill.style.transform = `scaleX(${Math.max(0, e.t / def.secs)})`;
    if (e.id === "superStretch" && !e.ring && e.rings < 3) {
      e.ring = this.ringAround(1.15);
      this.game.targets.push(e.ring);
    }
    if (e.id === "rainbowSqueeze") this.hud.score.textContent = ["tap", "perfect", "stretch"].map((k) => (e.done.has(k) ? "✓" : "·")).join(" ");
    if (e.id === "bubbleShower" || e.id === "miniSquishies") {
      this.hud.score.textContent = String(e.hits);
      if (!this.game.targets.some((t) => t.tappable && (t.hit ?? 0) === 0)) this.endEvent(true);
    }
    if (e.t <= 0) this.endEvent(true);
  }

  private endEvent(report: boolean): void {
    const e = this.ev;
    if (!e) return;
    this.ev = null;
    document.body.classList.remove("event");
    if (live.payMult > 1) e.boosted = (this.state.lifetimeEarned - e.from) * (1 - 1 / live.payMult);
    live.machineMult = 1;
    live.payMult = 1;
    this.game.zoomTarget = 1;
    this.game.targets = [];
    this.hud.root.hidden = true;
    this.nextEventAt = this.clock + EVENT_GAP.min + Math.random() * (EVENT_GAP.max - EVENT_GAP.min);
    if (report) this.hooks.eventDone(e.id, e.reward, e.reward + e.boosted);
  }

  // ---------- shared ----------

  onGesture(ev: GestureEvent): void {
    if (this.run) this.scoreChallenge(ev);
    else if (this.ev) this.eventGesture(ev);
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.run) { this.updateChallenge(dt); return; }
    if (this.ev) { this.updateEvent(dt); return; }
    if (this.clock >= this.nextEventAt && !this.game.inspect && !this.hooks.busy() && !this.game.frenzy) {
      const options = EVENTS.filter((e) => e.id !== "factoryRush" || Object.values(this.state.machines).some((n) => n > 0));
      this.startEvent(options[Math.floor(Math.random() * options.length)].id);
    }
  }

  /** Featured squishy name for UI (marks trials). */
  featuredLabel(id: ChallengeId): string {
    const c = CHALLENGE_BY_ID[id];
    if (id === "sprint") return "Your squishy";
    const owned = this.state.owned.includes(c.featured);
    return `${SQUISHY_BY_ID[c.featured].name}${owned ? "" : " (free trial)"}`;
  }
}
