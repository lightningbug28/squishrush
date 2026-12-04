// Painted world backdrops. One image per world and orientation, placed so its "mat" always sits under the toy.
import type { WorldId } from "./data.ts";

type Focus = { x: number; y: number };
/** Centre of the mat in each image (0..1). */
const FOCUS: Record<WorldId, { wide: Focus; tall: Focus }> = {
  toyShop: { wide: { x: 0.47, y: 0.765 }, tall: { x: 0.5, y: 0.667 } },
  candyland: { wide: { x: 0.394, y: 0.762 }, tall: { x: 0.5, y: 0.64 } },
  ocean: { wide: { x: 0.423, y: 0.758 }, tall: { x: 0.5, y: 0.7 } },
  cosmic: { wide: { x: 0.433, y: 0.74 }, tall: { x: 0.49, y: 0.64 } },
  dreamland: { wide: { x: 0.495, y: 0.745 }, tall: { x: 0.5, y: 0.68 } },
};

export interface ScenePlace {
  /** Where the mat's centre should land, in viewport pixels. */
  x: number;
  y: number;
  /** Area the picture has to cover from the top-left corner (an opaque panel may hide the rest). */
  w: number;
  h: number;
  tall: boolean;
}

export class Scene {
  private world: WorldId | null = null;
  private img: HTMLImageElement | null = null;
  private key = "";
  private place: ScenePlace = { x: 0, y: 0, w: 1, h: 1, tall: false };

  constructor(private host: HTMLElement) {}

  /** null = plain wall (ASMR base backdrops). */
  show(world: WorldId | null): void {
    this.world = world;
    this.load();
  }

  layout(place: ScenePlace): void {
    this.place = place;
    this.load();
    if (this.img) this.position(this.img);
  }

  private load(): void {
    const key = this.world ? `scene_${this.world}_${this.place.tall ? "tall" : "wide"}` : "";
    if (key === this.key || this.place.w <= 1) return;
    this.key = key;
    const old = this.img;
    const retire = () => {
      if (!old) return;
      old.classList.remove("on");
      setTimeout(() => old.remove(), 600);
    };
    this.img = null;
    if (!key) { retire(); return; }
    const img = new Image();
    img.alt = "";
    img.src = `assets/${key}.webp`;
    img.dataset.world = this.world!;
    this.img = img;
    this.position(img);
    this.host.append(img);
    const reveal = () => { if (this.img === img) img.classList.add("on"); else img.remove(); retire(); };
    img.decode().then(() => requestAnimationFrame(reveal), retire);
  }

  private position(img: HTMLImageElement): void {
    const { x, y, w, h, tall } = this.place;
    const f = FOCUS[img.dataset.world as WorldId][tall ? "tall" : "wide"];
    const aspect = tall ? 2 / 3 : 3 / 2;
    // Smallest height that keeps the mat on its spot and still covers every edge.
    const H = Math.max(y / f.y, (h - y) / (1 - f.y), x / f.x / aspect, (w - x) / (1 - f.x) / aspect) + 2;
    const W = H * aspect;
    img.style.width = `${W}px`;
    img.style.height = `${H}px`;
    img.style.transform = `translate(${x - f.x * W}px, ${y - f.y * H}px)`;
  }
}
