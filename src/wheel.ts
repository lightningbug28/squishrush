// Squish Wheel and egg hatching views. The economy decides outcomes; these only present them.
import type { AudioEngine } from "./audio.ts";
import { PET_BY_ID, RARITIES, RARITY_ORDER, WHEEL, WHEEL_BIG, WHEEL_PITY, type PetId, type Rarity } from "./data.ts";
import { sliceAngles } from "./economy.ts";

const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const mod360 = (a: number) => ((a % 360) + 360) % 360;

const INK = "#4a2340";
/** Disc radius; the rim is drawn outside it. */
const R = 126;
const TURNS = 4;
/** Degrees kept clear of both edges of a slice, the same for every prize: no staged near misses. */
const EDGE = 6;
/** The pointer rides up on a peg over this many degrees and snaps back as the next slice starts. */
const PEG_REACH = 5;
const PEG_PUSH = 24;

const at = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
};
const wedge = (a0: number, a1: number) => `M0 0L${at(a0, R)}A${R} ${R} 0 0 1 ${at(a1, R)}Z`;

function layer(cls: string, body: string): string {
  return `<svg class="${cls}" viewBox="-160 -172 320 366" aria-hidden="true">${body}</svg>`;
}

export class WheelView {
  private rotor: SVGSVGElement;
  private pointer: SVGGElement;
  private angle = 0;
  private slices = sliceAngles();
  private skipNow: (() => void) | null = null;

  get spinning(): boolean { return this.skipNow !== null; }

  constructor(private host: HTMLElement, private audio: AudioEngine) {
    const total = WHEEL.reduce((n, w) => n + w.weight, 0);
    const wedges = this.slices.map(({ start, end, slice }) => {
      const size = end - start < 30 ? 32 : 42;
      return `<g class="slice" data-slice="${slice.id}">
        <path d="${wedge(start, end)}" fill="${slice.color}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
        <g transform="rotate(${(start + end) / 2})">
          <g class="prize"><image href="assets/${slice.icon}.webp" x="${-size / 2}" y="${-(size < 40 ? 96 : 92) - size / 2}" width="${size}" height="${size}"/></g>
          <text y="${size < 40 ? -60 : -54}" text-anchor="middle" dominant-baseline="middle" data-mid="${(start + end) / 2}">${Math.round((slice.weight / total) * 100)}%</text>
        </g></g>`;
    }).join("");
    const pegs = this.slices.map(({ start }) => {
      const [x, y] = at(start, R - 6).split(" ");
      return `<circle cx="${x}" cy="${y}" r="5" fill="#fff8ee" stroke="${INK}" stroke-width="2.5"/>`;
    }).join("");
    const bulbs = Array.from({ length: 16 }, (_, i) => {
      const [x, y] = at((i + 0.5) * 22.5, 139).split(" ");
      return `<circle class="bulb" cx="${x}" cy="${y}" r="4.5"/>`;
    }).join("");
    host.innerHTML =
      // Stand, then the rim: a thick ring with a darker underside.
      layer("wheel-back", `
        <ellipse cx="0" cy="184" rx="104" ry="8" fill="${INK}" opacity="0.16"/>
        <path d="M-58 112L-92 178H92L58 112Z" fill="#8f5fd7" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
        <path d="M-84 163L-92 178H92L84 163Z" fill="#6a40ad" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
        <circle cy="7" r="151" fill="#b8740c" stroke="${INK}" stroke-width="4"/>
        <circle r="151" fill="#ffc629" stroke="${INK}" stroke-width="4"/>
        <path d="M${at(290, 145.5)}A145.5 145.5 0 0 1 ${at(350, 145.5)}" fill="none" stroke="#fff0b8" stroke-width="4" stroke-linecap="round"/>
        ${bulbs}<circle r="${R + 2}" fill="${INK}"/>`)
      + layer("wheel-rotor", wedges + pegs)
      // Fixed light: the rim's shadow on the disc, a hub, and the pointer on its spring.
      + layer("wheel-front", `
        <path d="M${at(270, R)}A${R} ${R} 0 0 1 ${at(90, R)}A${R} ${R - 11} 0 0 0 ${at(270, R)}Z" fill="${INK}" opacity="0.2"/>
        <circle cy="4" r="27" fill="${INK}" opacity="0.25"/>
        <circle r="26" fill="#fff8ee" stroke="${INK}" stroke-width="4"/>
        <path d="M-22 7A23 23 0 0 0 22 7A26 26 0 0 1 -22 7Z" fill="#e6cfbd"/>
        <image href="assets/ui_paw.webp" x="-16" y="-17" width="32" height="32"/>
        <g class="wheel-pointer">
          <path d="M-15 -152Q-15 -168 0 -168Q15 -168 15 -152Q13 -134 0 -113Q-13 -134 -15 -152Z" fill="#e2475f" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
          <path d="M3 -166Q15 -165 13 -150Q11 -135 2 -121Q7 -142 3 -166Z" fill="#b22d49"/>
          <circle cy="-151" r="5.5" fill="#fff8ee" stroke="${INK}" stroke-width="3"/>
        </g>`);
    this.rotor = host.querySelector(".wheel-rotor")!;
    this.uprightLabels();
    this.pointer = host.querySelector(".wheel-pointer")!;
  }

