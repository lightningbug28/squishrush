// Minimal WebGL1 renderer: one textured, deformable grid mesh with per-vertex compression shading.
import { GRID } from "./softbody.ts";

const VS = `
attribute vec2 aPos;
attribute vec2 aUv;
attribute float aComp;
uniform vec2 uCenter;
uniform float uScale;
uniform vec2 uView;
varying vec2 vUv;
varying float vComp;
void main() {
  vec2 p = uCenter + aPos * uScale;
  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
  vUv = aUv;
  vComp = aComp;
}`;

const FS = `
precision mediump float;
uniform sampler2D uTex;
uniform float uGold;
uniform float uAlpha;
uniform float uVariant;   // 0 original, 1 pastel, 2 golden, 3 rainbow, 4 legendary
uniform float uTime;
uniform float uWrinkle;   // foam compression wrinkles
uniform float uColorShift;
uniform float uGlow;
uniform float uLight;     // 0 day, 1 warm, 2 night (ASMR lighting)
varying vec2 vUv;
varying float vComp;

vec3 hueShift(vec3 col, float a) {
  const vec3 k = vec3(0.57735);
  float c = cos(a);
  return col * c + cross(k, col) * sin(a) + k * dot(k, col) * (1.0 - c);
}

void main() {
  vec4 tex = texture2D(uTex, vUv);
  if (tex.a < 0.004) discard;
  vec3 rgb = tex.rgb / tex.a;
  float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
  float body = smoothstep(0.22, 0.38, lum); // keep outlines and face ink dark
  float comp = vComp;

  // Compressed areas darken slightly, stretched areas catch more light.
  rgb *= 1.0 - 0.10 * clamp(comp - 1.0, 0.0, 1.0) * body;
  rgb += 0.09 * clamp(1.0 - comp, 0.0, 0.6) * body;
  // Memory-foam wrinkles appear only where it's squashed.
  float wr = uWrinkle * clamp((comp - 1.06) * 2.5, 0.0, 1.0) * (0.5 + 0.5 * sin(vUv.y * 95.0 + sin(vUv.x * 9.0) * 2.0));
  rgb *= 1.0 - 0.16 * wr * body;

  if (uVariant > 0.5 && uVariant < 1.5) {
    rgb = mix(rgb, mix(vec3(lum), vec3(1.0), 0.55), 0.35 * body);
  } else if (uVariant > 1.5 && uVariant < 2.5) {
    vec3 gold = vec3(1.0, 0.8, 0.36) * (0.5 + 0.7 * lum);
    rgb = mix(rgb, gold, 0.55 * body);
  } else if (uVariant > 2.5 && uVariant < 3.5) {
    rgb = mix(rgb, hueShift(rgb, vUv.x * 4.0 + vUv.y * 2.0 + uTime * 0.6), 0.75 * body);
  } else if (uVariant > 3.5) {
    // Legendary: pearly iridescence drifting across the body, a slow sweeping light band and twinkles.
    vec3 pearl = hueShift(mix(rgb, vec3(1.0), 0.3), (vUv.x - vUv.y) * 2.6 + uTime * 0.35);
    rgb = mix(rgb, pearl, 0.6 * body);
    float d = fract(vUv.x * 0.8 + vUv.y * 0.6 - uTime * 0.18) - 0.5;
    rgb += 0.26 * exp(-d * d * 90.0) * body;
    vec2 cell = floor(vUv * 13.0);
    float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
    vec2 f = fract(vUv * 13.0) - 0.5;
    float tw = max(0.0, sin(uTime * 2.6 + h * 40.0));
    rgb += vec3(1.0, 0.97, 0.85) * smoothstep(0.16, 0.0, length(f)) * step(0.86, h) * tw * 0.7 * body;
  }
  if (uColorShift > 0.5) rgb = mix(rgb, hueShift(rgb, clamp(comp - 1.0, 0.0, 1.2) * 2.6), body);
  rgb += uGlow * vec3(0.13, 0.1, 0.06) * body;
  vec3 frenzyGold = vec3(1.0, 0.78, 0.30) * (0.45 + 0.75 * lum);
  rgb = mix(rgb, frenzyGold, uGold * body);
  if (uLight > 0.5 && uLight < 1.5) rgb *= vec3(1.06, 0.98, 0.88);
  else if (uLight > 1.5) rgb *= vec3(0.72, 0.76, 0.95);
  gl_FragColor = vec4(rgb * tex.a, tex.a) * uAlpha;
}`;

