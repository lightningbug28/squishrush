// The squish stage: input → soft body → rewards → feedback, plus the frame loop.
import type { AudioEngine } from "./audio.ts";
import { MACHINES, MATERIALS, PET_BY_ID, SPIN, SQUISHY_BY_ID, TUNING, type Material, type PetId, type Squishy, type SquishyId } from "./data.ts";
import {
  MeterPace, ability, chargeMeter, comboGrace, comboMult, comboTier, earn, frenzyAt, frenzyMult, frenzySecs, goldenChance, goldenMult,
  holdChargeTime, live, masteryLevel, perfectMult, perfectWindow, perSecond, perSqueeze, petStage, pokeEvery, practiceHold, signatureMult,
} from "./economy.ts";
import { EXPRESSIONS, alphaMask, composeFace, type Expression } from "./faces.ts";
import { Fx, type InnerDot, type TargetDot } from "./fx.ts";
import { PET_STAGES, VARIANT_MODE, WORLDS, WORLD_BY_ID, type LabModId } from "./meta.ts";
import { activeRecipe, addStat, maxStat } from "./progress.ts";
import { MeshRenderer } from "./renderer.ts";
import { GRID, SoftBody, type Touch } from "./softbody.ts";
import { Scene } from "./scene.ts";
import type { GameState } from "./state.ts";

type Mode = "tap" | "hold" | "drag";
type RewardKind = "tap" | "hold" | "perfect" | "stretch" | "poke";

/** Emitted for every meaningful gesture; challenges, events and objectives listen to these. */
export interface GestureEvent {
  kind: "tap" | "hold" | "perfect" | "stretch" | "pop" | "golden" | "risen" | "missEarly" | "missLate";
  x: number;
  y: number;
  /** Stretch: where the toy was let go (screen px) and how far (0..1). */
  endX?: number;
  endY?: number;
  amount?: number;
  combo: number;
}

interface PointerInfo {
  touch: Touch;
  mode: Mode;
  downAt: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  screenX: number;
  screenY: number;
  fullAt: number;
  holdTicks: number;
  travel: number;
  maxStretch: number;
  stretchSince: number;
  releaseAt: number; // >0 when a tap is waiting out its minimum press time
  recovered: boolean;
}

/** A tappable or reachable thing on the stage. Positions are local toy units (or screen px when `screen`). */
export interface Target {
  kind: TargetDot["kind"];
  x: number;
  y: number;
  r: number; // px
  life: number;
  onToy: boolean; // deformed with the toy surface
  screen?: boolean;
  tappable: boolean;
  hit?: number;
  max?: number;
  /** Golden bubble, decoy (don't pop) or the upcoming ring of a sequence (drawn faint). */
  style?: TargetDot["style"];
  onHit?: () => void;
}

interface Inner { kind: InnerDot["kind"]; x: number; y: number; vx: number; vy: number; r: number; respawn: number }

export interface GameHooks {
  /** Something purchase-level changed: refresh UI and schedule a save. */
  changed(): void;
  squeezed(kind: Mode): void;
  gesture(ev: GestureEvent): void;
  firstPerfect(): void;
  spinEarned(): void;
  frenzy(): void;
  petGrew(pet: PetId, stage: string): void;
}

const HOLD_AFTER = 0.18; // seconds before a press becomes a hold
const DRAG_START = 0.1; // local units of movement before a press becomes a drag
const TAP_MIN = 0.075;
/** Taps per second that pay in full; rubber's signature is rapid tapping, so it allows more. */
const TAP_PACE = 6;
const TAP_PACE_RUBBER = 10;
const STROKE_EVERY = 2.6; // seconds between visible machine strokes
const reducedMotionQuery = matchMedia("(prefers-reduced-motion: reduce)");

export class Game {
  readonly body: SoftBody;
  private renderer: MeshRenderer;
  readonly fx: Fx;
  squishy: Squishy;
  private mask: Uint8Array | null = null;
  private bbox = { l: -0.6, r: 0.6, b: 0.85, t: -0.6 };
  private pointers = new Map<number, PointerInfo>();
  private comp = new Float32Array(GRID * GRID).fill(1);
  combo = 0;
  private lastComboAt = 0;
  frenzyUntil = 0;
  private gold = 0;
  private glow = 0;
  private happyUntil = 0;
  private nextBlink = 3;
  private blinkUntil = 0;
  private trauma = 0;
  private shakeT = 0;
  private time = 0;
  private bubbleCount = 0;
  private coinCount = 0;
  private lastTier = 0;
  private lastInputAt = 0;
  private nextWiggle = 8;
  private lastFrame = 0;
  private raf = 0;
  private uiTimer = 0;
  private goldenNext = 90;
  private goldenUntil = 0;
  private goldenFrom = { x: 0, y: 0 };
  private nextPoke = 2;
  private nextStroke = STROKE_EVERY;
  private strokeIndex = 0;
  private passiveSinceStroke = 0;
  private sideTouches: { id: number; until: number }[] = [];
  private nextSideId = 1000;
  private lastPetHop = 0;
  private wasRisen = false;
  private stretchMax = 0.55;
  private inner: Inner[] = [];
  private innerPrev = { x: 0, y: 0 };
  private slosh = { x: 0, y: 0, vx: 0, vy: 0 };
  perfectStreak = 0;
  /** Challenges show points instead of paying coins. */
  suppressCoins = false;
  /** Visual + hit-test zoom (giant squishy event). */
  zoom = 1;
  zoomTarget = 1;
  targets: Target[] = [];
  /** Stretch Master: show where a stretch will be judged while dragging. */
  showEndpoint = false;
  /** Perfect Rise: persistent ready / wait marker above the toy. */
  readyCue: "ready" | "wait" | null = null;
  /** A squishy equipped only for a challenge or trial (not saved). */
  temporary: SquishyId | null = null;
  inspect = false;
  view = { w: 1, h: 1, dpr: 1, cx: 0, cy: 0, scale: 1, top: 0 };
  private scene = new Scene(document.getElementById("scene")!);
  private ui = Object.fromEntries(["hud", "actions", "goal", "plate", "propL", "propR", "linesL", "linesR"].map((id) => [id, document.getElementById(id)!])) as
    Record<"hud" | "actions" | "goal" | "plate" | "propL" | "propR" | "linesL" | "linesR" | "rail" | "panel", HTMLElement>;
  private els: {
    stage: HTMLElement; gl: HTMLCanvasElement; fx: HTMLCanvasElement; shadow: HTMLElement;
    combo: HTMLElement; comboText: HTMLElement; comboMult: HTMLElement; comboFill: HTMLElement;
    golden: HTMLButtonElement; nameplate: HTMLElement; signature: HTMLElement; pet: HTMLImageElement;
    petWrap: HTMLElement; petAcc: HTMLElement; strip: HTMLElement;
  };

  constructor(public state: GameState, private audio: AudioEngine, private hooks: GameHooks) {
    const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
    this.els = {
      stage: $("stage"), gl: $("gl") as HTMLCanvasElement, fx: $("fx") as HTMLCanvasElement, shadow: $("shadow"),
      combo: $("combo"), comboText: $("comboText"), comboMult: $("comboMult"), comboFill: $("comboFill"),
      golden: $("golden") as HTMLButtonElement, nameplate: $("nameplate"), signature: $("signature"),
      pet: $("pet") as HTMLImageElement, petWrap: $("petWrap"), petAcc: $("petAcc"), strip: $("machinesStrip"),
    };
    this.ui.rail = document.querySelector<HTMLElement>(".rail")!;
    this.ui.panel = document.querySelector<HTMLElement>(".panel")!;
    this.squishy = SQUISHY_BY_ID[state.equipped];
    this.body = new SoftBody(MATERIALS[this.squishy.material]);
    this.renderer = new MeshRenderer(this.els.gl);
    this.fx = new Fx(this.els.fx);
    this.applySettings();
    const watch = new ResizeObserver(() => this.resize());
    for (const el of [this.els.stage, this.ui.hud, this.ui.actions, this.ui.goal, this.ui.plate, this.ui.panel, document.getElementById("modeHud")!]) watch.observe(el);
    this.resize();
    this.bindInput();
    this.setPet(state.pet);
  }

  get frenzy(): boolean {
    return this.time < this.frenzyUntil;
  }

  get now(): number {
    return this.time;
  }

  private get calm(): boolean {
    return this.state.settings.reducedEffects || reducedMotionQuery.matches;
  }

  /** A Lab mod on free preview (before the Lab opens). */
  trialMod: LabModId | null = null;

  private has(mod: LabModId): boolean {
    return this.state.labActive.includes(mod) || this.trialMod === mod;
  }

