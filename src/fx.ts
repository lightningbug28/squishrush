// Pooled particles, a single combined payout tally, one milestone callout slot and the hold ring.
// Payouts are kept off the face: the tally sits to the side and milestones sit above the head.
import type { Material } from "./data.ts";
import { fmt } from "./format.ts";

type Kind = Material["particle"] | "coin" | "spark";

interface P {
  alive: boolean;
  kind: Kind;
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number; rot: number; vr: number;
  color: string;
}

interface Label {
  text: string;
  x: number; y: number;
  life: number; max: number; size: number; color: string;
  pop: number; // 0..1 overshoot pulse
  rise: number;
}

/** Particles inside the toy (glitter, liquid, air pockets, jelly bubbles, cosmic twinkles). */
export interface InnerDot { x: number; y: number; r: number; kind: "glitter" | "liquid" | "pocket" | "jelly" | "cosmic"; a: number }
/** Interactive targets drawn on the stage (bubbles to pop, stretch rings, mini squishies). */
export interface TargetDot { x: number; y: number; r: number; kind: "bubble" | "ring" | "mini"; life: number; max?: number; hit?: number; style?: "gold" | "decoy" | "next" }
/** Instruction cues drawn above everything else (release-now ring, ready marker, stretch endpoint). */
export interface Cue { kind: "now" | "ready" | "wait" | "endpoint"; x: number; y: number; r?: number }

const MAX_P = 140;
const TALLY_GAP = 0.6; // seconds: payouts closer than this merge into one rising total

let calloutUntil = 0;
/** True while a big canvas callout ("Perfect!", "Mastery 1!") is on screen: toasts wait for it. */
export const calloutShowing = () => performance.now() < calloutUntil;

