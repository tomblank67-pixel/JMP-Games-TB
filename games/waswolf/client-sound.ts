/**
 * „Waswolf“ – dezente Stimmungsklänge, komplett per Web Audio erzeugt (keine Dateien).
 * Nachtwind + Glockenschlag, fernes Heulen, Vogelzwitschern + warmer Akkord zum Tag.
 *
 * Da alle im selben Raum sitzen, spielt standardmäßig NUR das Handy des Hosts
 * (sonst hallt es aus zehn Handys versetzt). Jeder kann es per 🔔/🔕 selbst umstellen.
 */
import { audioWake } from "../../client/power";

const KEY = "waswolf-sound";

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** ausdrücklich gewählt (on/off) oder null = Standard */
  private choice: "on" | "off" | null = null;
  isHost = false;

  constructor() {
    try {
      const v = localStorage.getItem(KEY);
      if (v === "on" || v === "off") this.choice = v;
    } catch {
      /* privater Modus */
    }
  }

  get enabled(): boolean {
    return this.choice ? this.choice === "on" : this.isHost;
  }

  toggle(): boolean {
    this.choice = this.enabled ? "off" : "on";
    try {
      localStorage.setItem(KEY, this.choice);
    } catch {
      /* egal */
    }
    if (this.enabled) this.unlock();
    return this.enabled;
  }

  /** Browser erlauben Ton erst nach einer Geste → bei jedem Tippen aufrufen */
  unlock(): void {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.55;
        this.master.connect(this.ctx.destination);
      }
      audioWake(this.ctx, true);
    } catch {
      this.ctx = null;
    }
  }

  close(): void {
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  private ready(): AudioContext | null {
    if (!this.enabled || !this.ctx || !this.master || !audioWake(this.ctx)) return null;
    return this.ctx;
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noise) {
      const len = ctx.sampleRate * 3;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      // „braunes“ Rauschen = weicher als weißes
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
    }
    return this.noise;
  }

  private tone(freq: number, start: number, dur: number, vol: number, type: OscillatorType = "sine", glideTo?: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + start;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur * 0.8);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.04, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Nachtwind (an- und abschwellend) */
  private wind(start: number, dur: number, vol: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + start;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx);
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(300, t);
    f.frequency.linearRampToValueAtTime(700, t + dur * 0.45);
    f.frequency.linearRampToValueAtTime(260, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.1);
  }

  /** Kirchenglocke: mehrere unharmonische Teiltöne mit langem Ausklang */
  private bell(start: number, base: number, vol: number): void {
    const partials: [number, number, number][] = [
      [0.5, 0.6, 4],
      [1, 1, 3.2],
      [1.19, 0.45, 2.4],
      [1.5, 0.35, 2],
      [2, 0.25, 1.6],
      [2.74, 0.12, 1.1],
    ];
    for (const [m, v, d] of partials) this.tone(base * m, start, d, vol * v);
  }

  night(): void {
    this.unlock();
    this.wind(0, 5.5, 0.22);
    this.bell(0.6, 196, 0.12);
    this.bell(2.4, 196, 0.08);
  }

  howl(): void {
    const ctx = this.ready();
    if (!ctx) return;
    // fernes Heulen: weich gleitender Ton mit Vibrato
    const t = ctx.currentTime + 0.2;
    const o = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = "triangle";
    o.frequency.setValueAtTime(330, t);
    o.frequency.exponentialRampToValueAtTime(560, t + 0.7);
    o.frequency.setValueAtTime(560, t + 1.5);
    o.frequency.exponentialRampToValueAtTime(400, t + 2.6);
    lfo.frequency.value = 5;
    lg.gain.value = 7;
    lfo.connect(lg).connect(o.frequency);
    f.type = "lowpass";
    f.frequency.value = 1100;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06, t + 0.5);
    g.gain.setValueAtTime(0.06, t + 1.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
    o.connect(f).connect(g).connect(this.master!);
    o.start(t);
    lfo.start(t);
    o.stop(t + 2.9);
    lfo.stop(t + 2.9);
  }

  dawn(): void {
    this.unlock();
    // warmer Akkord, der aufgeht
    [262, 330, 392, 523].forEach((f, i) => this.tone(f, i * 0.12, 2.8, 0.05));
    // Vogelzwitschern
    const chirps: [number, number, number][] = [
      [1.0, 2400, 3400],
      [1.14, 2600, 3600],
      [1.6, 3000, 2200],
      [2.1, 2500, 3500],
      [2.22, 2700, 3700],
      [2.34, 2900, 3800],
    ];
    for (const [t, a, b] of chirps) this.tone(a, t, 0.09, 0.035, "sine", b);
  }

  /** leiser Tipp-Ton (Bestätigung) */
  tick(): void {
    this.tone(880, 0, 0.12, 0.04);
  }

  /** Jemand ist ausgeschieden */
  toll(): void {
    this.bell(0, 147, 0.1);
  }
}
