// Faces are drawn in code onto the body art, one texture per expression.
// One drawing routine for every expression keeps features identical in size and
// placement between expressions; only the eyes/mouth shapes change.
import type { Face, MaterialId } from "./data.ts";

export type Expression = "idle" | "blink" | "squeeze" | "happy";
export const EXPRESSIONS: readonly Expression[] = ["idle", "blink", "squeeze", "happy"];

export const TEX_SIZE = 512;

export function composeFace(body: CanvasImageSource, face: Face, expr: Expression, material: MaterialId = "mochi"): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = TEX_SIZE;
  const g = c.getContext("2d")!;
  g.drawImage(body, 0, 0, TEX_SIZE, TEX_SIZE);
  const W = TEX_SIZE;
  const s = face.size * W;
  const cx = face.x * W;
  const cy = face.y * W;
  const ex = (face.gap * s) / 2;
  const eyeY = cy - s * 0.12;
  const e = s * 0.16;
  const lw = Math.max(2, s * 0.06);
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = face.ink;
  g.fillStyle = face.ink;
  g.lineWidth = lw;

  // Blush: flat ovals, a little stronger when squeezed.
  g.save();
  g.globalAlpha = expr === "squeeze" ? 0.75 : 0.5;
  g.fillStyle = face.blush;
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(cx + side * (ex + e * 0.9), eyeY + e * 1.9, e * 1.25, e * 0.7, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  for (const side of [-1, 1]) {
    const x = cx + side * ex;
    g.beginPath();
    switch (expr === "idle" ? face.eyes : expr) {
      case "dot": g.arc(x, eyeY, e * 0.72, 0, Math.PI * 2); g.fill(); break;
      case "bean": g.ellipse(x, eyeY, e * 0.62, e * 0.95, 0, 0, Math.PI * 2); g.fill(); break;
      case "wide": g.arc(x, eyeY, e * 1.0, 0, Math.PI * 2); g.fill(); break;
      case "joy": g.lineWidth = lw * 1.25; g.arc(x, eyeY + e * 0.5, e * 1.0, Math.PI * 1.12, Math.PI * 1.88); g.stroke(); g.lineWidth = lw; break;
      case "tiny": g.arc(x, eyeY, e * 0.5, 0, Math.PI * 2); g.fill(); break;
      case "sleepy":
        g.arc(x, eyeY - e * 0.4, e * 0.9, Math.PI * 0.15, Math.PI * 0.85);
        g.stroke();
        break;
      case "blink":
        g.arc(x, eyeY - e * 0.5, e * 0.85, Math.PI * 0.2, Math.PI * 0.8);
        g.stroke();
        break;
      case "squeeze":
        // Material-specific reaction so each material feels different to squeeze.
        switch (material) {
          case "foam": // content, sinking: soft closed arcs
            g.arc(x, eyeY - e * 0.2, e * 0.8, Math.PI * 0.15, Math.PI * 0.85);
            g.stroke();
            break;
          case "jelly": // wobbly ~ eyes
            g.moveTo(x - e * 0.8, eyeY);
            g.quadraticCurveTo(x - e * 0.4, eyeY - e * 0.6, x, eyeY);
            g.quadraticCurveTo(x + e * 0.4, eyeY + e * 0.6, x + e * 0.8, eyeY);
            g.stroke();
            break;
          case "rubber": // surprised wide eyes
            g.arc(x, eyeY, e * 0.75, 0, Math.PI * 2);
            g.stroke();
            g.beginPath();
            g.arc(x, eyeY, e * 0.28, 0, Math.PI * 2);
            g.fill();
            break;
          case "slime": // = =
            g.moveTo(x - e * 0.75, eyeY - e * 0.22);
            g.lineTo(x + e * 0.75, eyeY - e * 0.22);
            g.moveTo(x - e * 0.75, eyeY + e * 0.22);
            g.lineTo(x + e * 0.75, eyeY + e * 0.22);
            g.stroke();
            break;
          case "cosmic": // little four-point star eyes
            for (let k = 0; k < 4; k++) {
              const a = (k * Math.PI) / 2;
              g.moveTo(x, eyeY);
              g.lineTo(x + Math.cos(a) * e * 0.9, eyeY + Math.sin(a) * e * 0.9);
            }
            g.stroke();
            break;
          default: { // mochi: > <  chevrons point toward the nose
            const d = -side;
            g.moveTo(x - d * e * 0.7, eyeY - e * 0.75);
            g.lineTo(x + d * e * 0.55, eyeY);
            g.lineTo(x - d * e * 0.7, eyeY + e * 0.75);
            g.stroke();
          }
        }
        break;
      case "happy":
        g.arc(x, eyeY + e * 0.45, e * 0.85, Math.PI * 1.15, Math.PI * 1.85);
        g.stroke();
        break;
    }
  }

  const my = cy + s * 0.22;
  const m = s * 0.13;
  g.beginPath();
  if (expr === "squeeze" && material === "rubber") {
    g.ellipse(cx, my + m * 0.1, m * 0.45, m * 0.6, 0, 0, Math.PI * 2);
    g.fill();
  } else if (expr === "squeeze" && material === "foam") {
    g.ellipse(cx, my, m * 0.3, m * 0.22, 0, 0, Math.PI * 2);
    g.fill();
  } else if (expr === "squeeze") {
    // Small wobbly mouth.
    g.moveTo(cx - m, my + m * 0.2);
    g.quadraticCurveTo(cx - m * 0.5, my - m * 0.5, cx, my + m * 0.2);
    g.quadraticCurveTo(cx + m * 0.5, my + m * 0.8, cx + m, my);
    g.stroke();
  } else if (expr === "happy") {
    g.moveTo(cx - m * 1.1, my - m * 0.2);
    g.quadraticCurveTo(cx, my + m * 1.6, cx + m * 1.1, my - m * 0.2);
    g.closePath();
    g.fill();
  } else {
    switch (face.mouth) {
      case "w":
      case "cat":
        g.arc(cx - m * 0.5, my, m * 0.5, 0.1, Math.PI - 0.1);
        g.moveTo(cx + m, my);
        g.arc(cx + m * 0.5, my, m * 0.5, 0.1, Math.PI - 0.1);
        g.stroke();
        if (face.mouth === "cat") {
          g.beginPath();
          g.ellipse(cx, my - m * 0.55, m * 0.28, m * 0.2, 0, 0, Math.PI * 2);
          g.fill();
        }
        break;
      case "laugh": {
        // Cat lip with an open, tongue-out smile below it.
        g.moveTo(cx - m * 0.85, my);
        g.quadraticCurveTo(cx - m * 0.75, my + m * 1.75, cx, my + m * 1.75);
        g.quadraticCurveTo(cx + m * 0.75, my + m * 1.75, cx + m * 0.85, my);
        g.quadraticCurveTo(cx + m * 0.4, my + m * 0.3, cx, my);
        g.quadraticCurveTo(cx - m * 0.4, my + m * 0.3, cx - m * 0.85, my);
        g.closePath();
        g.fill();
        g.save();
        g.clip();
        g.fillStyle = "#f2708c";
        g.beginPath();
        g.ellipse(cx, my + m * 1.65, m * 0.62, m * 0.75, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
        g.beginPath();
        g.moveTo(cx - m * 1.1, my - m * 0.15);
        g.quadraticCurveTo(cx - m * 0.55, my + m * 0.5, cx, my - m * 0.05);
        g.quadraticCurveTo(cx + m * 0.55, my + m * 0.5, cx + m * 1.1, my - m * 0.15);
        g.stroke();
        break;
      }
      case "smile": g.arc(cx, my - m * 0.6, m * 0.9, Math.PI * 0.2, Math.PI * 0.8); g.stroke(); break;
      case "grin": g.arc(cx, my - m * 1.1, m * 1.5, Math.PI * 0.25, Math.PI * 0.75); g.stroke(); break;
      case "dot": g.ellipse(cx, my, m * 0.35, m * 0.45, 0, 0, Math.PI * 2); g.fill(); break;
    }
  }
  return c;
}

/** Low-res alpha mask for hit testing in rest space. */
export function alphaMask(body: CanvasImageSource, size = 64): Uint8Array {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(body, 0, 0, size, size);
  const d = g.getImageData(0, 0, size, size).data;
  const out = new Uint8Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3];
  return out;
}