export class Fx {
  private g: CanvasRenderingContext2D;
  private ps: P[] = Array.from({ length: MAX_P }, () => ({ alive: false, kind: "spark", x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, rot: 0, vr: 0, color: "" }));
  private tallyLabel: Label | null = null;
  private tallySum = 0;
  private tallyAge = 0;
  private calloutLabel: Label | null = null;
  private ringState: { x: number; y: number; progress: number; perfect: boolean; left: number; t: number } | null = null;
  coinImg: HTMLImageElement | null = null;
  miniImg: HTMLImageElement | null = null;
  inner: InnerDot[] = [];
  targets: TargetDot[] = [];
  cues: Cue[] = [];
  private clock = 0;
  dpr = 1;
  /** Scales particle counts (reduced-effects mode lowers it). */
  density = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext("2d")!;
  }

  resize(w: number, h: number, dpr: number): void {
    this.canvas.width = w;
    this.canvas.height = h;
    this.dpr = dpr;
  }

  burst(kind: Kind, x: number, y: number, count: number, speed: number, color: string, up = 0.6, awayX = 0): void {
    const n = Math.round(count * this.density);
    for (let i = 0; i < n; i++) {
      const p = this.ps.find((q) => !q.alive);
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      p.alive = true;
      p.kind = kind;
      p.x = x; p.y = y;
      p.vx = Math.cos(a) * v + awayX * speed * 0.6;
      p.vy = Math.sin(a) * v - speed * up;
      p.max = p.life = 0.55 + Math.random() * 0.45;
      p.size = (kind === "coin" ? 12 : 6) * (0.7 + Math.random() * 0.6);
      p.rot = Math.random() * 6;
      p.vr = (Math.random() - 0.5) * 8;
      p.color = color;
    }
  }

  /** Adds to the running payout total beside the toy. Rapid payouts read as one climbing number. */
  tally(amount: number, x: number, y: number, color = "#fff6dc"): void {
    if (this.tallyLabel && this.tallyAge < TALLY_GAP) {
      this.tallySum += amount;
      const t = this.tallyLabel;
      t.text = `+${fmt(this.tallySum)}`;
      t.life = t.max;
      t.pop = 1;
      t.color = color;
      t.size = Math.min(34, t.size + 0.35);
    } else {
      this.tallySum = amount;
      this.tallyLabel = { text: `+${fmt(amount)}`, x, y, life: 1, max: 1, size: 22, color, pop: 1, rise: 0 };
    }
    this.tallyAge = 0;
  }

  /** A milestone message in the fixed slot above the toy. Newer replaces older. */
  callout(text: string, x: number, y: number, color: string, size = 26, secs = 1.4): void {
    calloutUntil = performance.now() + secs * 1000;
    ({ x, y } = this.clearOfHud(text, x, y, size));
    this.calloutLabel = { text, x, y, life: secs, max: secs, size, color, pop: 1, rise: 0 };
  }

  /**
   * HUD cards (goal card, nameplate) sit above this canvas, so slide a callout sideways, or
   * below, until its text no longer runs under any element marked data-callout-avoid.
   */
  private clearOfHud(text: string, x: number, y: number, size: number): { x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    if (!box.width) return { x, y };
    const g = this.g;
    g.font = `800 ${Math.round(size * 1.28)}px "Nunito Variable", "Nunito", system-ui, sans-serif`;
    const room = box.width * 0.6;
    const w = Math.min(room, g.measureText(text).width) / 2 + 8, h = size * 0.8;
    const cw = box.width;
    for (const el of document.querySelectorAll<HTMLElement>("[data-callout-avoid]")) {
      const r = el.getBoundingClientRect();
      if (!r.width || el.offsetParent === null) continue;
      const L = r.left - box.left, R = r.right - box.left, T = r.top - box.top, B = r.bottom - box.top;
      if (x + w < L || x - w > R || y + h < T || y - h > B) continue;
      if (R + w <= cw - 4 && x >= (L + R) / 2) x = R + w;
      else if (L - w >= 4 && x < (L + R) / 2) x = L - w;
      else if (R + w <= cw - 4) x = R + w;
      else y = B + h;
    }
    return { x, y };
  }

  /** left: share of the perfect window still open (0..1), drawn as a draining gold band. */
  ring(x: number, y: number, progress: number, perfect: boolean, left = 0): void {
    this.ringState = { x, y, progress, perfect, left, t: (this.ringState?.t ?? 0) + 1 };
  }

  clearRing(): void {
    this.ringState = null;
  }

  update(dt: number): void {
    this.clock += dt;
    for (const p of this.ps) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) { p.alive = false; continue; }
      p.vy += 900 * dt * (p.kind === "bubble" ? -0.15 : 1);
      p.vx *= 1 - 1.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    this.tallyAge += dt;
    for (const l of [this.tallyLabel, this.calloutLabel]) {
      if (!l) continue;
      l.life -= dt;
      l.pop = Math.max(0, l.pop - dt * 6);
      l.rise += dt * (l === this.tallyLabel ? 14 : 6);
    }
    if (this.tallyLabel && this.tallyLabel.life <= 0) this.tallyLabel = null;
    if (this.calloutLabel && this.calloutLabel.life <= 0) this.calloutLabel = null;
  }

  private drawLabel(l: Label): void {
    const g = this.g;
    const k = l.life / l.max;
    g.globalAlpha = Math.min(1, k * 4);
    // Back-out overshoot on each pop: quick swell, settle.
    const s = 1 + 0.28 * l.pop * l.pop;
    g.font = `800 ${Math.round(l.size * s)}px "Nunito Variable", "Nunito", system-ui, sans-serif`;
    // Phones: long callouts shrink to fit between the menu buttons.
    const room = (this.canvas.width / this.dpr) * 0.6, wide = g.measureText(l.text).width;
    if (wide > room) g.font = g.font.replace(/[\d.]+px/, `${Math.floor((l.size * s * room) / wide)}px`);
    g.lineWidth = Math.max(3, l.size * 0.2);
    g.strokeStyle = "#4a1526";
    g.strokeText(l.text, l.x, l.y - l.rise);
    g.fillStyle = l.color;
    g.fillText(l.text, l.x, l.y - l.rise);
  }

  private drawInner(): void {
    const g = this.g;
    const t = this.clock;
    for (const p of this.inner) {
      g.globalAlpha = p.a;
      switch (p.kind) {
        case "glitter": {
          // Twinkling four-point flakes: size pulses so they catch the light as the toy moves.
          const s = p.r * (0.6 + 0.4 * Math.sin(t * 6 + p.x * 0.3));
          g.fillStyle = "#fff6d6";
          g.beginPath();
          g.moveTo(p.x, p.y - s); g.lineTo(p.x + s * 0.3, p.y); g.lineTo(p.x, p.y + s); g.lineTo(p.x - s * 0.3, p.y); g.closePath();
          g.moveTo(p.x - s, p.y); g.lineTo(p.x, p.y + s * 0.3); g.lineTo(p.x + s, p.y); g.lineTo(p.x, p.y - s * 0.3); g.closePath();
          g.fill();
          break;
        }
        case "liquid":
          g.fillStyle = "rgba(120, 190, 235, 0.55)";
          g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
          break;
        case "pocket":
        case "jelly":
          g.strokeStyle = p.kind === "pocket" ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.55)";
          g.lineWidth = 1.6;
          g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.stroke();
          g.fillStyle = "rgba(255,255,255,0.5)";
          g.beginPath(); g.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.22, 0, Math.PI * 2); g.fill();
          break;
        case "cosmic":
          g.fillStyle = "#fff3b8";
          g.beginPath(); g.arc(p.x, p.y, p.r * (0.5 + 0.5 * Math.sin(t * 3 + p.y)), 0, Math.PI * 2); g.fill();
          break;
      }
    }
    g.globalAlpha = 1;
  }

  private drawTargets(): void {
    const g = this.g;
    const t = this.clock;
    for (const o of this.targets) {
      // Fade out over the last 30% of life; a hit plays a quick pop (scale up + fade).
      const fade = Math.min(1, o.life / 0.3);
      const hit = o.hit ?? 0;
      g.globalAlpha = fade * (1 - hit);
      const r = o.r * (1 + hit * 0.6);
      switch (o.kind) {
        case "bubble":
          g.fillStyle = o.style === "gold" ? "rgba(255, 214, 102, 0.6)" : o.style === "decoy" ? "rgba(240, 96, 96, 0.5)" : "rgba(190, 235, 255, 0.45)";
          g.strokeStyle = o.style === "gold" ? "#b07a10" : o.style === "decoy" ? "#9c2b2b" : "#2f6f9f";
          g.lineWidth = 4; // thick rim: live targets never look like decorative bubbles
          g.beginPath(); g.arc(o.x, o.y, r, 0, Math.PI * 2); g.fill(); g.stroke();
          if (o.style === "decoy" && !hit) {
            // A cross marks "don't pop" for players who can't tell red from blue.
            const c = r * 0.38;
            g.strokeStyle = "#ffffff";
            g.lineWidth = 3;
            g.beginPath(); g.moveTo(o.x - c, o.y - c); g.lineTo(o.x + c, o.y + c); g.moveTo(o.x + c, o.y - c); g.lineTo(o.x - c, o.y + c); g.stroke();
          }
          if (o.max && !hit) {
            // Lifespan ring shrinks as the bubble is about to fade.
            g.strokeStyle = "#ffffff";
            g.lineWidth = 3;
            g.beginPath(); g.arc(o.x, o.y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (o.life / o.max)); g.stroke();
          }
          g.fillStyle = "rgba(255,255,255,0.85)";
          g.beginPath(); g.arc(o.x - r * 0.35, o.y - r * 0.35, r * 0.2, 0, Math.PI * 2); g.fill();
          break;
        case "ring": {
          if (o.style === "next") g.globalAlpha *= 0.35; // upcoming ring of a sequence: preview only
          const pulse = o.style === "next" ? 1 : 1 + 0.06 * Math.sin(t * 6);
          g.strokeStyle = "#ef7f9c";
          g.lineWidth = 4;
          g.setLineDash([8, 6]);
          g.beginPath(); g.arc(o.x, o.y, r * pulse, 0, Math.PI * 2); g.stroke();
          g.setLineDash([]);
          g.fillStyle = "rgba(239,127,156,0.18)";
          g.beginPath(); g.arc(o.x, o.y, r * 0.35, 0, Math.PI * 2); g.fill();
          break;
        }
        case "mini":
          if (this.miniImg?.complete) {
            const squash = hit > 0 ? 1 - hit * 0.4 : 1 + 0.04 * Math.sin(t * 4 + o.x);
            const w = r * 2 / Math.sqrt(squash);
            const h = r * 2 * squash;
            g.drawImage(this.miniImg, o.x - w / 2, o.y + r - h, w, h);
          }
          break;
      }
    }
    g.globalAlpha = 1;
  }

  draw(): void {
    const g = this.g;
    const d = this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(d, 0, 0, d, 0, 0);
    this.drawInner();
    this.drawTargets();
    for (const p of this.ps) {
      if (!p.alive) continue;
      g.globalAlpha = Math.min(1, p.life / (p.max * 0.4));
      g.setTransform(d, 0, 0, d, p.x * d, p.y * d);
      g.rotate(p.rot);
      const s = p.size;
      g.fillStyle = p.color;
      g.strokeStyle = p.color;
      switch (p.kind) {
        case "coin":
          if (this.coinImg?.complete) g.drawImage(this.coinImg, -s, -s, s * 2, s * 2);
          else { g.beginPath(); g.arc(0, 0, s, 0, Math.PI * 2); g.fill(); }
          break;
        case "heart":
          g.beginPath();
          g.moveTo(0, s * 0.6);
          g.bezierCurveTo(-s * 1.2, -s * 0.2, -s * 0.5, -s * 1.1, 0, -s * 0.35);
          g.bezierCurveTo(s * 0.5, -s * 1.1, s * 1.2, -s * 0.2, 0, s * 0.6);
          g.fill();
          break;
        case "bubble":
          g.lineWidth = 1.6;
          g.beginPath(); g.arc(0, 0, s * 0.8, 0, Math.PI * 2); g.stroke();
          break;
        case "drop":
          g.beginPath();
          g.moveTo(0, -s);
          g.quadraticCurveTo(s * 0.8, s * 0.2, 0, s * 0.7);
          g.quadraticCurveTo(-s * 0.8, s * 0.2, 0, -s);
          g.fill();
          break;
        case "star":
        case "spark":
          g.beginPath();
          for (let i = 0; i < 4; i++) {
            g.rotate(Math.PI / 4);
            g.lineTo(0, -s);
            g.rotate(Math.PI / 4);
            g.lineTo(0, -s * 0.35);
          }
          g.closePath();
          g.fill();
          break;
      }
    }
    g.setTransform(d, 0, 0, d, 0, 0);

    const r = this.ringState;
    if (r) {
      const R = 30;
      g.globalAlpha = 1;
      g.lineCap = "round";
      g.lineWidth = 7;
      g.strokeStyle = "rgba(75,58,70,0.25)";
      g.beginPath(); g.arc(r.x, r.y, R, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = r.perfect ? "#ffc93c" : "#ffffff";
      g.lineWidth = r.perfect ? 8 + Math.sin(r.t * 0.5) * 1.5 : 6;
      g.beginPath(); g.arc(r.x, r.y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * r.progress); g.stroke();
      if (r.perfect && r.left > 0) {
        // The perfect window drains clockwise: let go before the gold band runs out.
        g.strokeStyle = "#ff9d2e";
        g.lineWidth = 5;
        g.beginPath(); g.arc(r.x, r.y, R + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * r.left); g.stroke();
      }
      if (r.perfect) {
        g.font = `900 15px "Nunito Variable", "Nunito", system-ui, sans-serif`;
        g.fillStyle = "#4b3a46";
        g.fillText("NOW", r.x, r.y + 1);
      }
    }

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    if (this.tallyLabel) this.drawLabel(this.tallyLabel);
    if (this.calloutLabel) this.drawLabel(this.calloutLabel);
    this.drawCues();
    g.globalAlpha = 1;
  }

  private drawCues(): void {
    const g = this.g;
    const t = this.clock;
    for (const c of this.cues) {
      g.globalAlpha = 1;
      g.lineCap = "round";
      switch (c.kind) {
        case "now": {
          const r = (c.r ?? 60) * (1 + 0.05 * Math.sin(t * 14));
          g.strokeStyle = "#ffc93c";
          g.lineWidth = 6;
          g.beginPath(); g.arc(c.x, c.y, r, 0, Math.PI * 2); g.stroke();
          g.font = '900 22px "Nunito Variable", "Nunito", system-ui, sans-serif';
          g.lineWidth = 5; g.strokeStyle = "#4b3a46"; g.strokeText("LET GO!", c.x, c.y - r - 16);
          g.fillStyle = "#ffe08a"; g.fillText("LET GO!", c.x, c.y - r - 16);
          break;
        }
        case "ready":
        case "wait": {
          const ready = c.kind === "ready";
          const r = 16 + (ready ? 2 * Math.sin(t * 10) : 0);
          g.fillStyle = ready ? "#ffc93c" : "rgba(75,58,70,0.35)";
          g.beginPath(); g.arc(c.x, c.y, r, 0, Math.PI * 2); g.fill();
          g.font = '900 13px "Nunito Variable", "Nunito", system-ui, sans-serif';
          g.fillStyle = ready ? "#4b3a46" : "#ffffff";
          g.fillText(ready ? "TAP" : "WAIT", c.x, c.y + 1);
          break;
        }
        case "endpoint":
          g.fillStyle = "#ef7f9c";
          g.strokeStyle = "#ffffff";
          g.lineWidth = 3;
          g.beginPath(); g.arc(c.x, c.y, 8, 0, Math.PI * 2); g.fill(); g.stroke();
          break;
      }
    }
    g.globalAlpha = 1;
  }
}
