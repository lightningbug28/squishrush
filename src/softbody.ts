// Damped spring mesh. Each vertex chases a target (rest pose transformed by the player's
// touch), with neighbour coupling so wobbles travel across the surface.
// Local space: x,y in [-1, 1], y down, matching the texture square.
import type { Material } from "./data.ts";

export const GRID = 13; // 12×12 cells
const STEP = 1 / 240; // fixed substep → identical feel at 60, 120 and 144 Hz
const MAX_DISP = 0.9;

export interface Touch {
  x: number;
  y: number;
  /** 0..1 how hard this touch presses (drives squash + dent). */
  press: number;
  /** Drag offset in local units, applied through `weights`. */
  dx: number;
  dy: number;
  weights: Float32Array | null;
}

export class SoftBody {
  readonly rest = new Float32Array(GRID * GRID * 2);
  readonly pos = new Float32Array(GRID * GRID * 2);
  private readonly vel = new Float32Array(GRID * GRID * 2);
  private readonly target = new Float32Array(GRID * GRID * 2);
  private readonly loose = new Float32Array(GRID * GRID);
  private acc = 0;
  private time = 0;
  readonly touches = new Map<number, Touch>();
  /** Bottom of the toy in local space; squash pivots here so it stays grounded. */
  pivotY = 0.85;
  stiffnessMult = 1;
  /** Frozen time remaining (hit-stop). */
  freeze = 0;
  /** Lab / ASMR tuning: dent depth, extra squash and edge bulge. */
  dentDepth = 0.3;
  squashMult = 1;
  bulge = 0.07;
  /** Visual scale (giant squishy event). */
  scale = 1;

  material!: Material;

