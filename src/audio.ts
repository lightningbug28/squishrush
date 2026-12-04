// All sound is synthesised: nothing to download, every squeeze slightly different.
//
// Mix graph (audio-design: buses, not per-sound volume):
//   layers → musicBus (player slider) → duckBus (event ducking) ┐
//   one-shots → sfxBus (player slider) ─────────────────────────┼→ master → limiter → out
//   ui sounds → uiBus ──────────────────────────────────────────┘
// Music is adaptive by vertical layering: pad → bells → shaker → frenzy arpeggio, faded by intensity.
import type { MaterialId } from "./data.ts";

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const hz = (semi: number, base = 523.25) => base * 2 ** (semi / 12);
const vary = (v: number, amt: number) => v * (1 + (Math.random() * 2 - 1) * amt);
const dbToGain = (db: number) => 10 ** (db / 20);

// I – V – vi – IV in C, as semitone offsets from C (root, third, fifth).
const CHORDS = [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];
const BPM = 88;
const EIGHTH = 60 / BPM / 2;

type Layer = "pad" | "bells" | "shaker" | "arp";

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private uiBus!: GainNode;
  private musicBus!: GainNode;
  private duckBus!: GainNode;
  private layers!: Record<Layer, GainNode>;
  private noise!: AudioBuffer;
  private gates = { platform: true, paused: false, ad: false, muted: false };
  private nextStep = 0;
  private step = 0;
  private intensity = 0;
  private lastVariant = new Map<string, number>();
  sfx = 0.8;
  music = 0.5;
  frenzy = false;

  /** Must be called from a user gesture (autoplay policy). Safe to call repeatedly. */
  unlock(): void {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;
      limiter.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.connect(limiter);
      this.sfxBus = ctx.createGain();
      this.uiBus = ctx.createGain();
      this.musicBus = ctx.createGain();
      this.duckBus = ctx.createGain();
      this.sfxBus.connect(this.master);
      this.uiBus.connect(this.master);
      this.musicBus.connect(this.duckBus).connect(this.master);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 2600; // keeps the music soft under the toy sounds
      lp.connect(this.musicBus);
      this.layers = {
        pad: ctx.createGain(), bells: ctx.createGain(), shaker: ctx.createGain(), arp: ctx.createGain(),
      };
      for (const l of Object.values(this.layers)) { l.gain.value = 0; l.connect(lp); }
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.applyGates();
      this.setVolumes(this.sfx, this.music);
      this.setIntensity(this.intensity);
    }
    // iOS leaves the context "interrupted"/"suspended" after backgrounding; a gesture revives it.
    if (this.ctx.state !== "running" && this.audible) void this.ctx.resume();
  }

  private get audible(): boolean {
    return this.gates.platform && !this.gates.paused && !this.gates.ad && !this.gates.muted;
  }

  setGate(gate: keyof typeof this.gates, value: boolean): void {
    this.gates[gate] = value;
    this.applyGates();
  }

  private applyGates(): void {
    if (!this.ctx) return;
    const on = this.audible;
    this.master.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.02);
    if (this.gates.paused) void this.ctx.suspend();
    else if (on && this.ctx.state !== "running") void this.ctx.resume();
  }

  /** Sliders are 0..1; squared so the whole travel is audible (perceived loudness is logarithmic). */
  setVolumes(sfx: number, music: number): void {
    this.sfx = sfx;
    this.music = music;
    if (!this.ctx) return;
    this.sfxBus.gain.value = sfx * sfx * 0.9;
    this.uiBus.gain.value = sfx * sfx * 0.7;
    this.musicBus.gain.value = this._musicMuted ? 0 : music * music * 0.55;
  }

  /** 0 calm … 1 high combo. Fades music layers in and out (vertical layering). */
  setIntensity(v: number): void {
    this.intensity = v;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const target: Record<Layer, number> = {
      pad: 0.5,
      bells: 0.35 + 0.25 * Math.min(1, v * 2),
      shaker: v > 0.3 ? 0.25 + 0.3 * v : 0,
      arp: this.frenzy ? 0.4 : 0,
    };
    for (const k of Object.keys(target) as Layer[]) this.layers[k].gain.setTargetAtTime(target[k], t, 0.6);
  }

  /** Dip the music for a big moment, on its own bus so the player's slider is never overwritten. */
  duck(db = -9, holdSecs = 0.6): void {
    if (!this.ctx) return;
    const g = this.duckBus.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(dbToGain(db), t, 0.02);
    g.setTargetAtTime(1, t + holdSecs, 0.35);
  }

  private get ready(): AudioContext | null {
    return this.ctx && this.ctx.state === "running" && this.audible ? this.ctx : null;
  }

  /** Pick a variant index different from the last one used for this sound. */
  private variant(key: string, count: number): number {
    const last = this.lastVariant.get(key) ?? -1;
    let i = Math.floor(Math.random() * count);
    if (i === last) i = (i + 1) % count;
    this.lastVariant.set(key, i);
    return i;
  }

  private env(ctx: AudioContext, peak: number, attack: number, decay: number, dest: AudioNode, at = ctx.currentTime): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(dest);
    return g;
  }

  private tone(type: OscillatorType, f0: number, f1: number, peak: number, attack: number, decay: number, dest?: AudioNode, at?: number): void {
    const ctx = this.ready;
    if (!ctx) return;
    const t = at ?? ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + attack + decay);
    o.connect(this.env(ctx, peak, attack, decay, dest ?? this.sfxBus, t));
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }

  private hiss(freq: number, q: number, peak: number, attack: number, decay: number, sweepTo?: number, dest?: AudioNode, at?: number): void {
    const ctx = this.ready;
    if (!ctx) return;
    const t = at ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay);
    src.connect(f).connect(this.env(ctx, peak, attack, decay, dest ?? this.sfxBus, t));
    src.start(t, Math.random() * 0.5);
    src.stop(t + attack + decay + 0.05);
  }

  /** Material ASMR sample. `amount` 0..1 scales size of the sound (tap vs big release). */
  squeeze(material: MaterialId, amount = 0.5): void {
    const a = 0.55 + amount * 0.6;
    const v = this.variant(material, 3);
    const pitch = [1, 0.9, 1.12][v];
    switch (material) {
      case "mochi":
        // Soft "pop": a sine falling fast plus a short airy click.
        this.tone("sine", vary(500 * pitch, 0.05), vary(170, 0.08), 0.2 * a, 0.004, 0.11);
        this.hiss(vary(1900 * pitch, 0.08), 2, 0.045 * a, 0.002, 0.045);
        break;
      case "foam":
        // Airy compression with a slow exhale, no pitched component.
        this.hiss(vary(850 * pitch, 0.1), 0.9, 0.15 * a, 0.04, 0.3, 420);
        this.hiss(vary(3300, 0.1), 1.5, 0.028 * a, 0.02, 0.18);
        break;
      case "jelly": {
        const ctx = this.ready;
        if (!ctx) break;
        const o = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const depth = ctx.createGain();
        const t = ctx.currentTime;
        o.frequency.value = vary(250 * pitch, 0.08);
        lfo.frequency.value = vary(12, 0.1);
        depth.gain.setValueAtTime(65, t);
        depth.gain.exponentialRampToValueAtTime(4, t + 0.34);
        lfo.connect(depth).connect(o.frequency);
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 850;
        o.connect(lp).connect(this.env(ctx, 0.19 * a, 0.01, 0.34, this.sfxBus));
        o.start(t); lfo.start(t);
        o.stop(t + 0.4); lfo.stop(t + 0.4);
        this.hiss(vary(600, 0.15), 3, 0.045 * a, 0.01, 0.11);
        break;
      }
      case "rubber":
        // Boing: upward pitch bend with a bright overtone.
        this.tone("sine", vary(160 * pitch, 0.06), vary(500 * pitch, 0.06), 0.19 * a, 0.004, 0.15);
        this.tone("triangle", vary(320 * pitch, 0.06), vary(880, 0.06), 0.045 * a, 0.004, 0.09);
        break;
    }
  }

  /** Coin chime: climbs the pentatonic scale with combo tier. Quiet: it plays hundreds of times. */
  coin(tier: number): void {
    const n = PENTA[Math.min(PENTA.length - 1, tier * 2 + this.variant("coin", 2))];
    this.tone("sine", hz(n + 12), hz(n + 12), 0.028, 0.002, 0.13);
    this.tone("sine", hz(n + 19), hz(n + 19), 0.013, 0.002, 0.09);
  }

  pop(): void {
    this.tone("sine", vary(900, 0.1), 300, 0.15, 0.002, 0.06);
    this.hiss(2500, 4, 0.06, 0.001, 0.04);
  }

  buy(): void {
    this.tone("triangle", hz(7), hz(7), 0.07, 0.003, 0.1, this.uiBus);
    this.tone("triangle", hz(12), hz(12), 0.07, 0.003, 0.18, this.uiBus, (this.ctx?.currentTime ?? 0) + 0.07);
  }

  denied(): void {
    this.tone("sine", 220, 180, 0.05, 0.005, 0.1, this.uiBus);
  }

  /** Arpeggio scheduled on the audio clock (sample-accurate, not setTimeout). */
  private arp(notes: number[], gap: number, peak: number, decay: number, type: OscillatorType = "triangle", dest?: AudioNode): void {
    const ctx = this.ready;
    if (!ctx) return;
    const t0 = ctx.currentTime;
    notes.forEach((n, i) => this.tone(type, hz(n), hz(n), peak, 0.004, decay, dest, t0 + i * gap));
  }

  golden(): void {
    this.arp([12, 16, 19, 24, 28], 0.05, 0.055, 0.3, "sine");
  }

  fanfare(): void {
    this.duck(-10, 0.9);
    this.arp([0, 4, 7, 12, 7, 12, 16], 0.085, 0.07, 0.35);
  }

  perfect(): void {
    this.duck(-6, 0.3);
    this.arp([12, 19, 24], 0.045, 0.07, 0.35, "sine");
    this.hiss(5000, 2, 0.03, 0.002, 0.15);
  }

  // ---- hold tension: a quiet tone that rises with charge so the release moment can be heard ----
  private tension: { osc: OscillatorNode; gain: GainNode; lfo: OscillatorNode; depth: GainNode } | null = null;

  tensionStart(): void {
    const ctx = this.ready;
    if (!ctx || this.tension) return;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 196;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 9;
    const depth = ctx.createGain();
    depth.gain.value = 0;
    lfo.connect(depth).connect(gain.gain);
    osc.connect(gain).connect(this.sfxBus);
    osc.start();
    lfo.start();
    gain.gain.setTargetAtTime(0.03, ctx.currentTime, 0.05);
    this.tension = { osc, gain, lfo, depth };
  }

  tensionSet(charge: number, ready: boolean): void {
    const t = this.tension;
    if (!t || !this.ctx) return;
    const now = this.ctx.currentTime;
    t.osc.frequency.setTargetAtTime(196 * 2 ** charge, now, 0.03);
    t.depth.gain.setTargetAtTime(ready ? 0.022 : 0, now, 0.03);
  }

  tensionStop(): void {
    const t = this.tension;
    if (!t || !this.ctx) return;
    const now = this.ctx.currentTime;
    t.gain.gain.cancelScheduledValues(now);
    t.gain.gain.setTargetAtTime(0, now, 0.02);
    t.osc.stop(now + 0.15);
    t.lfo.stop(now + 0.15);
    this.tension = null;
  }

  /** Wheel peg click; brighter as the wheel slows so the last ticks are the most audible. */
  tick(slow = 0): void {
    this.hiss(2600 + slow * 900, 1.6, 0.05 + slow * 0.05, 0.001, 0.018, undefined, this.uiBus);
    this.tone("triangle", vary(520, 0.06), 210, 0.04 + slow * 0.04, 0.001, 0.03, this.uiBus);
  }

  /** Soft machine stroke, kept low so hand-play stays in front. */
  thunk(): void {
    this.tone("sine", 140, 70, 0.05, 0.004, 0.08);
    this.hiss(500, 1.2, 0.015, 0.003, 0.04);
  }

  crack(): void {
    this.hiss(3000, 0.8, 0.12, 0.001, 0.07);
    this.tone("triangle", 700, 300, 0.05, 0.002, 0.06);
  }

  reveal(rank: number): void {
    this.duck(-12, 1.2);
    const notes = [[0, 7, 12], [0, 4, 7, 12], [0, 4, 7, 12, 16], [0, 4, 7, 12, 16, 19, 24]][rank];
    this.arp(notes, 0.08, 0.08, 0.5);
  }

  /** Release layer (layered compression audio): air rushing back in, scaled by how deep the squeeze was. */
  release(material: MaterialId, amount: number): void {
    const a = 0.4 + amount * 0.6;
    switch (material) {
      case "foam": this.hiss(vary(700, 0.1), 0.8, 0.07 * a, 0.08, 0.5, 1400); break;
      case "rubber": this.tone("sine", vary(300, 0.06), vary(140, 0.06), 0.08 * a, 0.004, 0.12); break;
      case "slime": this.hiss(vary(380, 0.1), 2.5, 0.08 * a, 0.02, 0.28, 220); break;
      case "cosmic": this.arp([24, 31], 0.05, 0.03 * a, 0.3, "sine"); break;
      default: this.hiss(vary(1500, 0.1), 1.4, 0.05 * a, 0.01, 0.16, 800);
    }
  }

  /** Lab "crunchy": short crackle bursts. */
  crunch(): void {
    for (let i = 0; i < 4; i++) {
      const ctx = this.ready;
      if (!ctx) return;
      this.hiss(vary(4200, 0.25), 6, 0.05, 0.001, 0.02 + Math.random() * 0.02, undefined, undefined, ctx.currentTime + i * 0.025 + Math.random() * 0.01);
    }
  }

  chirp(): void {
    this.tone("sine", vary(1100, 0.05), vary(1700, 0.05), 0.06, 0.005, 0.09, this.uiBus);
    this.tone("sine", vary(1500, 0.05), vary(2100, 0.05), 0.04, 0.005, 0.08, this.uiBus, (this.ctx?.currentTime ?? 0) + 0.09);
  }

  private _musicMuted = false;
  /** ASMR mode can silence music independently of the player's slider. */
  set musicMuted(v: boolean) {
    this._musicMuted = v;
    this.setVolumes(this.sfx, this.music);
  }

  whoosh(): void {
    this.hiss(400, 0.7, 0.07, 0.05, 0.35, 2400, this.uiBus);
  }

  /** Adaptive music, scheduled ~0.25 s ahead on the audio clock. Call every frame. */
  update(): void {
    const ctx = this.ready;
    if (!ctx || this.music <= 0) return;
    this.layers.arp.gain.setTargetAtTime(this.frenzy ? 0.4 : 0, ctx.currentTime, 0.3);
    if (this.nextStep < ctx.currentTime) this.nextStep = ctx.currentTime + 0.05;
    while (this.nextStep < ctx.currentTime + 0.25) {
      const t = this.nextStep;
      const bar = Math.floor(this.step / 8);
      const inBar = this.step % 8;
      const chord = CHORDS[bar % CHORDS.length];
      // Pad: one soft chord swell per bar.
      if (inBar === 0) {
        for (const n of chord) this.tone("triangle", hz(n - 24), hz(n - 24), 0.05, 0.6, EIGHTH * 8, this.layers.pad, t);
      }
      // Bells: sparse chord tones, denser with intensity.
      if (inBar % 2 === 0 || Math.random() < 0.15 + this.intensity * 0.3) {
        if (Math.random() < 0.55) {
          const n = chord[Math.floor(Math.random() * 3)] + (Math.random() < 0.3 ? 12 : 0);
          this.tone("sine", hz(n), hz(n), 0.12, 0.005, 0.9, this.layers.bells, t);
        }
      }
      // Shaker on the off-beats.
      if (inBar % 2 === 1 && this.intensity > 0.3) this.hiss(6500, 1.4, 0.18, 0.002, 0.05, undefined, this.layers.shaker, t);
      // Frenzy arpeggio: sixteenths up the chord.
      if (this.frenzy) for (let k = 0; k < 2; k++) {
        const n = chord[(this.step * 2 + k) % 3] + 12 + (Math.floor(this.step / 4) % 2) * 12;
        this.tone("square", hz(n), hz(n), 0.05, 0.003, 0.12, this.layers.arp, t + k * EIGHTH / 2);
      }
      this.step++;
      this.nextStep += EIGHTH;
    }
  }
}