  /** Material after Lab mods and ASMR softness. Re-run whenever those change. */
  applySettings(): void {
    const s = this.state;
    this.fx.density = s.settings.reducedEffects ? 0.35 : 1;
    this.applyMaterial();
    this.buildInner();
    this.applyStage();
  }

  /** Feel only (cheap): Lab mods, softness and the live challenge tuning. Safe to call per squeeze. */
  applyMaterial(): void {
    const s = this.state;
    const base = MATERIALS[this.squishy.material];
    const m: Material = { ...base };
    this.body.squashMult = 1;
    this.body.dentDepth = 0.3;
    this.stretchMax = 0.55;
    if (this.has("extraSoft")) { this.body.squashMult = 1.35; this.body.dentDepth = 0.42; m.kPress *= 0.7; }
    if (this.has("extraStretchy")) this.stretchMax = 0.82;
    if (this.has("superBouncy")) { m.zeta *= 0.5; m.kRelease *= 1.6; }
    if (this.has("slowRising")) { m.kRelease *= 0.25; m.zeta = Math.max(m.zeta, 1.1); }
    if (this.has("zeroG")) { m.kRelease *= 0.3; m.zeta = 0.12; m.topLoose += 0.3; }
    // Advanced material mods (3rd expansion).
    if (this.has("heavyGel")) { this.body.squashMult *= 1.2; this.body.dentDepth = Math.max(this.body.dentDepth, 0.38); m.kPress *= 0.85; m.kRelease *= 0.55; m.zeta = Math.max(m.zeta, 0.95); }
    if (this.has("jellyWobble")) { m.zeta *= 0.35; m.kRelease *= 1.2; m.topLoose += 0.15; }
    // World modifiers.
    if (this.has("sticky")) { m.kRelease *= 0.35; m.zeta = Math.max(m.zeta, 1.4); this.body.dentDepth = Math.max(this.body.dentDepth, 0.4); }
    if (this.has("tidal")) { this.stretchMax = Math.max(this.stretchMax, 0.9); m.zeta *= 0.6; m.kRelease *= 0.7; m.topLoose += 0.2; }
    if (this.has("dreamMix")) {
      // Half the toy's own feel, half jelly.
      const j = MATERIALS.jelly;
      m.kPress = (m.kPress + j.kPress) / 2; m.kRelease = (m.kRelease + j.kRelease) / 2; m.zeta = (m.zeta + j.zeta) / 2; m.topLoose = (m.topLoose + j.topLoose) / 2;
      this.body.squashMult *= 1.12;
    }
    // Rise time scales ~1/sqrt(k), so a recovery multiplier R divides the release spring by R².
    m.kRelease /= live.recoveryMult ** 2;
    this.stretchMax *= live.stretchMult;
    this.body.squashMult *= live.softMult;
    this.body.setMaterial(m);
    this.body.stiffnessMult = (1 + 0.03 * s.upgrades.elastic) * s.settings.softness;
  }

  /** The equipped squishy's world sets the backdrop; Toy Shop toys keep the factory chapter's colours. */
  applyWorldTheme(): void {
    const w = WORLD_BY_ID[this.squishy.world];
    const bs = document.body.style;
    const vars: [string, string][] = [["--wall", w.theme.wall], ["--wall-dot", w.theme.dot], ["--shelf", w.theme.shelf], ["--shelf-edge", w.theme.edge]];
    for (const [k, v] of vars) if (w.id === "toyShop") bs.removeProperty(k); else bs.setProperty(k, v);
    document.body.dataset.world = w.id;
    for (const [el, side] of [[this.ui.propL, "l"], [this.ui.propR, "r"]] as const) (el as HTMLImageElement).src = `assets/prop_${w.id}_${side}.webp`;
    this.showScene();
  }

  /** The toy's world. ASMR mode can swap it for a plain wall or a completed world. */
  private showScene(): void {
    const bg = WORLDS.find((w) => w.backdrop === this.state.settings.bg);
    const own = !this.inspect || this.state.settings.bg === 0;
    this.scene.show(own ? this.squishy.world : bg?.id ?? null);
  }

  /** ASMR backdrop + chapter theme via CSS classes on the stage. */
  applyStage(): void {
    const s = this.state.settings;
    const st = this.els.stage;
    st.dataset.light = String(s.light);
    document.body.dataset.bg = String(s.bg);
    document.body.dataset.surface = String(s.surface);
    this.showScene();
  }

  private get variantMode(): number {
    // Lab looks beat variants: a discovered recipe or Rainbow gel.
    if (this.has("rainbowGel")) return VARIANT_MODE.rainbow;
    const recipe = activeRecipe(this.state);
    if (recipe && this.state.recipesFound.includes(recipe.id)) return recipe.look;
    const v = this.state.variant[this.squishy.id] ?? "original";
    return this.temporary && !this.state.owned.includes(this.squishy.id) ? 0 : VARIANT_MODE[v];
  }

  /** Load art and build expression textures for a squishy, then make it current. */
  async equip(id: SquishyId, temporary = false): Promise<void> {
    const sq = SQUISHY_BY_ID[id];
    const img = new Image();
    const file = `assets/squishy_${id}.webp`;
    img.src = window.folderArt?.[file] ?? file;
    await img.decode();
    const old = this.squishy.id;
    for (const expr of EXPRESSIONS) this.renderer.upload(`${id}:${expr}`, composeFace(img, sq.face, expr, sq.material));
    this.mask = alphaMask(img);
    this.bbox = this.maskBounds(this.mask);
    if (old !== id) this.renderer.forget(`${old}:`);
    this.squishy = sq;
    this.temporary = temporary ? id : null;
    this.applyWorldTheme();
    if (!temporary) this.state.equipped = id;
    this.body.pivotY = this.bbox.b;
    this.applySettings();
    this.resize();
    this.body.impulse(1.2);
    this.happyUntil = this.time + 0.8;
    this.els.nameplate.textContent = temporary && !this.state.owned.includes(id) ? `${sq.name} (trial)` : sq.name;
    this.els.signature.textContent = MATERIALS[sq.material].signature;
    const mini = new Image();
    mini.src = img.src;
    this.fx.miniImg = mini;
  }

  setPet(id: PetId | null): void {
    const wrap = this.els.petWrap;
    wrap.hidden = !id;
    if (!id) return;
    this.els.pet.src = `assets/pet_${id}.webp`;
    this.els.pet.alt = PET_BY_ID[id].name;
    this.nextPoke = this.time + 1.5;
    this.refreshPetLook();
    this.resize();
    this.hopPet(true);
  }

  /** Growth stage sets size; accessories sit on the head. */
  refreshPetLook(): void {
    const id = this.state.pet;
    if (!id) return;
    const stage = petStage(this.state.petXp[id]);
    this.els.petWrap.style.setProperty("--pet-scale", String(PET_STAGES[stage].size));
    const acc = this.state.petAcc[id] ?? "none";
    this.els.petAcc.dataset.acc = acc;
  }

