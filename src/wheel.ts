// Squish Wheel and egg hatching views. The economy decides outcomes; these only present them.
import type { AudioEngine } from "./audio.ts";
import { PET_BY_ID, RARITIES, RARITY_ORDER, WHEEL, type PetId, type Rarity } from "./data.ts";
import { sliceAngles } from "./economy.ts";

const SVG = "http://www.w3.org/2000/svg";
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function arc(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const p = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return `${cx + r * Math.cos(rad)} ${cy + r * Math.sin(rad)}`;
  };
  return `M ${cx} ${cy} L ${p(a0)} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${p(a1)} Z`;
}

export class WheelView {
  private rotor: SVGGElement;
  private angle = 0;
  spinning = false;

  constructor(host: HTMLElement, private audio: AudioEngine) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 300 300");
    svg.setAttribute("class", "wheel-svg");
    svg.setAttribute("aria-hidden", "true");
    this.rotor = document.createElementNS(SVG, "g");
    this.rotor.setAttribute("class", "wheel-rotor");
    for (const { start, end, slice } of sliceAngles()) {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", arc(150, 150, 140, start, end));
      path.setAttribute("fill", slice.color);
      path.setAttribute("stroke", "#fffaf6");
      path.setAttribute("stroke-width", "3");
      path.dataset.slice = slice.id;
      this.rotor.append(path);
      const mid = (start + end) / 2;
      const label = document.createElementNS(SVG, "text");
      label.setAttribute("x", "150");
      label.setAttribute("y", "40");
      label.setAttribute("transform", `rotate(${mid} 150 150) rotate(90 150 40)`);
      label.setAttribute("text-anchor", "start");
      label.setAttribute("dominant-baseline", "middle");
      label.setAttribute("class", "wheel-label");
      label.textContent = slice.label;
      const span = end - start;
      label.setAttribute("font-size", span < 20 ? "10" : "12.5");
      this.rotor.append(label);
    }
    const rim = document.createElementNS(SVG, "circle");
    rim.setAttribute("cx", "150"); rim.setAttribute("cy", "150"); rim.setAttribute("r", "141");
    rim.setAttribute("fill", "none"); rim.setAttribute("stroke", "#4b3a46"); rim.setAttribute("stroke-width", "4");
    const hub = document.createElementNS(SVG, "circle");
    hub.setAttribute("cx", "150"); hub.setAttribute("cy", "150"); hub.setAttribute("r", "22");
    hub.setAttribute("fill", "#fffaf6"); hub.setAttribute("stroke", "#4b3a46"); hub.setAttribute("stroke-width", "4");
    const pointer = document.createElementNS(SVG, "path");
    pointer.setAttribute("d", "M 150 26 L 136 0 L 164 0 Z");
    pointer.setAttribute("fill", "#ef7f9c");
    pointer.setAttribute("stroke", "#4b3a46");
    pointer.setAttribute("stroke-width", "3");
    pointer.setAttribute("stroke-linejoin", "round");
    pointer.setAttribute("class", "wheel-pointer");
    svg.append(this.rotor, rim, hub, pointer);
    host.replaceChildren(svg);
  }

  /** Spins so slice `index` stops under the pointer. Strong ease-out; ticks on each slice boundary. */
  private skipRequested = false;

  /** Jump to the result (offered after the first few spins). */
  skip(): void {
    this.skipRequested = true;
  }

  animateTo(index: number, ms: number): Promise<void> {
    const slices = sliceAngles();
    const { start, end } = slices[index];
    const width = end - start;
    const landing = start + width * (0.2 + Math.random() * 0.6);
    const current = ((this.angle % 360) + 360) % 360;
    const target = this.angle + (360 - current) + 360 * 5 + (360 - landing);
    const from = this.angle;
    const duration = reduceMotion() ? Math.min(ms, 1000) : ms;
    this.skipRequested = false;
    const t0 = performance.now();
    let lastSlice = -1;
    this.spinning = true;
    this.rotor.querySelectorAll(".win").forEach((p) => p.classList.remove("win"));
    this.audio.whoosh();
    return new Promise((resolve) => {
      const frame = (now: number) => {
        const t = this.skipRequested ? 1 : Math.min(1, (now - t0) / duration);
        const eased = 1 - (1 - t) ** 4; // quartic ease-out: fast start, long satisfying settle
        this.angle = from + (target - from) * eased;
        this.rotor.style.transform = `rotate(${this.angle}deg)`;
        const under = (360 - (((this.angle % 360) + 360) % 360)) % 360;
        const s = slices.findIndex((x) => under >= x.start && under < x.end);
        if (s !== lastSlice) {
          if (lastSlice !== -1) this.audio.tick(t);
          lastSlice = s;
        }
        if (t < 1) requestAnimationFrame(frame);
        else {
          this.spinning = false;
          this.rotor.querySelector(`[data-slice="${WHEEL[index].id}"]`)?.classList.add("win");
          resolve();
        }
      };
      requestAnimationFrame(frame);
    });
  }
}

export function oddsText(): string {
  const total = WHEEL.reduce((a, w) => a + w.weight, 0);
  return WHEEL.map((w) => `${w.label} ${Math.round((w.weight / total) * 100)}%`).join(" · ");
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