  /** Finish the spin right away. */
  skip(): void { this.skipNow?.(); }

  /** Percent labels counter-rotate so they always read upright, wherever the slice is. */
  private uprightLabels(): void {
    for (const el of this.rotor.querySelectorAll<SVGTextElement>("text[data-mid]")) {
      el.setAttribute("transform", `rotate(${-(Number(el.dataset.mid) + this.angle)} 0 ${el.getAttribute("y")})`);
    }
  }

  /** Clears the last win. */
  reset(): void {
    this.host.classList.remove("won");
    this.host.querySelector(".slice.win")?.classList.remove("win");
  }

  /** The prize picture on the winning slice (the reward card grows out of it). */
  get winIcon(): Element | null { return this.host.querySelector(".slice.win image"); }

  /** Spins so slice `index` stops under the pointer. Each slice edge clicks and flicks the pointer. */
  animateTo(index: number, ms: number): Promise<void> {
    const { start, end } = this.slices[index];
    const landing = start + EDGE + Math.random() * (end - start - 2 * EDGE);
    const calm = reduceMotion();
    let from = this.angle;
    let target = from + 360 * (calm ? 1 : TURNS) + mod360(-landing - from);
    let duration = calm ? 900 : ms;
    let t0 = performance.now();
    let last = t0;
    let flick = 0, flickV = 0; // pointer deflection (degrees) and its speed
    this.reset();
    this.audio.whoosh();
    return new Promise((resolve) => {
      let done = false;
      this.skipNow = () => {
        from = this.angle;
        target = from + mod360(target - from);
        duration = 220;
        t0 = performance.now();
      };
      const frame = (now: number) => {
        const dt = Math.min(0.032, Math.max(0, now - last) / 1000);
        last = now;
        const t = Math.min(1, Math.max(0, now - t0) / duration);
        const prev = this.angle;
        this.angle = from + (target - from) * (1 - (1 - t) ** 3);
        this.rotor.style.transform = `rotate(${this.angle}deg)`;
        this.uprightLabels();

        // Pegs: how far until the next one slips past the pointer, and whether one just did.
        let passed = false, push = 0;
        for (const s of this.slices) {
          const a = mod360(s.start + this.angle);
          if (a < this.angle - prev) passed = true;
          const left = 360 - a;
          if (left < PEG_REACH) push = PEG_PUSH * (1 - left / PEG_REACH);
        }
        if (passed) this.audio.tick(t);
        if (!calm) {
          if (passed) { flick = Math.max(flick, PEG_PUSH); flickV = 0; }
          flickV += (-flick * 900 - flickV * 20) * dt;
          flick += flickV * dt;
          if (push > flick) { flick = push; flickV = 0; }
          this.pointer.style.transform = `rotate(${-flick}deg)`;
        }

        if (t >= 1 && !done) {
          done = true;
          this.skipNow = null;
          this.angle = mod360(this.angle);
          this.host.querySelector(`[data-slice="${WHEEL[index].id}"]`)!.classList.add("win");
          this.host.classList.add("won");
          resolve();
        }
        // Keep going until the pointer has settled, unless the next spin has taken over.
        if (!done || (!this.spinning && (Math.abs(flick) > 0.1 || Math.abs(flickV) > 1))) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }
}

/** How many spins until the guaranteed big prize, for the line under the wheel. */
export function pityLine(dry: number): string {
  const left = Math.max(1, WHEEL_PITY - dry);
  return left === 1 ? "Next spin: a pet egg, variant or jackpot for sure!" : `Pet egg, variant or jackpot guaranteed within ${left} spins.`;
}

/** Every prize with its normal per-spin chance, plus the guarantee and what it does to the long-run odds. */
export function oddsList(): string {
  const total = WHEEL.reduce((a, w) => a + w.weight, 0);
  // Long-run share of big prizes with the guarantee: 1 / expected spins between them.
  const p = WHEEL.filter((w) => WHEEL_BIG.includes(w.id)).reduce((a, w) => a + w.weight, 0) / total;
  const longRun = Math.round((p / (1 - (1 - p) ** WHEEL_PITY)) * 100);
  return [...WHEEL].sort((a, b) => b.weight - a.weight)
    .map((w) => `<li><img src="assets/${w.icon}.webp" alt="" width="24" height="24"><span>${w.label}</span><b>${Math.round((w.weight / total) * 100)}%</b></li>`).join("")
    + `<li class="pity"><span>A pet egg, variant or jackpot is guaranteed at least once every ${WHEEL_PITY} spins, so over many spins they land about ${longRun}% of the time.</span></li>`;
}

/** Egg hatch: tap three times to crack, then the pet pops out with a rarity-scaled reveal. */
export function hatchSequence(
  els: { egg: HTMLButtonElement; stage: HTMLElement; result: HTMLElement },
  audio: AudioEngine,
  pet: PetId,
  rarity: Rarity,
  level: number,
  isNew: boolean,
): Promise<void> {
  const { egg, stage, result } = els;
  const info = RARITIES[rarity];
  egg.hidden = false;
  egg.dataset.cracks = "0";
  egg.style.setProperty("--egg", info.color);
  result.hidden = true;
  stage.dataset.rarity = rarity;
  egg.focus();
  return new Promise((resolve) => {
    let cracks = 0;
    const hit = () => {
      cracks += 1;
      egg.dataset.cracks = String(cracks);
      audio.crack();
      if (!reduceMotion()) {
        egg.animate(
          [{ transform: "rotate(0)" }, { transform: "rotate(-12deg) scale(1.04, 0.96)" }, { transform: "rotate(9deg)" }, { transform: "rotate(0)" }],
          { duration: 320, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
        );
      }
      if (cracks < 3) return;
      egg.removeEventListener("click", hit);
      setTimeout(() => {
        egg.hidden = true;
        const p = PET_BY_ID[pet];
        result.hidden = false;
        result.innerHTML = `
          <span class="rarity" style="background:${info.color};color:${info.ink}">${info.name}</span>
          <img src="assets/pet_${pet}.webp" alt="" width="150" height="150">
          <h3>${isNew ? "New pet!" : `${p.name} leveled up!`}</h3>
          <p><b>${p.name}</b> · Lv ${level}</p>
          <p>${p.describe(level)}</p>`;
        audio.reveal(RARITY_ORDER.indexOf(rarity));
        resolve();
      }, 180);
    };
    egg.addEventListener("click", hit);
  });
}