  private maskBounds(mask: Uint8Array): { l: number; r: number; b: number; t: number } {
    const N = 64;
    let l = N, r = 0, b = 0, t = N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (mask[y * N + x] > 60) { l = Math.min(l, x); r = Math.max(r, x); b = Math.max(b, y); t = Math.min(t, y); }
    }
    const toLocal = (p: number) => ((p + 0.5) / N) * 2 - 1;
    return { l: toLocal(l), r: toLocal(r), b: toLocal(b), t: toLocal(t) };
  }

  /** True if a rest-space point is inside the toy's silhouette. */
  inside(lx: number, ly: number, pad = 0): boolean {
    if (!this.mask) return false;
    const N = 64;
    const u = Math.floor(((lx + 1) / 2) * N), v = Math.floor(((ly + 1) / 2) * N);
    if (u < 0 || v < 0 || u >= N || v >= N) return false;
    return this.mask[v * N + u] > 40 + pad;
  }

  private hit(lx: number, ly: number): boolean {
    for (const [ox, oy] of [[0, 0], [0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07]]) {
      if (this.inside(lx + ox, ly + oy)) return true;
    }
    return false;
  }

  /** A random rest-space point inside the toy. */
  randomInside(margin = 0.12): { x: number; y: number } {
    for (let i = 0; i < 40; i++) {
      const x = this.bbox.l + margin + Math.random() * (this.bbox.r - this.bbox.l - margin * 2);
      const y = this.bbox.t + margin + Math.random() * (this.bbox.b - this.bbox.t - margin * 2);
      if (this.inside(x, y, 120) && this.inside(x + 0.08, y) && this.inside(x - 0.08, y) && this.inside(x, y + 0.08) && this.inside(x, y - 0.08)) return { x, y };
    }
    return { x: 0, y: (this.bbox.t + this.bbox.b) / 2 };
  }

  /** Fits the toy between the HUD and the action bar, then lines the scene, pet, props and name card up with it. */
  resize(): void {
    const r = this.els.stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    const { hud, actions, goal, rail, plate, panel } = this.ui;
    const shown = (el: HTMLElement) => { const b = el.getBoundingClientRect(); return b.height > 0 ? b : null; };
    const tall = innerWidth / innerHeight < 1.1;
    const top = Math.max(8, (shown(hud)?.bottom ?? r.top) - r.top);
    const floor = (shown(actions)?.top ?? r.bottom - (this.inspect ? document.getElementById("asmrBar")!.offsetHeight + 16 : 20)) - r.top;
    const plateH = this.inspect ? 0 : plate.offsetHeight;
    const base = floor - plateH * 0.82 - Math.min(14, h * 0.015);
    // Landscape: the menu and pet sit on the left, so the toy stands right of centre (clear of the panel).
    const railBox = shown(rail);
    const cx = tall || this.inspect ? w / 2 : Math.min(w * 0.62, (w + (railBox?.right ?? 0)) / 2 + w * 0.055);
    // On phones the goal card spans the top, so the toy starts below it.
    const roof = tall ? Math.max(top, (shown(goal)?.bottom ?? 0) - r.top) : top;
    // Room for the hint / combo bar above the ears.
    const run = tall ? shown(document.getElementById("modeHud")!) : null;
    const sky = run ? run.bottom - r.top + 8 : roof + (this.inspect ? 4 : tall || h < 520 ? 40 : 44);
    // Phones: the widest toys stop short of the menu buttons beside them.
    const menu = (rail.firstElementChild?.getBoundingClientRect().right ?? r.left) - r.left + 3;
    const scale = Math.max(40, Math.min((base - sky) / (this.bbox.b - this.bbox.t) * 0.97, tall ? Math.min(w * 0.44, (w / 2 - menu) / this.bbox.r) : Math.min((w - cx) * 0.9, h * 0.37)));
    const cy = base - scale * this.body.pivotY;
    this.view = { w, h, dpr, cx, cy, scale, top: roof };
    const css = document.documentElement.style;
    css.setProperty("--cx", `${cx}px`);
    css.setProperty("--top", `${top}px`);
    css.setProperty("--roof", `${roof}px`);
    css.setProperty("--base", `${base}px`);
    this.renderer.resize(Math.round(w * dpr), Math.round(h * dpr));
    this.fx.resize(Math.round(w * dpr), Math.round(h * dpr), dpr);
    const panelTop = shown(panel)?.top ?? innerHeight;
    this.scene.layout({ x: r.left + cx, y: r.top + base + scale * (tall ? 0 : 0.03), w: innerWidth, h: tall ? Math.min(innerHeight, panelTop + 40) : innerHeight, tall });

    css.setProperty("--toy-left", `${cx + this.bbox.l * scale}px`);
    // Where the onboarding finger points: the middle of the toy's face.
    css.setProperty("--toy-x", `${cx}px`);
    css.setProperty("--toy-top", `${r.top + cy + scale * this.bbox.t}px`);
    css.setProperty("--toy-y", `${cy + scale * (this.bbox.t + (this.bbox.b - this.bbox.t) * 0.55)}px`);
    const left = cx + this.bbox.l * scale, right = cx + this.bbox.r * scale;
    // Pet stands at the toy's front-left corner; a themed prop on each side when there's room.
    // It may tuck slightly in front of the toy, but on narrow stages it shrinks rather than cover it.
    let petSize = Math.max(48, scale * 0.8);
    if (left - 4 < petSize * 0.9) petSize = Math.max(40, (left - 4) / 0.9);
    const petX = Math.max(petSize * 0.5 + 4, left - petSize * 0.4);
    this.els.petWrap.style.width = `${petSize}px`;
    this.els.petWrap.style.translate = `${petX - petSize / 2}px ${base - petSize * 0.9}px`;
    const put = (el: HTMLElement, size: number, x: number, y: number) => {
      el.hidden = this.inspect || x < 2 || x + size > w - 2;
      el.style.width = `${size}px`;
      el.style.transform = `translate(${x}px, ${y - size}px)`;
    };
    put(this.ui.propL, scale * 0.3, left - petSize * 0.85 - scale * 0.2, base + scale * 0.14);
    put(this.ui.propR, scale * 0.42, right - scale * 0.06, base + scale * 0.09);
    const line = scale * 0.27;
    const head = cy + this.bbox.t * scale;
    for (const [el, x, y] of [[this.ui.linesL, left - line * 0.35, head + scale * 0.15], [this.ui.linesR, right - line * 0.65, head + scale * 0.36]] as const) {
      el.style.width = `${line}px`;
      el.style.translate = `${x}px ${y}px`;
    }
  }

  private lastLines = 0;
  /** Comic action lines beside the toy on each squeeze. */
  private popLines(): void {
    if (this.calm || this.time - this.lastLines < 0.16) return;
    this.lastLines = this.time;
    for (const el of [this.ui.linesL, this.ui.linesR]) {
      el.animate([{ opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1.05, offset: 0.3 }, { opacity: 1, scale: 1, offset: 0.6 }, { opacity: 0, scale: 1.08 }], { duration: 420, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    }
  }

  /** Squeeze from a key or the Bump button: same press, hold and release as touching the toy. */
  pressVirtual(id: number): void {
    if (this.pointers.has(id) || document.querySelector("dialog[open]")) return;
    const y = this.bbox.b - 0.6;
    const s = this.toScreen(0, y);
    this.press(id, 0, y, s.x, s.y);
  }

  releaseVirtual(id: number, cancel = false): void {
    if (this.pointers.has(id)) this.release(id, cancel);
  }

  private nextAuto = 0;
  /** Auto: a gentle squeeze about every second. Pays like a pet's poke; builds no combo, mastery or spins. */
  private autoSqueeze(): void {
    if (!this.state.settings.auto || this.time < this.nextAuto) return;
    this.nextAuto = this.time + 1.1;
    if (this.inspect || this.suppressCoins || this.pointers.size > 0) return;
    this.ambientPress(1, 0.6, 0.14, -0.1);
    this.reward("poke", 0.3, 0.3, 0.1, false);
  }

  private get pxScale(): number {
    return this.view.scale * this.zoom;
  }

  private get originY(): number {
    // Zoom grows the toy upward from its base so it stays on the shelf.
    return this.view.cy + this.bbox.b * this.view.scale * (1 - this.zoom);
  }

  private toLocal(e: { clientX: number; clientY: number }): { x: number; y: number; px: number; py: number } {
    const r = this.els.stage.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    return { x: (px - this.view.cx) / this.pxScale, y: (py - this.originY) / this.pxScale, px, py };
  }

  toScreen(lx: number, ly: number): { x: number; y: number } {
    return { x: this.view.cx + lx * this.pxScale, y: this.originY + ly * this.pxScale };
  }

  private samplePt = { x: 0, y: 0 };
  /** Screen position of a rest-space point on the deformed surface. */
  surface(lx: number, ly: number): { x: number; y: number } {
    this.body.sample(lx, ly, this.samplePt);
    return this.toScreen(this.samplePt.x, this.samplePt.y);
  }

  /** Fixed spot above the head for milestone callouts. */
  get headSpot(): { x: number; y: number } {
    const p = this.toScreen(0, this.bbox.t);
    // Below the combo bar / hint (DOM, drawn over this canvas), so callouts are never hidden behind it.
    const bar = this.stageTop.getBoundingClientRect();
    const floor = bar.height > 0 ? bar.bottom - this.els.stage.getBoundingClientRect().top + 22 : this.view.top + 40;
    return { x: p.x, y: Math.max(floor, p.y - 26) };
  }
  private stageTop = document.querySelector<HTMLElement>(".stage-top")!;

  /** Spot beside the toy for the payout tally, clear of the face. */
  private get tallySpot(): { x: number; y: number } {
    const p = this.toScreen(this.bbox.r, (this.bbox.t + this.bbox.b) / 2 - 0.25);
    return { x: Math.min(this.view.w - 60, p.x + 18), y: p.y };
  }

  /** Local-space anchor points around the toy (for stretch rings, bubbles, minis). */
  get bounds(): { l: number; r: number; t: number; b: number } {
    return this.bbox;
  }

  private targetScreen(t: Target): { x: number; y: number } {
    if (t.screen) return { x: t.x, y: t.y };
    return t.onToy ? this.surface(t.x, t.y) : this.toScreen(t.x, t.y);
  }

  private bindInput(): void {
    const stage = this.els.stage;
    stage.addEventListener("pointerdown", (e) => {
      if ((e.target as Element).closest("button, input, label, [role=button]")) return; // controls on top of the toy keep their clicks
      const p = this.toLocal(e);
      // Targets (bubbles, minis, air pockets) take priority over squeezing.
      if (this.tapTarget(p.px, p.py) || this.tapPocket(p.px, p.py)) { e.preventDefault(); return; }
      if (!this.hit(p.x, p.y)) return;
      e.preventDefault();
      try { stage.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
      this.press(e.pointerId, p.x, p.y, p.px, p.py);
    });
    stage.addEventListener("pointermove", (e) => {
      const info = this.pointers.get(e.pointerId);
      if (!info) return;
      const p = this.toLocal(e);
      info.screenX = p.px;
      info.screenY = p.py;
      this.move(info, p.x, p.y);
    });
    const end = (e: PointerEvent, cancel: boolean) => {
      if (this.pointers.has(e.pointerId)) this.release(e.pointerId, cancel);
    };
    stage.addEventListener("pointerup", (e) => end(e, false));
    stage.addEventListener("pointercancel", (e) => end(e, true));
    stage.addEventListener("lostpointercapture", (e) => end(e, false));
    stage.addEventListener("contextmenu", (e) => e.preventDefault());

    // Keyboard: Space / Enter squeeze (hold to charge). Esc is never intercepted.
    const KEY_ID = -1;
    window.addEventListener("keydown", (e) => {
      if ((e.code !== "Space" && e.code !== "Enter") || e.repeat) return;
      const t = e.target as HTMLElement;
      if (t !== document.body && t !== stage) return;
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      this.pressVirtual(KEY_ID);
    });
    window.addEventListener("keyup", (e) => {
      if ((e.code === "Space" || e.code === "Enter") && this.pointers.has(KEY_ID)) {
        e.preventDefault();
        this.release(KEY_ID, false);
      }
    });
    // Bump button: tap, or hold and let go, exactly like the toy itself.
    const BUMP_ID = -2;
    const bump = document.getElementById("bumpBtn")!;
    bump.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      try { bump.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      this.pressVirtual(BUMP_ID);
    });
    for (const type of ["pointerup", "lostpointercapture"]) bump.addEventListener(type, () => this.releaseVirtual(BUMP_ID));
    bump.addEventListener("pointercancel", () => this.releaseVirtual(BUMP_ID, true));
    bump.addEventListener("contextmenu", (e) => e.preventDefault());
    bump.addEventListener("keydown", (e) => {
      if (e.code !== "Space" && e.code !== "Enter") return;
      e.preventDefault();
      if (!e.repeat) this.pressVirtual(BUMP_ID);
    });
    bump.addEventListener("keyup", () => this.releaseVirtual(BUMP_ID));
    bump.addEventListener("blur", () => this.releaseVirtual(BUMP_ID, true));
    window.addEventListener("blur", () => { for (const id of [...this.pointers.keys()]) this.release(id, true); });

    this.els.golden.addEventListener("click", () => this.claimGolden());
    this.els.petWrap.addEventListener("click", () => this.petTapped());
  }

  private tapTarget(px: number, py: number): boolean {
    for (const t of this.targets) {
      if (!t.tappable || (t.hit ?? 0) > 0) continue;
      const p = this.targetScreen(t);
      if (Math.hypot(px - p.x, py - p.y) <= t.r + 10) {
        t.hit = 0.01;
        this.audio.pop();
        this.vibrate(10);
        this.fx.burst("spark", p.x, p.y, 5, 200, "#bfe8ff");
        t.onHit?.();
        return true;
      }
    }
    return false;
  }

  /** Lab "bubble filled": tapping an air pocket pops it for a little bonus. */
  private tapPocket(px: number, py: number): boolean {
    for (const d of this.inner) {
      if (d.kind !== "pocket" || d.respawn > 0) continue;
      const p = this.surface(d.x, d.y);
      if (Math.hypot(px - p.x, py - p.y) <= d.r * this.pxScale * 0.02 + 14) {
        d.respawn = 5 + Math.random() * 4;
        this.audio.pop();
        this.fx.burst("bubble", p.x, p.y, 4, 160, "#ffffff");
        if (!this.suppressCoins) {
          const gain = perSqueeze(this.state, Date.now()) * 3;
          earn(this.state, gain);
          this.fx.tally(gain, this.tallySpot.x, this.tallySpot.y);
        }
        this.countPop();
        this.hooks.gesture({ kind: "pop", x: p.x, y: p.y, combo: this.combo });
        return true;
      }
    }
    return false;
  }

  private countPop(): void {
    this.state.sq[this.squishy.id].pops += 1;
    addStat(this.state, "pops");
  }

  private press(id: number, x: number, y: number, sx: number, sy: number): void {
    this.audio.unlock();
    this.lastInputAt = this.time;
    const recovered = this.body.maxDisplacement() < 0.05;
    const touch: Touch = { x, y, press: 0.6, dx: 0, dy: 0, weights: null };
    this.body.touches.set(id, touch);
    this.pointers.set(id, {
      touch, mode: "tap", downAt: this.time, startX: x, startY: y, lastX: x, lastY: y, screenX: sx, screenY: sy,
      fullAt: 0, holdTicks: 0, travel: 0, maxStretch: 0, stretchSince: 0, releaseAt: 0, recovered,
    });
    this.els.stage.classList.add("pressing");
    if (this.has("crunchy")) this.audio.crunch();
    // Reward on press, not release: feedback lands on the very next frame.
    this.reward("tap", 0.5, x, y, recovered);
    const dbl = ability(this.state, "doubleTap");
    if (dbl && Math.random() < dbl.chance) {
      setTimeout(() => { if (this.raf) this.reward("tap", 0.5, x, y, false); }, 90);
    }
    this.vibrate(8);
  }

  private move(info: PointerInfo, x: number, y: number): void {
    const dx = x - info.startX, dy = y - info.startY;
    if (info.mode !== "drag" && Math.hypot(dx, dy) > DRAG_START && info.releaseAt === 0) {
      if (info.mode === "hold") this.audio.tensionStop();
      info.mode = "drag";
      info.touch.press = 0;
      info.touch.weights = this.body.grabWeights(info.startX, info.startY);
      this.fx.clearRing();
    }
    if (info.mode === "drag") {
      const len = Math.hypot(dx, dy) || 1;
      const max = this.stretchMax;
      const eased = max * Math.tanh(len / max);
      info.touch.dx = (dx / len) * eased;
      info.touch.dy = (dy / len) * eased;
      if (eased > 0.3 && info.stretchSince === 0) info.stretchSince = this.time;
      if (eased < 0.2) info.stretchSince = 0;
      info.maxStretch = Math.max(info.maxStretch, eased);
      info.travel += Math.hypot(x - info.lastX, y - info.lastY);
      while (info.travel >= TUNING.dragComboEvery) {
        info.travel -= TUNING.dragComboEvery;
        this.bumpCombo(1);
        if (Math.random() < 0.5) this.audio.squeeze(this.squishy.material, 0.2);
      }
    }
    info.lastX = x;
    info.lastY = y;
  }

  private release(id: number, cancel: boolean): void {
    const info = this.pointers.get(id);
    if (!info) return;
    this.lastInputAt = this.time; // a release is input too: the onboarding finger waits after it
    const held = this.time - info.downAt;
    if (info.mode === "hold") {
      this.audio.tensionStop();
      this.fx.clearRing();
    }
    if (!cancel) {
      if (info.mode === "hold") {
        const charge = Math.min(1, held / holdChargeTime(this.state));
        const sinceFull = info.fullAt > 0 ? this.time - info.fullAt : -1;
        const perfect = sinceFull >= 0 && (practiceHold(this.state) || sinceFull <= perfectWindow(this.state));
        if (charge >= 1) this.state.sq[this.squishy.id].holds += 1;
        if (!perfect && charge > 0.3) {
          const early = sinceFull < 0;
          this.say(early ? "Too early! Wait for the shake" : "Too late! Let go while it shakes", "#ffe0e6");
          this.hooks.gesture({ kind: early ? "missEarly" : "missLate", x: info.screenX, y: info.screenY, combo: this.combo });
          this.perfectStreak = 0;
        }
        this.audio.release(this.squishy.material, charge);
        this.reward(perfect ? "perfect" : "hold", charge, info.startX, info.startY, false);
      } else if (info.mode === "drag" && info.maxStretch > 0.12) {
        const end = this.toScreen(info.startX + info.touch.dx, info.startY + info.touch.dy);
        const amount = info.maxStretch / this.stretchMax;
        const heldStretch = info.stretchSince > 0 ? this.time - info.stretchSince : 0;
        if (info.touch.weights) {
          const strength = this.squishy.material === "rubber" ? 14 : this.squishy.material === "slime" ? 4 : 9;
          this.body.recoil(info.touch.weights, info.touch.dx, info.touch.dy, strength);
        }
        if (amount > 0.9) this.state.sq[this.squishy.id].maxStretch += 1;
        this.audio.release(this.squishy.material, amount);
        this.reward("stretch", amount, info.startX + info.touch.dx, info.startY + info.touch.dy, false, heldStretch, end);
      } else if (info.mode === "tap" && held < TAP_MIN) {
        // Keep the squash visible for a minimum time so fast taps still read as squeezes.
        info.releaseAt = info.downAt + TAP_MIN;
        return;
      }
    }
    this.body.touches.delete(id);
    this.pointers.delete(id);
    if (this.pointers.size === 0) this.els.stage.classList.remove("pressing");
    if (!cancel && info.mode !== "tap") this.happyUntil = this.time + 0.5;
  }

  private tapTimes: number[] = [];
  private paceHinted = false;
  /**
   * Mashing has diminishing returns: past TAP_PACE taps a second each tap pays less, so a
   * well-timed hold-and-release always beats frantic tapping. Combo still builds normally.
   */
  private tapPace(): number {
    const now = this.time;
    this.tapTimes.push(now);
    while (this.tapTimes.length && now - this.tapTimes[0] > 1) this.tapTimes.shift();
    const rate = this.tapTimes.length;
    const pace = MATERIALS[this.squishy.material].sig === "tap" ? TAP_PACE_RUBBER : TAP_PACE;
    if (rate <= pace) return 1;
    if (!this.paceHinted && rate >= pace + 3 && !this.suppressCoins && this.state.perfects > 0) {
      this.paceHinted = true;
      this.say("Mashing pays less. Hold and let go for big coins!", "#ffe08a", 2.6);
    }
    return pace / rate;
  }

  private bumpCombo(n: number): void {
    if (this.inspect) return;
    this.combo += n;
    this.lastComboAt = this.time;
    const sq = this.state.sq[this.squishy.id];
    if (this.combo > sq.bestCombo) sq.bestCombo = Math.floor(this.combo);
    if (this.combo >= frenzyAt(this.state) && !this.frenzy) this.startFrenzy();
  }

  /** Feedback tiers (game-feel): small for routine taps, medium for gestures, large for events. */
  private reward(kind: RewardKind, amount: number, lx: number, ly: number, recovered: boolean, heldStretch = 0, end?: { x: number; y: number }): void {
    const mat = MATERIALS[this.squishy.material];
    const at = this.toScreen(lx, ly);
    const s = this.state;
    const awayX = lx < 0 ? -1 : 1; // particles fly away from the face
    const small = kind === "tap" || kind === "poke";
    // Feedback in proportion: an ordinary squeeze is deformation, a face change and a quiet sound.
    this.audio.squeeze(this.squishy.material, small ? (kind === "poke" ? 0.15 : 0.28) : 0.6 + amount * 0.4);
    if (!this.inspect || s.settings.asmrParticles) {
      if (!small || this.coinCount % 2 === 0) this.fx.burst(mat.particle, at.x, at.y, small ? 1 : 6, small ? 140 : 250, this.particleColor(), 0.6, awayX);
    }
    if (kind !== "poke") { this.hopPet(false); this.popLines(); }
    if (this.inspect) return;

    const moves = mat.moves;
    const head = this.headSpot;
    let gain = perSqueeze(s, Date.now());
    let color = "#fff6dc";
    let callout: { text: string; color: string; size?: number } | null = null;
    let event: GestureEvent["kind"] = kind === "poke" ? "tap" : kind === "hold" ? "hold" : kind;

    if (kind === "tap") {
      const risen = recovered && moves.risen > 1;
      this.bumpCombo(ability(s, "comboPerTap")?.amount ?? 1);
      if (risen) {
        gain *= moves.risen;
        this.bumpCombo(ability(s, "risenCombo")?.amount ?? 0);
        s.sq[this.squishy.id].risen += 1;
        event = "risen";
        callout = { text: "Fully risen!", color: "#ffe9b0", size: 22 };
        this.fx.burst("spark", at.x, at.y, 6, 260, "#ffe9b0", 0.6, awayX);
      } else {
        gain *= moves.tap * this.tapPace();
      }
    } else if (kind === "poke") {
      gain *= moves.tap * 0.8;
    } else if (kind === "hold" || kind === "perfect") {
      gain *= (1 + 2.5 * amount) * moves.hold;
      gain *= ability(s, "holdBonus")?.mult ?? 1;
      if (kind === "perfect") {
        gain *= perfectMult(s) * (ability(s, "perfectBonus")?.mult ?? 1);
        const first = s.perfects === 0;
        s.perfects += 1;
        s.sq[this.squishy.id].perfects += 1;
        this.perfectStreak += 1;
        const sq = s.sq[this.squishy.id];
        if (this.perfectStreak > sq.perfectStreak) sq.perfectStreak = this.perfectStreak;
        maxStat(s, "bestStreak", this.perfectStreak);
        if (first) gain *= 10;
        const streakText = this.perfectStreak >= 3 ? ` ×${this.perfectStreak} streak` : "";
        callout = { text: first ? "FIRST PERFECT! ×10" : `Perfect!${streakText}`, color: "#ffd34d", size: first ? 32 : 28 };
        this.body.freeze = first ? 0.16 : 0.08; // hit-stop on the toy only; input keeps flowing
        this.audio.perfect();
        this.kick(first ? 0.85 : 0.45);
        if (first) {
          this.fx.burst("coin", at.x, at.y, 18, 520, "#f2b542", 0.8, awayX);
          this.audio.fanfare();
        }
        this.fx.burst("spark", at.x, at.y, 12, 380, "#ffd34d", 0.4, awayX);
        this.fx.burst("coin", at.x, at.y, 5, 300, "#f2b542", 0.7, awayX);
        this.vibrate(25);
        this.petReact("perfect");
        if (first) this.hooks.firstPerfect();
      }
    } else if (kind === "stretch") {
      gain *= (1 + 3 * amount) * moves.stretch * (1 + Math.min(2, heldStretch) * (mat.stretchHold ?? 0));
      this.bumpCombo(ability(s, "stretchCombo")?.amount ?? 0);
      if (mat.stretchHold && heldStretch > 0.8) callout = { text: `Ooze ×${(1 + Math.min(2, heldStretch) * mat.stretchHold).toFixed(1)}`, color: "#d8f5c8", size: 22 };
      this.fx.burst(mat.particle, at.x, at.y, 5, 260, this.particleColor(), 0.6, awayX); // signature accent
    }

    const pop = ability(s, "bubblePop");
    if (pop && kind !== "poke" && ++this.bubbleCount % pop.every === 0) {
      gain *= pop.mult;
      callout ??= { text: pop.every >= 20 ? "Pit stop!" : "Pop!", color: "#ffe0f0" };
      this.audio.pop();
      this.countPop();
    }
    if (kind !== "poke" && (s.goldenTaps > 0 || Math.random() < goldenChance(s))) {
      if (s.goldenTaps > 0) s.goldenTaps -= 1;
      gain *= goldenMult(s);
      callout = { text: "Golden!", color: "#ffd34d", size: 30 };
      color = "#ffd34d";
      event = "golden";
      this.audio.golden();
      this.body.impulse(2);
      this.fx.burst("spark", at.x, at.y, 14, 380, "#ffd34d", 0.5, awayX);
      this.fx.burst("coin", at.x, at.y, 4, 320, "#f2b542", 0.7, awayX);
      this.body.freeze = 0.05;
      this.kick(0.35);
      this.petReact("golden");
    }
    if (kind !== "poke") {
      const g = kind === "tap" ? (event === "risen" ? "risen" : "tap") : kind;
      gain *= signatureMult(s, g);
    }
    const multi = ability(s, "multiTouch");
    if (multi && this.pointers.size > 1) gain *= multi.mult;
    if (this.frenzy) {
      gain *= frenzyMult(s);
      color = "#ffd34d";
      if (!small) this.fx.burst("coin", at.x, at.y, 2, 420, "#f2b542", 0.3, awayX);
    }
    gain *= comboMult(s, this.combo);

    if (!this.suppressCoins) {
      earn(s, gain);
      const t = this.tallySpot;
      this.fx.tally(gain, t.x, t.y, color);
    }

    if (kind !== "poke") {
      s.totalSqueezes += 1;
      const before = masteryLevel(s.mastery[this.squishy.id]);
      s.mastery[this.squishy.id] += 1;
      s.sq[this.squishy.id].squeezes += 1;
      if (masteryLevel(s.mastery[this.squishy.id]) > before) {
        callout = { text: `Mastery ${before + 1}!`, color: "#bdf0da", size: 26 };
        this.hooks.changed();
      }
      if (kind === "stretch") addStat(s, "stretches");
      const points = kind === "perfect" ? SPIN.perfectPoints : kind === "stretch" ? SPIN.stretchPoints : 1;
      if (chargeMeter(s, this.meterPace.take(points))) this.hooks.spinEarned();
      this.gainPetXp(kind === "perfect" ? 3 : 1);
    }

    const tier = comboTier(this.combo);
    // Coin chime only for gestures and combo tier-ups, never on every routine tap.
    const tierUp = tier > this.lastTier;
    this.lastTier = tier;
    this.coinCount++;
    if (!small || tierUp) this.audio.coin(this.frenzy ? 5 : tier);
    // In a challenge its own scoring talks; base-game callouts would contradict the challenge score.
    if (callout && !this.suppressCoins) this.fx.callout(callout.text, head.x, head.y, callout.color, callout.size);
    if (kind !== "poke") {
      this.hooks.squeezed(kind === "perfect" || kind === "hold" ? "hold" : kind === "stretch" ? "drag" : "tap");
      this.hooks.gesture({ kind: event, x: at.x, y: at.y, endX: end?.x, endY: end?.y, amount, combo: this.combo });
    }
  }

  private gainPetXp(n: number): void {
    const s = this.state;
    if (!s.pet) return;
    const before = petStage(s.petXp[s.pet]);
    s.petXp[s.pet] += n;
    const after = petStage(s.petXp[s.pet]);
    if (after > before) {
      this.refreshPetLook();
      this.hopPet(true);
      this.hooks.petGrew(s.pet, PET_STAGES[after].name);
    }
  }

  private particleColor(): string {
    switch (this.squishy.material) {
      case "mochi": return "#f6a5b9";
      case "foam": return "#e9d8b4";
      case "jelly": return "#9fe3c6";
      case "rubber": return "#ffd27a";
      case "slime": return "#c9f0b8";
      case "cosmic": return "#fff0a8";
    }
  }

  startFrenzy(): void {
    this.frenzyUntil = this.time + frenzySecs(this.state);
    document.body.classList.add("frenzy");
    this.audio.frenzy = true;
    this.audio.fanfare();
    this.audio.setIntensity(1);
    if (!this.foam) this.body.impulse(2.5);
    const c = this.toScreen(0, 0);
    this.fx.callout("SQUISH FRENZY!", this.headSpot.x, this.headSpot.y, "#ffd34d", 34, 1.8);
    this.fx.burst("coin", c.x, c.y, 16, 520, "#f2b542");
    this.kick(0.7);
    this.vibrate(40);
    this.state.sq[this.squishy.id].frenzies += 1;
    addStat(this.state, "frenzies");
    this.els.petWrap.classList.add("dance");
    this.hooks.frenzy();
  }

  private endFrenzy(): void {
    document.body.classList.remove("frenzy");
    this.els.petWrap.classList.remove("dance");
    this.audio.frenzy = false;
    this.combo = 0;
  }

  /** Adds screen-shake trauma (0..1). Shake = trauma², so small kicks barely move. */
  private kick(amount: number): void {
    if (!this.calm) this.trauma = Math.min(1, this.trauma + amount);
  }

  vibrate(ms: number): void {
    if (this.state.settings.haptics) navigator.vibrate?.(ms);
  }

  /** A short hop for the pet; throttled so rapid taps don't jitter it. */
  private hopPet(big: boolean): void {
    const el = this.els.pet;
    if (this.els.petWrap.hidden || this.calm || this.time - this.lastPetHop < 0.28) return;
    this.lastPetHop = this.time;
    el.animate(
      [{ transform: "translateY(0) scale(1, 1)" }, { transform: `translateY(${big ? -22 : -9}px) scale(0.95, 1.06)`, offset: 0.4 }, { transform: "translateY(0) scale(1.06, 0.94)", offset: 0.8 }, { transform: "translateY(0) scale(1, 1)" }],
      { duration: big ? 420 : 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }

  /** Pets react to the things they care about. */
  private petReact(trigger: "perfect" | "golden" | "combo" | "stroke" | "tap"): void {
    const pet = this.state.pet;
    if (!pet || this.els.petWrap.hidden) return;
    const likes: Record<PetId, string> = { pom: "tap", sprout: "stroke", fizz: "combo", glim: "golden", moth: "perfect", whale: "tap" };
    if (trigger !== "tap" && likes[pet] !== trigger) return;
    const r = this.els.petWrap.getBoundingClientRect();
    const s = this.els.stage.getBoundingClientRect();
    const x = r.left - s.left + r.width / 2, y = r.top - s.top + r.height * 0.2;
    this.fx.burst(trigger === "golden" ? "spark" : "heart", x, y, 4, 140, trigger === "golden" ? "#ffd34d" : "#f6a5b9");
    if (this.calm) return;
    this.els.pet.animate(
      [{ transform: "rotate(0) scale(1)" }, { transform: "rotate(-14deg) scale(1.12)", offset: 0.3 }, { transform: "rotate(12deg) scale(1.06)", offset: 0.65 }, { transform: "rotate(0) scale(1)" }],
      { duration: 520, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }

  private petTapped(): void {
    this.audio.unlock();
    this.audio.chirp();
    this.petReact("tap");
    this.gainPetXp(1);
  }

  /** Briefly press the toy from one side (machines, pets). */
  /** Memory foam pays for a full rise, so nothing but the player may press it while it recovers. */
  private get foam(): boolean {
    return MATERIALS[this.squishy.material].moves.risen > 1;
  }

  /** A squeeze from something other than the player (machines, pets, auto). Skipped on memory foam. */
  private ambientPress(side: -1 | 1, press: number, secs: number, y = 0.15): void {
    if (this.foam) return;
    this.sidePress(side, press, secs, y);
  }

  private sidePress(side: -1 | 1, press: number, secs: number, y = 0.15): void {
    const id = this.nextSideId++;
    this.body.touches.set(id, { x: side * 0.55, y, press, dx: 0, dy: 0, weights: null });
    this.sideTouches.push({ id, until: this.time + secs });
  }

  /** First purchase of a machine: an unmistakable squeeze on the toy. */
  installMachine(name: string): void {
    this.ambientPress(1, 0.95, 0.28);
    if (!this.foam) this.body.impulse(1.5);
    this.audio.thunk();
    this.audio.buy();
    this.kick(0.3);
    const p = this.toScreen(0.6, 0.1);
    this.fx.burst("spark", p.x, p.y, 10, 300, "#bdf0da", 0.5, 1);
    this.fx.callout(`${name} installed!`, this.headSpot.x, this.headSpot.y, "#bdf0da", 24, 1.6);
    this.nextStroke = this.time + 1.4;
  }

  private pokeFromPet(): void {
    this.ambientPress(-1, 0.55, 0.12, 0.35);
    this.hopPet(true);
    this.reward("poke", 0.3, -0.5, 0.35, false);
  }

  private machineStroke(fast = false): void {
    const owned = MACHINES.filter((m) => this.state.machines[m.id] > 0);
    if (owned.length === 0 || this.inspect) return;
    this.strokeIndex = (this.strokeIndex + 1) % owned.length;
    const icon = this.els.strip.children[this.strokeIndex] as HTMLElement | undefined;
    if (icon && !this.calm) {
      icon.animate(
        [{ transform: "translate(0,0) scale(1)" }, { transform: "translate(6px,-8px) scale(1.18, 0.86)", offset: 0.35 }, { transform: "translate(0,0) scale(1)" }],
        { duration: fast ? 220 : 380, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      );
    }
    this.ambientPress(1, fast ? 0.5 : 0.35, 0.12);
    this.audio.thunk();
    this.petReact("stroke");
    if (this.passiveSinceStroke >= 1) {
      const p = this.toScreen(this.bbox.r, this.bbox.b - 0.35);
      this.fx.tally(this.passiveSinceStroke, Math.min(this.view.w - 60, p.x + 30), p.y, "#bdf0da");
      this.passiveSinceStroke = 0;
    }
  }

  // ---------- internal particles ----------

  private buildInner(): void {
    this.inner = [];
    if (!this.mask) return;
    const v = this.state.variant[this.squishy.id];
    const add = (kind: Inner["kind"], n: number, r: number) => {
      for (let i = 0; i < n; i++) {
        const p = this.randomInside(0.15);
        this.inner.push({ kind, x: p.x, y: p.y, vx: (Math.random() - 0.5) * 0.1, vy: -0.05 - Math.random() * 0.1, r, respawn: 0 });
      }
    };
    const mat = this.squishy.material;
    // Decorative jelly bubbles stay out of challenges so live targets are unambiguous.
    if ((mat === "jelly" || mat === "slime") && !this.suppressCoins) add("jelly", 5, 5);
    if (mat === "cosmic") add("cosmic", 10, 3);
    const ownLook = !this.temporary || this.state.owned.includes(this.squishy.id);
    if (this.has("glitter") || (v === "glitter" && ownLook)) add("glitter", 16, 8);
    if (v === "legendary" && ownLook) { add("glitter", 12, 7); add("cosmic", 10, 3); }
    if (this.has("liquid")) add("liquid", 18, 6);
    if (this.has("bubbles")) add("pocket", 6, 9);
  }

  private updateInner(dt: number): void {
    // Liquid sloshes opposite the toy's motion via a lagged spring.
    this.body.sample(0, 0, this.samplePt);
    const mvx = (this.samplePt.x - this.innerPrev.x) / Math.max(dt, 1e-3);
    const mvy = (this.samplePt.y - this.innerPrev.y) / Math.max(dt, 1e-3);
    this.innerPrev = { x: this.samplePt.x, y: this.samplePt.y };
    const sl = this.slosh;
    sl.vx += (-mvx * 0.4 - sl.x * 60) * dt - sl.vx * 4 * dt;
    sl.vy += (-mvy * 0.4 - sl.y * 60) * dt - sl.vy * 4 * dt;
    sl.x += sl.vx * dt;
    sl.y += sl.vy * dt;

    const out: InnerDot[] = [];
    const show = !this.inspect || this.state.settings.asmrParticles;
    for (const d of this.inner) {
      if (d.kind === "pocket" && d.respawn > 0) {
        d.respawn -= dt;
        if (d.respawn <= 0) { const p = this.randomInside(0.18); d.x = p.x; d.y = p.y; }
        continue;
      }
      if (d.kind === "jelly" || d.kind === "glitter" || d.kind === "cosmic") {
        d.x += d.vx * dt;
        d.y += d.vy * dt * (d.kind === "jelly" ? 1 : 0.4);
        if (!this.inside(d.x, d.y, 100)) { const p = this.randomInside(0.15); d.x = p.x; d.y = d.kind === "jelly" ? this.bbox.b - 0.2 : p.y; }
      }
      const lx = d.kind === "liquid" ? d.x + sl.x : d.x;
      const ly = d.kind === "liquid" ? d.y + Math.max(0, sl.y) : d.y;
      if (!show) continue;
      const p = this.surface(lx, ly);
      out.push({ x: p.x, y: p.y, r: d.r * (this.view.scale / 200) * this.zoom, kind: d.kind, a: d.kind === "liquid" ? 0.8 : 0.9 });
    }
    this.fx.inner = out;
  }

  /** Instruction cues (drawn above particles): release ring, ready marker, stretch endpoint. */
  private updateCues(): void {
    const cues: typeof this.fx.cues = [];
    const teach = this.suppressCoins || this.state.perfects < 5;
    for (const info of this.pointers.values()) {
      if (info.mode === "hold" && info.fullAt > 0 && teach) {
        const inWindow = practiceHold(this.state) || this.time - info.fullAt <= perfectWindow(this.state);
        if (inWindow) {
          const c = this.toScreen(0, (this.bbox.t + this.bbox.b) / 2);
          cues.push({ kind: "now", x: c.x, y: c.y, r: this.pxScale * 0.95 });
        }
      }
      if (info.mode === "drag" && this.showEndpoint) {
        const e = this.toScreen(info.startX + info.touch.dx, info.startY + info.touch.dy);
        cues.push({ kind: "endpoint", x: e.x, y: e.y });
      }
    }
    if (this.readyCue) {
      const h = this.toScreen(0, this.bbox.t);
      cues.push({ kind: this.readyCue, x: h.x, y: Math.max(40, h.y - 22) });
    }
    this.fx.cues = cues;
  }

  private updateTargets(dt: number): void {
    const out: TargetDot[] = [];
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      t.life -= dt;
      if (t.hit !== undefined && t.hit > 0) t.hit = Math.min(1, t.hit + dt * 5);
      if (t.life <= 0 || (t.hit ?? 0) >= 1) { this.targets.splice(i, 1); continue; }
      const p = this.targetScreen(t);
      out.push({ x: p.x, y: p.y, r: t.r * this.zoom, kind: t.kind, life: t.life, max: t.max, hit: t.hit, style: t.style });
    }
    this.fx.targets = out;
  }

  private expression(): Expression {
    for (const t of this.body.touches.values()) if (t.press > 0.3 || t.weights) return "squeeze";
    if (this.time < this.happyUntil || this.frenzy) return "happy";
    if (this.time >= this.nextBlink) {
      this.blinkUntil = this.time + 0.13;
      this.nextBlink = this.time + 2.5 + Math.random() * 3.5;
    }
    return this.time < this.blinkUntil ? "blink" : "idle";
  }

  private updatePointers(dt: number): void {
    const charge = holdChargeTime(this.state);
    for (const [id, info] of this.pointers) {
      if (info.releaseAt > 0) {
        if (this.time >= info.releaseAt) this.release(id, false);
        continue;
      }
      const held = this.time - info.downAt;
      if (info.mode === "tap" && held > HOLD_AFTER) {
        info.mode = "hold";
        this.audio.tensionStart();
      }
      if (info.mode === "hold") {
        const c = Math.min(1, held / charge);
        info.touch.press = 0.6 + 0.4 * (1 - (1 - c) ** 2);
        if (c >= 1 && info.fullAt === 0 && practiceHold(this.state)) this.say("Let go now!", "#ffe08a", 2.5);
        if (c >= 1 && info.fullAt === 0) {
          info.fullAt = this.time;
          this.vibrate(15);
        }
        const inWindow = info.fullAt > 0 && (practiceHold(this.state) || this.time - info.fullAt <= perfectWindow(this.state));
        this.audio.tensionSet(c, inWindow);
        // Ring sits above the finger so a thumb never covers it.
        const left = inWindow && !practiceHold(this.state) ? 1 - (this.time - info.fullAt) / perfectWindow(this.state) : inWindow ? 1 : 0;
        this.fx.ring(info.screenX, info.screenY - (id === -1 ? 0 : 64), c, inWindow, left);
        // Tremble in the perfect window so "let go now" is visible on the toy itself.
        info.touch.x = inWindow ? info.startX + Math.sin(this.time * 70) * 0.02 : info.startX;
        info.holdTicks += dt * TUNING.holdComboPerSec;
        while (info.holdTicks >= 1) { info.holdTicks -= 1; this.bumpCombo(1); }
      }
    }
    for (let i = this.sideTouches.length - 1; i >= 0; i--) {
      if (this.time >= this.sideTouches[i].until) {
        this.body.touches.delete(this.sideTouches[i].id);
        this.sideTouches.splice(i, 1);
      }
    }
  }

  private updateCombo(dt: number): void {
    if (this.frenzyUntil > 0 && !this.frenzy) {
      this.frenzyUntil = 0;
      this.endFrenzy();
    }
    const floor = ability(this.state, "comboFloor")?.floor ?? 0;
    if (!this.frenzy && this.combo > floor && this.time - this.lastComboAt > comboGrace(this.state)) {
      this.combo = Math.max(floor, this.combo - TUNING.comboDecayPerSec * dt * (1 + this.combo / 60));
    }
    if (this.combo >= 25 && Math.floor(this.combo) % 25 === 0 && this.time - this.lastComboAt < dt * 1.5) this.petReact("combo");
    if (!this.frenzy) this.audio.setIntensity(Math.min(1, this.combo / frenzyAt(this.state)));
  }

  private updateAmbient(): void {
    // Pet poke (Pom).
    const every = pokeEvery(this.state);
    if (every > 0 && !this.inspect && this.time >= this.nextPoke) {
      this.nextPoke = this.time + every;
      this.pokeFromPet();
    }
    // Visible machine work, with passive payouts grouped into one label.
    const rush = live.machineMult > 1;
    if (this.time >= this.nextStroke) {
      this.nextStroke = this.time + (rush ? 0.5 : STROKE_EVERY);
      this.machineStroke(rush);
    }
    // Idle life: a small wiggle and a smile when the player has been still for a while.
    if (this.time - this.lastInputAt > 6 && this.time >= this.nextWiggle && this.body.touches.size === 0) {
      this.nextWiggle = this.time + 7 + Math.random() * 5;
      if (!this.foam) this.body.impulse(0.6);
      this.happyUntil = this.time + 0.5;
    }
    // Memory foam: show when a fully risen squeeze is available.
    const risen = MATERIALS[this.squishy.material].moves.risen > 1 && this.body.maxDisplacement() < 0.05;
    if (risen !== this.wasRisen) {
      this.wasRisen = risen;
      this.els.nameplate.classList.toggle("ready", risen);
    }
  }

  /** Seconds since the player last pressed the toy. */
  get idleSecs(): number {
    return this.pointers.size > 0 ? 0 : this.time - this.lastInputAt;
  }

  /** How long the current press has been held (0 when nothing is pressed). */
  get holdingSecs(): number {
    let most = 0;
    for (const p of this.pointers.values()) most = Math.max(most, this.time - p.downAt);
    return most;
  }

  /** True when a fully risen squeeze is available right now (Perfect Rise). */
  get risen(): boolean {
    return this.wasRisen;
  }

  private updateGolden(): void {
    const btn = this.els.golden;
    if (this.state.expansions < 1 || this.inspect || this.suppressCoins) { btn.hidden = true; return; }
    if (this.goldenUntil === 0 && this.time > this.goldenNext) {
      this.goldenUntil = this.time + 9;
      this.goldenFrom = { x: Math.random() < 0.5 ? -0.1 : 1.1, y: 0.15 + Math.random() * 0.3 };
      btn.hidden = false;
    }
    if (this.goldenUntil > 0) {
      const k = 1 - (this.goldenUntil - this.time) / 9;
      if (k >= 1) { this.goldenUntil = 0; this.goldenNext = this.time + 60 + Math.random() * 60; btn.hidden = true; return; }
      const dir = this.goldenFrom.x < 0 ? 1 : -1;
      const x = (this.goldenFrom.x + dir * k * 1.2) * this.view.w - 36;
      const y = (this.goldenFrom.y + Math.sin(k * 9) * 0.04) * this.view.h;
      btn.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  private claimGolden(): void {
    const now = Date.now();
    const gain = Math.max(perSecond(this.state, now) * 60, perSqueeze(this.state, now) * 80);
    earn(this.state, gain);
    const r = this.els.golden.getBoundingClientRect();
    const s = this.els.stage.getBoundingClientRect();
    const x = r.left - s.left + r.width / 2, y = r.top - s.top + r.height / 2;
    this.fx.burst("coin", x, y, 16, 420, "#f2b542");
    this.fx.tally(gain, x, y - 30, "#ffd34d");
    this.audio.golden();
    this.goldenUntil = 0;
    this.goldenNext = this.time + 60 + Math.random() * 60;
    this.els.golden.hidden = true;
    this.hooks.changed();
  }

  /** A message in the callout slot above the toy, with no other effects. */
  say(text: string, color = "#fff6dc", secs = 1.6): void {
    this.fx.callout(text, this.headSpot.x, this.headSpot.y, color, 22, secs);
  }

  /** Celebrate a reward from outside the stage (wheel, pets). */
  celebrate(text: string, color = "#ffd34d"): void {
    if (!this.foam) this.body.impulse(2);
    this.happyUntil = this.time + 1.2;
    const c = this.toScreen(0, 0);
    this.fx.burst("coin", c.x, c.y, 12, 460, "#f2b542");
    this.fx.callout(text, this.headSpot.x, this.headSpot.y, color, 28, 1.8);
    this.kick(0.3);
  }

  setInspect(on: boolean): void {
    this.inspect = on;
    document.body.classList.toggle("inspect", on);
    document.getElementById("asmrBar")!.hidden = !on;
    this.combo = 0;
    this.audio.musicMuted = on && !this.state.settings.asmrMusic;
    this.showScene();
    requestAnimationFrame(() => this.resize());
  }

  resetCombo(): void {
    this.combo = 0;
    this.frenzyUntil = 0;
    this.perfectStreak = 0;
    document.body.classList.remove("frenzy");
    this.els.petWrap.classList.remove("dance");
    this.audio.frenzy = false;
  }

  start(): void {
    if (this.raf) return;
    this.lastFrame = performance.now();
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (t - this.lastFrame) / 1000);
      this.lastFrame = t;
      this.tick(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.audio.tensionStop();
  }

  /** One frame. Also callable directly so the first frame can be drawn before the loop starts. */
  private readonly meterPace = new MeterPace();

  tick(dt: number): void {
    this.time += dt;
    this.meterPace.tick(dt);
    this.state.playSecs += dt;
    this.updatePointers(dt);
    this.updateCombo(dt);
    if (!this.suppressCoins) {
      const passive = perSecond(this.state, Date.now()) * dt;
      earn(this.state, passive);
      this.passiveSinceStroke += passive;
    }
    this.updateAmbient();
    this.autoSqueeze();
    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, dt * 6);
    this.body.update(this.has("slowMotion") ? dt * 0.5 : dt);
    this.body.compression(this.comp);
    this.fx.update(dt);
    this.updateInner(dt);
    this.updateTargets(dt);
    this.updateCues();
    this.updateGolden();
    this.audio.update();
    this.gold += ((this.frenzy ? 0.6 : 0) - this.gold) * Math.min(1, dt * 4);
    const pressed = this.body.pressAmount;
    this.glow += ((this.has("glow") ? pressed : 0) - this.glow) * Math.min(1, dt * 10);

    // Trauma shake: smooth sines, decays to rest. Moves the view, never the simulation.
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    this.shakeT += dt * 32;
    const shake = this.trauma * this.trauma;
    const sx = shake * 10 * Math.sin(this.shakeT * 1.7);
    const sy = shake * 7 * Math.sin(this.shakeT * 2.3);

    const { cx, dpr } = this.view;
    this.renderer.clear();
    this.renderer.draw(`${this.squishy.id}:${this.expression()}`, this.body.pos, this.comp, (cx + sx) * dpr, (this.originY + sy) * dpr, this.pxScale * dpr, {
      gold: this.gold,
      variant: this.variantMode,
      time: this.time,
      wrinkle: this.squishy.material === "foam" ? 1 : 0,
      colorShift: this.has("colorChange"),
      glow: this.glow,
      light: this.inspect ? this.state.settings.light : 0,
    });
    this.fx.draw();
    this.drawShadow(pressed);

    this.uiTimer += dt;
    if (this.uiTimer > 1 / 15) {
      this.uiTimer = 0;
      this.drawCombo();
    }
  }

  private shadowPt = { x: 0, y: 0 };
  private drawShadow(pressed: number): void {
    const p = this.shadowPt;
    this.body.sample(this.bbox.l, this.bbox.b, p);
    const left = p.x;
    this.body.sample(this.bbox.r, this.bbox.b, p);
    const right = p.x;
    const { cx } = this.view;
    const scale = this.pxScale;
    const w = (right - left) * scale * 0.95;
    const x = cx + ((left + right) / 2) * scale;
    const y = this.originY + this.bbox.b * scale;
    const el = this.els.shadow;
    el.style.transform = `translate(${x - 50}px, ${y - 11}px) scale(${w / 100}, ${Math.max(0.5, w / 300)})`;
    // Pressing pushes the toy into the shelf: a darker, tighter contact shadow sells weight.
    el.style.opacity = String(0.13 + 0.12 * pressed);
  }

  private drawCombo(): void {
    const { combo, comboText, comboMult: multEl, comboFill } = this.els;
    const on = !this.inspect && !this.suppressCoins && (this.combo >= 1 || this.frenzy);
    combo.classList.toggle("on", on);
    if (!on) return;
    if (this.frenzy) {
      combo.dataset.tier = "4";
      comboText.textContent = "SQUISH FRENZY";
      multEl.textContent = `×${frenzyMult(this.state).toFixed(1)}`;
      comboFill.style.transform = `scaleX(${(this.frenzyUntil - this.time) / frenzySecs(this.state)})`;
      return;
    }
    const tier = comboTier(this.combo);
    combo.dataset.tier = String(tier);
    comboText.textContent = `Combo ${Math.floor(this.combo)}`;
    multEl.textContent = `×${comboMult(this.state, this.combo).toFixed(2)}`;
    comboFill.style.transform = `scaleX(${Math.min(1, this.combo / frenzyAt(this.state))})`;
  }
}