  constructor(material: Material) {
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const k = (j * GRID + i) * 2;
        this.rest[k] = (i / (GRID - 1)) * 2 - 1;
        this.rest[k + 1] = (j / (GRID - 1)) * 2 - 1;
      }
    }
    this.pos.set(this.rest);
    this.setMaterial(material);
  }

  setMaterial(m: Material): void {
    this.material = m;
    for (let v = 0; v < GRID * GRID; v++) {
      const h = Math.max(0, (this.pivotY - this.rest[v * 2 + 1]) / 2);
      this.loose[v] = 1 / (1 + m.topLoose * h * 2);
    }
  }

  /** Current overall compression 0..1 from all pressing touches. */
  get pressAmount(): number {
    let p = 0;
    for (const t of this.touches.values()) p = Math.max(p, t.press);
    return p;
  }

  get isPressed(): boolean {
    for (const t of this.touches.values()) if (t.press > 0.01 || t.weights) return true;
    return false;
  }

  /** Largest vertex displacement from rest; ~0 when the toy has fully recovered. */
  maxDisplacement(): number {
    let m = 0;
    for (let k = 0; k < this.pos.length; k += 2) {
      const dx = this.pos[k] - this.rest[k];
      const dy = this.pos[k + 1] - this.rest[k + 1];
      m = Math.max(m, dx * dx + dy * dy);
    }
    return Math.sqrt(m);
  }

  /** Gaussian weights around a grab point, used for stretch. */
  grabWeights(x: number, y: number, radius = 0.45): Float32Array {
    const w = new Float32Array(GRID * GRID);
    for (let v = 0; v < GRID * GRID; v++) {
      const dx = this.rest[v * 2] - x;
      const dy = this.rest[v * 2 + 1] - y;
      w[v] = Math.exp(-(dx * dx + dy * dy) / (2 * radius * radius));
    }
    return w;
  }

  /** Snap-back after a stretch: kick the grabbed region past rest, opposite the pull. */
  recoil(weights: Float32Array, dx: number, dy: number, strength: number): void {
    for (let v = 0; v < GRID * GRID; v++) {
      this.vel[v * 2] -= dx * weights[v] * strength;
      this.vel[v * 2 + 1] -= dy * weights[v] * strength;
    }
  }

  /**
   * Per-vertex local area ratio (rest / current): >1 compressed, <1 stretched.
   * Drives wrinkles, highlights and colour-change in the shader.
   */
  compression(out: Float32Array): void {
    const p = this.pos;
    const step = 2 / (GRID - 1);
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const l = (j * GRID + Math.max(0, i - 1)) * 2, r = (j * GRID + Math.min(GRID - 1, i + 1)) * 2;
        const u = (Math.max(0, j - 1) * GRID + i) * 2, d = (Math.min(GRID - 1, j + 1) * GRID + i) * 2;
        const wx = Math.hypot(p[r] - p[l], p[r + 1] - p[l + 1]) / (step * (r === l ? 1 : (r - l) / 2));
        const wy = Math.hypot(p[d] - p[u], p[d + 1] - p[u + 1]) / (step * (d === u ? 1 : (d - u) / (2 * GRID)));
        out[j * GRID + i] = Math.min(2.5, 1 / Math.max(0.2, wx * wy));
      }
    }
  }

  /** Kick every vertex (used for golden squish / frenzy pops). */
  impulse(strength: number): void {
    for (let k = 0; k < this.vel.length; k += 2) {
      this.vel[k] += this.rest[k] * strength;
      this.vel[k + 1] -= strength * 0.6;
    }
  }

  update(dt: number): void {
    if (this.freeze > 0) {
      this.freeze -= dt;
      return;
    }
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) {
      this.substep(STEP);
      this.acc -= STEP;
    }
  }

  private computeTargets(): void {
    const m = this.material;
    const press = this.pressAmount;
    const breathe = 1 + 0.012 * Math.sin(this.time * 1.9);
    const sy = (1 - press * Math.min(0.75, m.squash * this.squashMult)) * breathe;
    const sx = 1 / Math.sqrt(sy);
    const py = this.pivotY;
    for (let v = 0; v < GRID * GRID; v++) {
      const rx = this.rest[v * 2];
      const ry = this.rest[v * 2 + 1];
      let tx = rx * sx;
      let ty = py + (ry - py) * sy;
      for (const t of this.touches.values()) {
        if (t.press > 0) {
          // Local dent: surface is pulled toward the fingertip.
          const dx = t.x - rx;
          const dy = t.y - ry;
          const d = Math.sqrt(dx * dx + dy * dy);
          const R = 0.55;
          if (d < R) {
            const w = (1 - d / R) ** 2 * this.dentDepth * t.press;
            tx += dx * w;
            ty += dy * w;
          } else if (d < R * 2.2) {
            // Edge bulge: material pushed out of the dent piles up around it (conserved volume).
            const w = (1 - (d - R) / (R * 1.2)) * this.bulge * t.press;
            tx -= (dx / d) * w;
            ty -= (dy / d) * w;
          }
        }
        if (t.weights) {
          tx += t.dx * t.weights[v];
          ty += t.dy * t.weights[v];
        }
      }
      this.target[v * 2] = tx;
      this.target[v * 2 + 1] = ty;
    }
  }

  private substep(h: number): void {
    this.time += h;
    this.computeTargets();
    const m = this.material;
    const pressing = this.isPressed;
    const k0 = (pressing ? m.kPress : m.kRelease) * this.stiffnessMult;
    const zeta = pressing ? 0.75 : m.zeta;
    const { pos, vel, target, loose } = this;
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const v = j * GRID + i;
        const kx = v * 2;
        const k = k0 * loose[v];
        const c = 2 * zeta * Math.sqrt(k);
        const ex = pos[kx] - target[kx];
        const ey = pos[kx + 1] - target[kx + 1];
        // Neighbour coupling on displacement error spreads ripples.
        let nx = 0, ny = 0, n = 0;
        if (i > 0) { nx += pos[kx - 2] - target[kx - 2]; ny += pos[kx - 1] - target[kx - 1]; n++; }
        if (i < GRID - 1) { nx += pos[kx + 2] - target[kx + 2]; ny += pos[kx + 3] - target[kx + 3]; n++; }
        if (j > 0) { const o = kx - GRID * 2; nx += pos[o] - target[o]; ny += pos[o + 1] - target[o + 1]; n++; }
        if (j < GRID - 1) { const o = kx + GRID * 2; nx += pos[o] - target[o]; ny += pos[o + 1] - target[o + 1]; n++; }
        const ax = -k * ex - c * vel[kx] + m.coupling * (nx / n - ex);
        const ay = -k * ey - c * vel[kx + 1] + m.coupling * (ny / n - ey);
        vel[kx] += ax * h;
        vel[kx + 1] += ay * h;
      }
    }
    for (let k = 0; k < pos.length; k += 2) {
      pos[k] += vel[k] * h;
      pos[k + 1] += vel[k + 1] * h;
      const dx = pos[k] - this.rest[k];
      const dy = pos[k + 1] - this.rest[k + 1];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > MAX_DISP) {
        pos[k] = this.rest[k] + (dx / d) * MAX_DISP;
        pos[k + 1] = this.rest[k + 1] + (dy / d) * MAX_DISP;
      }
    }
  }

  /** Where a rest-space point currently is, by bilinear interpolation of the mesh. */
  sample(x: number, y: number, out: { x: number; y: number }): void {
    const fx = Math.min(Math.max(((x + 1) / 2) * (GRID - 1), 0), GRID - 1.001);
    const fy = Math.min(Math.max(((y + 1) / 2) * (GRID - 1), 0), GRID - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy);
    const u = fx - i, w = fy - j;
    const a = (j * GRID + i) * 2, b = a + 2, c = a + GRID * 2, d = c + 2;
    const p = this.pos;
    out.x = (p[a] * (1 - u) + p[b] * u) * (1 - w) + (p[c] * (1 - u) + p[d] * u) * w;
    out.y = (p[a + 1] * (1 - u) + p[b + 1] * u) * (1 - w) + (p[c + 1] * (1 - u) + p[d + 1] * u) * w;
  }
}