export interface DrawParams {
  gold: number;
  variant: number;
  time: number;
  wrinkle: number;
  colorShift: boolean;
  glow: number;
  light: number;
  alpha?: number;
}

type Loc = Record<"center" | "scale" | "view" | "gold" | "alpha" | "variant" | "time" | "wrinkle" | "colorShift" | "glow" | "light", WebGLUniformLocation>;

export class MeshRenderer {
  private gl: WebGLRenderingContext;
  private prog!: WebGLProgram;
  private posBuf!: WebGLBuffer;
  private compBuf!: WebGLBuffer;
  private indexCount = 0;
  private loc!: Loc;
  private textures = new Map<string, WebGLTexture>();
  private sources = new Map<string, TexImageSource>();
  lost = false;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: true });
    if (!gl) throw new Error("WebGL unavailable");
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener("webglcontextrestored", () => { this.setup(); this.lost = false; });
    this.setup();
  }

  private setup(): void {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    gl.useProgram(p);
    this.prog = p;

    const uv = new Float32Array(GRID * GRID * 2);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      uv[(j * GRID + i) * 2] = i / (GRID - 1);
      uv[(j * GRID + i) * 2 + 1] = j / (GRID - 1);
    }
    const idx: number[] = [];
    for (let j = 0; j < GRID - 1; j++) for (let i = 0; i < GRID - 1; i++) {
      const a = j * GRID + i, b = a + 1, c = a + GRID, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    this.indexCount = idx.length;

    const attr = (name: string, size: number, data: Float32Array | number, usage: number) => {
      const buf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      if (typeof data === "number") gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      else gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      const loc = gl.getAttribLocation(p, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return buf;
    };
    attr("aUv", 2, uv, gl.STATIC_DRAW);
    this.posBuf = attr("aPos", 2, GRID * GRID * 2 * 4, gl.DYNAMIC_DRAW);
    this.compBuf = attr("aComp", 1, new Float32Array(GRID * GRID).fill(1), gl.DYNAMIC_DRAW);

    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

    const u = (n: string) => gl.getUniformLocation(p, n)!;
    this.loc = {
      center: u("uCenter"), scale: u("uScale"), view: u("uView"), gold: u("uGold"), alpha: u("uAlpha"), variant: u("uVariant"),
      time: u("uTime"), wrinkle: u("uWrinkle"), colorShift: u("uColorShift"), glow: u("uGlow"), light: u("uLight"),
    };
    gl.uniform1i(u("uTex"), 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Re-upload textures after a context loss.
    const sources = [...this.sources];
    this.textures.clear();
    for (const [key, src] of sources) this.upload(key, src);
  }

  upload(key: string, src: TexImageSource): void {
    const gl = this.gl;
    const old = this.textures.get(key);
    if (old) gl.deleteTexture(old);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D); // texture sizes are powers of two
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.textures.set(key, tex);
    this.sources.set(key, src);
  }

  forget(prefix: string): void {
    for (const [key, tex] of this.textures) {
      if (key.startsWith(prefix)) {
        this.gl.deleteTexture(tex);
        this.textures.delete(key);
        this.sources.delete(key);
      }
    }
  }

  resize(w: number, h: number): void {
    this.canvas.width = w;
    this.canvas.height = h;
    this.gl.viewport(0, 0, w, h);
  }

  clear(): void {
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  draw(key: string, pos: Float32Array, comp: Float32Array, cx: number, cy: number, scale: number, d: DrawParams): void {
    const tex = this.textures.get(key);
    if (!tex || this.lost) return;
    const gl = this.gl;
    const l = this.loc;
    gl.useProgram(this.prog);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.compBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, comp);
    gl.uniform2f(l.center, cx, cy);
    gl.uniform1f(l.scale, scale);
    gl.uniform2f(l.view, this.canvas.width, this.canvas.height);
    gl.uniform1f(l.gold, d.gold);
    gl.uniform1f(l.alpha, d.alpha ?? 1);
    gl.uniform1f(l.variant, d.variant);
    gl.uniform1f(l.time, d.time);
    gl.uniform1f(l.wrinkle, d.wrinkle);
    gl.uniform1f(l.colorShift, d.colorShift ? 1 : 0);
    gl.uniform1f(l.glow, d.glow);
    gl.uniform1f(l.light, d.light);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
  }
}
