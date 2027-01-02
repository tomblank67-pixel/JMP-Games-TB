/**
 * „Mensch ärgere dich nicht“ – dezente Soundeffekte, komplett per Web Audio API erzeugt
 * (keine Audiodateien). Abschaltbar, Einstellung im localStorage.
 *
 * Browser erlauben Audio erst nach einer Nutzer-Geste → `unlock()` bei jedem Tippen aufrufen.
 */
import { audioWake } from "../../client/power";

const KEY = "madn-sound";

export class Sfx {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  enabled: boolean;

  constructor() {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      /* privater Modus o. ä. */
    }
    this.enabled = stored !== "off";
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem(KEY, this.enabled ? "on" : "off");
    } catch {
      /* egal */
    }
    if (this.enabled) this.unlock();
    return this.enabled;
  }

  unlock(): void {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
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
    if (!this.enabled || !this.ctx || !audioWake(this.ctx)) return null;
    return this.ctx;
  }

  private noise(ac: AudioContext): AudioBuffer {
    if (!this.noiseBuf) {
      const len = ac.sampleRate;
      this.noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noiseBuf;
  }

  private burst(delay: number, dur: number, type: BiquadFilterType, f0: number, f1: number, gain: number): void {
    const ac = this.ready();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = this.noise(ac);
    const filter = ac.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(f0, t);
    filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(ac.destination);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private tone(delay: number, dur: number, type: OscillatorType, f0: number, f1: number, gain: number): void {
    const ac = this.ready();
    if (!ac) return;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** Würfel klappert über den Tisch */
  roll(): void {
    for (let i = 0; i < 6; i++) this.burst(i * 0.085 + Math.random() * 0.03, 0.05, "bandpass", 3200, 1800, 0.18);
    this.tone(0.62, 0.08, "triangle", 420, 380, 0.08);
  }

  /** Figur hüpft ein Feld weiter (Tonhöhe steigt leicht mit) */
  hop(i = 0): void {
    const f = 520 + (i % 8) * 40;
    this.tone(0, 0.09, "sine", f, f * 1.5, 0.07);
  }

  /** Rauswurf: „Boing“ + Wusch */
  capture(): void {
    this.tone(0, 0.5, "square", 180, 60, 0.05);
    this.tone(0.02, 0.45, "sine", 600, 1200, 0.06);
    this.burst(0.05, 0.6, "bandpass", 600, 3000, 0.12);
  }

  /** Mystery: kleines magisches Arpeggio */
  mystery(): void {
    [660, 830, 990, 1320, 1660].forEach((f, i) => this.tone(i * 0.07, 0.25, "triangle", f, f, 0.06));
  }

  teleport(): void {
    this.tone(0, 0.5, "sine", 300, 2200, 0.06);
    this.tone(0.45, 0.35, "sine", 2200, 500, 0.05);
  }

  slide(): void {
    this.tone(0, 0.5, "sawtooth", 700, 160, 0.03);
  }

  storm(): void {
    this.burst(0, 0.9, "bandpass", 300, 1400, 0.16);
  }

  shield(): void {
    this.tone(0, 0.4, "sine", 880, 880, 0.05);
    this.tone(0.08, 0.4, "sine", 1320, 1320, 0.04);
  }

  pop(): void {
    this.tone(0, 0.12, "sine", 300, 900, 0.07);
  }

  turn(): void {
    this.tone(0, 0.12, "sine", 660, 660, 0.07);
    this.tone(0.13, 0.16, "sine", 990, 990, 0.07);
  }

  fizzle(): void {
    this.tone(0, 0.35, "triangle", 500, 180, 0.05);
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(i * 0.14, 0.4, "triangle", f, f, 0.08));
  }
}
